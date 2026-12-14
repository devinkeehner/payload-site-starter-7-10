import { get } from 'node:https'
import type { LookupFunction } from 'node:net'
import sharp from 'sharp'
import { prepareRemoteDestination } from '../email/quality'

const limit = 10 * 1024 * 1024
export async function normalizeArtwork(bytes: Buffer) {
  if (bytes.length > limit) throw new Error('Image exceeds 10 MB.')
  const image = sharp(bytes, { limitInputPixels: 32_000_000 })
  const { format } = await image.metadata()
  if (!['jpeg', 'png', 'webp', 'svg'].includes(format ?? ''))
    throw new Error('Choose a JPEG, PNG, WebP or SVG.')
  // Rasterize vector input. Never serve remote markup from the CMS origin.
  const data = await image
    .rotate()
    .resize(4096, 4096, { fit: 'inside', withoutEnlargement: true })
    .png()
    .timeout({ seconds: 6 })
    .toBuffer()
  if (data.length > limit) throw new Error('Decoded image exceeds 10 MB.')
  return data
}
export async function importArtwork(source: string, signal?: AbortSignal) {
  const url = new URL(source)
  if (url.protocol !== 'https:' || url.port) throw new Error('Use a direct HTTPS image URL.')
  const { address } = await prepareRemoteDestination(url)
  const lookup: LookupFunction = (_, options, done) =>
    options.all ? done(null, [address]) : done(null, address.address, address.family)
  const bytes = await new Promise<Buffer>((resolve, reject) => {
    const timeout = AbortSignal.timeout(10000)
    get(
      url,
      { agent: false, lookup, signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
      (res) => {
        res.on('error', reject)
        if (
          res.statusCode !== 200 ||
          !/^image\/(png|jpeg|webp|svg\+xml)(;|$)/i.test(res.headers['content-type'] || '')
        ) {
          res.destroy()
          reject(new Error('Use a direct link to an image without redirects.'))
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > limit) res.destroy(new Error('Image exceeds 10 MB.'))
          else chunks.push(chunk)
        })
        res.on('end', () => resolve(Buffer.concat(chunks)))
      },
    ).on('error', reject)
  })
  return normalizeArtwork(bytes)
}
