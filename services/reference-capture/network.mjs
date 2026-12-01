import { lookup } from 'node:dns/promises'
import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { BlockList } from 'node:net'

const nonPublic = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) nonPublic.addSubnet(address, prefix)
const ipv6Global = new BlockList()
ipv6Global.addSubnet('2000::', 3, 'ipv6')
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  nonPublic.addSubnet(address, prefix, 'ipv6')
}

export function publicURL(value) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Invalid page URL')
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password ||
      !url.hostname.includes('.') || !/[a-z]$/i.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal|invalid|test|example|arpa)$/i.test(url.hostname)) {
    throw new Error('Use a public domain on HTTP or HTTPS')
  }
  return url
}

export async function resolvePublic(hostname, resolve = lookup) {
  const records = await resolve(hostname, { all: true })
  if (!records.length || records.some(({ address, family }) =>
    family === 4 ? nonPublic.check(address) :
      family !== 6 || !ipv6Global.check(address, 'ipv6') || nonPublic.check(address, 'ipv6'))) {
    throw new Error('This URL did not resolve publicly')
  }
  return records.find(record => record.family === 4) ?? records[0]
}

const forwarded = new Set(['content-type', 'content-encoding', 'location', 'access-control-allow-origin',
  'content-security-policy', 'cross-origin-resource-policy', 'content-language', 'x-content-type-options'])
const maxResource = 3 * 1024 * 1024

export async function fetchPublic(url, signal) {
  signal.throwIfAborted()
  const { address, family } = await resolvePublic(url.hostname)
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const send = url.protocol === 'https:' ? https : http
    // Pin the vetted address and retain the original TLS hostname.
    const request = send(url, {
      family, agent: false, signal,
      lookup: (_hostname, _options, done) => done(null, address, family),
      headers: {
        'User-Agent': 'Mozilla/5.0 AppleWebKit/537.36 Chrome/149.0.0.0 Safari/537.36',
        Accept: '*/*', 'Accept-Encoding': 'identity',
      },
    }, response => {
      response.on('error', reject)
      const headers = Object.fromEntries(Object.entries(response.headers).filter(([key, value]) =>
        forwarded.has(key) && typeof value === 'string'))
      const chunks = []
      let bytes = 0
      response.on('data', chunk => {
        bytes += chunk.length
        if (bytes > maxResource) response.destroy(new Error('Page asset exceeds the byte limit'))
        else chunks.push(chunk)
      })
      response.on('end', () => resolve({ status: response.statusCode, headers, body: Buffer.concat(chunks) }))
    })
    request.on('error', reject)
    request.end()
  })
}
