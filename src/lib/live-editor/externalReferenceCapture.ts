import { publicWebURL } from '@/lib/assistant-web'
import { MAX_CHAT_IMAGE, type DesignReferenceImage } from './designChatProtocol'

export function referenceCaptureConfig() {
  const { DESIGN_REFERENCE_CAPTURE_URL: endpoint, DESIGN_REFERENCE_CAPTURE_TOKEN: token } = process.env
  if (!endpoint || !token) return null
  const url = publicWebURL(endpoint)
  return url ? { endpoint: url, token } : null
}

export async function captureExternalReference(config: NonNullable<ReturnType<typeof referenceCaptureConfig>>,
  value: string, viewport: 'desktop' | 'mobile', signal: AbortSignal): Promise<DesignReferenceImage> {
  const url = publicWebURL(value)
  if (!url) throw new Error('Use a public HTTP or HTTPS URL.')
  const response = await fetch(config.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}` },
    body: JSON.stringify({ url: url.href, viewport }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]), redirect: 'error', cache: 'no-store',
  })
  if (!response.ok || response.headers.get('content-type') !== 'image/jpeg' || !response.body) {
    await response.body?.cancel()
    throw new Error('The capture service could not render this page.')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  const prefix = 'data:image/jpeg;base64,'
  const limit = Math.floor((MAX_CHAT_IMAGE - prefix.length) / 4) * 3
  let bytes = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) {
        await reader.cancel()
        throw new Error('The screenshot is too large.')
      }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  const image = Buffer.concat(chunks)
  if (image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8) throw new Error('Invalid capture image.')
  return { kind: 'image', name: `${url.hostname}${url.pathname} · ${viewport}`.slice(0, 240), data: prefix + image.toString('base64') }
}
