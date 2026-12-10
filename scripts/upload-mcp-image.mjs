import { readFile, stat } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const MAX_FILE_BYTES = 3 * 1024 * 1024
const DEFAULT_ENDPOINT = 'https://admin.cthousegop.com/api/mcp'

function decodeReply(raw, contentType, id) {
  if (contentType?.includes('text/event-stream')) {
    for (const event of raw.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart()).join('\n')
      if (!data) continue
      const reply = JSON.parse(data)
      if (reply.id === id) return reply
    }
    throw new Error('WebsiteGov did not return the expected MCP reply.')
  }
  const reply = JSON.parse(raw)
  if (reply.id !== id) throw new Error('WebsiteGov returned an unexpected MCP reply.')
  return reply
}

// Export the transport for local tests; the caller does not need to paste bytes into chat.
export async function uploadToMcp({
  tenantId, filename, alt, bytes, token, endpoint = DEFAULT_ENDPOINT, fetchImpl = fetch,
}) {
  if (!token) throw new Error('Set PAYLOAD_MCP_TOKEN to an authorized WebsiteGov MCP key.')
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error('Choose a nonempty image up to 3 MiB.')
  let sessionId
  let protocolVersion
  async function send(method, params, id) {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
        ...(protocolVersion ? { 'MCP-Protocol-Version': protocolVersion } : {}),
      },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, id }),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    if (!res.ok) throw new Error(`WebsiteGov returned HTTP ${res.status} during ${method}.`)
    sessionId = res.headers.get('mcp-session-id') ?? sessionId
    const raw = await res.text()
    if (id === undefined) return
    const reply = decodeReply(raw, res.headers.get('content-type'), id)
    if (reply.error) throw new Error(reply.error.message || `WebsiteGov rejected ${method}.`)
    return reply.result
  }

  const hello = await send('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'websitegov-upload-image', version: '1.0.0' },
  }, 1)
  protocolVersion = hello?.protocolVersion
  if (!protocolVersion) throw new Error('WebsiteGov did not negotiate an MCP protocol version.')
  await send('notifications/initialized')
  const result = await send('tools/call', {
    name: 'uploadMediaAsset',
    arguments: { tenantId, filename, alt, fileBase64: bytes.toString('base64') },
  }, 2)
  const message = result?.content?.find((item) => item.type === 'text')?.text
  if (result?.isError) throw new Error(message || 'WebsiteGov declined the upload.')
  if (!message) throw new Error('WebsiteGov did not return a media ID. Check the Media Library before retrying.')
  const media = JSON.parse(message)
  if (!media?.id) throw new Error('WebsiteGov did not return a media ID. Check the Media Library before retrying.')
  return media
}

async function main() {
  const [tenantId, file, alt] = process.argv.slice(2)
  if (process.argv.length !== 5 || !tenantId || !file || !alt) {
    throw new Error('Usage: node scripts/upload-mcp-image.mjs TENANT_ID IMAGE_FILE "Alt text"')
  }
  const token = process.env.PAYLOAD_MCP_TOKEN
  if (!token) throw new Error('Set PAYLOAD_MCP_TOKEN to an authorized WebsiteGov MCP key.')
  const info = await stat(file)
  if (!info.isFile() || !info.size || info.size > MAX_FILE_BYTES) {
    throw new Error('Choose a nonempty regular image file up to 3 MiB.')
  }
  const media = await uploadToMcp({ tenantId, filename: basename(file), alt, bytes: await readFile(file), token })
  process.stdout.write(`${JSON.stringify(media, null, 2)}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  })
}
