import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { screenshot } from './capture.mjs'

const token = process.env.REFERENCE_CAPTURE_TOKEN
if (!token || token.length < 24) throw new Error('Set REFERENCE_CAPTURE_TOKEN to a random secret of at least 24 characters')
const expected = Buffer.from(`Bearer ${token}`)
const privateHeaders = { 'Cache-Control': 'private, no-store' }
let active = false

createServer(async (request, response) => {
  if (request.method === 'GET' && request.url === '/health') {
    response.writeHead(200, privateHeaders).end('ok')
    return
  }
  const credential = Buffer.from(request.headers.authorization || '')
  if (credential.length !== expected.length || !timingSafeEqual(credential, expected)) {
    response.writeHead(401, privateHeaders).end()
    return
  }
  if (request.method !== 'POST' || request.url !== '/capture' || request.headers['content-type'] !== 'application/json') {
    response.writeHead(404, privateHeaders).end()
    return
  }
  if (active) {
    response.writeHead(429, privateHeaders).end()
    return
  }
  active = true
  const timeout = AbortSignal.timeout(52_000)
  const abort = new AbortController()
  response.on('close', () => abort.abort())
  try {
    const chunks = []
    let bytes = 0
    for await (const chunk of request) {
      bytes += chunk.length
      if (bytes > 4096) throw new Error('Request too large')
      chunks.push(chunk)
    }
    const { url, viewport } = JSON.parse(Buffer.concat(chunks).toString())
    if (typeof url !== 'string' || !['desktop', 'mobile'].includes(viewport)) throw new Error('Invalid capture request')
    const signal = AbortSignal.any([abort.signal, timeout])
    const image = await screenshot(url, viewport, signal)
    if (image.length > 370_000) throw new Error('Image too large')
    response.writeHead(200, { ...privateHeaders, 'Content-Type': 'image/jpeg' }).end(image)
  } catch (error) {
    // Browser errors can contain the requested URL. Log only the failure type.
    console.warn('Reference capture failed:', timeout.aborted ? 'deadline exceeded' : error?.name, error?.captureStage || '')
    if (!response.destroyed) response.writeHead(422, privateHeaders).end('Unable to capture this reference')
  } finally {
    active = false
  }
}).listen(Number(process.env.PORT) || 3010, '0.0.0.0')
