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
    signal: AbortSignal.any([signal, AbortSignal.timeout(58_000)]), redirect: 'error', cache: 'no-store',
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

/** Compare thumbnails locally. Only the public URL and viewport leave the CMS. */
export async function compareReference(args:unknown,signal:AbortSignal){
 const {z}=await import('zod-v4')
 const {default:sharp}=await import('sharp')
 const {url,screenshot,viewport}=z.strictObject({url:z.string().url().max(2048),viewport:z.enum(['mobile','desktop']),screenshot:z.string().max(MAX_CHAT_IMAGE).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/)}).parse(args)
 const config=referenceCaptureConfig()
 if(!config)return {error:'Configure DESIGN_REFERENCE_CAPTURE_URL and DESIGN_REFERENCE_CAPTURE_TOKEN to compare public references.'}
 const reference=await captureExternalReference(config,url,viewport,signal)
 const thumbnail=(data:string)=>sharp(Buffer.from(data.split(',')[1]!,'base64'),{limitInputPixels:16_000_000}).resize(48,48,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer()
 const [a,b]=await Promise.all([thumbnail(reference.data),thumbnail(screenshot)])
 const bands=Array.from({length:6},(_,i)=>{
   const length=a.length/6
   let sum=0
   for(let k=i*length;k<(i+1)*length;k++)sum+=Math.abs(a[k]!-b[k]!)
   return Math.round(sum*100/(length*255))
 })
 return {metric:'Mean RGB difference percentage in six horizontal bands, top to bottom. Lower is closer. Compare equivalent viewports.',bands}
}
