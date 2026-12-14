import type { MCPAccessSettings } from '@payloadcms/plugin-mcp'
import type { CollectionConfig, PayloadRequest } from 'payload'
import sharp from 'sharp'
import { z } from 'zod'

import { isSuperUser } from '@/lib/access/isSuperUser'

const MAX_FILE_BYTES = 3 * 1024 * 1024
const MAX_BASE64_LENGTH = Math.ceil(MAX_FILE_BYTES / 3) * 4
const MAX_IMAGE_PIXELS = 16_000_000
const IMG_NAME = /^[a-z0-9][a-z0-9_. -]{0,119}\.(png|jpe?g|webp)$/i
const formats = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
} as const

// The plugin passes the request, but not its verified key owner, to custom tools.
// Keep that owner request-local without changing req.user for unrelated tools.
const authenticatedKeyOwners = new WeakMap<PayloadRequest, MCPAccessSettings['user']>()

export function getAuthenticatedMcpKeyOwner(req: PayloadRequest) {
  return authenticatedKeyOwners.get(req)
}

export async function rememberMcpKeyOwner(
  req: PayloadRequest,
  authenticate: () => Promise<MCPAccessSettings>,
): Promise<MCPAccessSettings> {
  const access = await authenticate()
  const tools = access['payload-mcp-tool']
  if (tools?.uploadMediaAsset === true || tools?.previewIContactSenderPropertyCopy === true ||
      tools?.copyIContactSenderProperties === true) {
    authenticatedKeyOwners.set(req, access.user)
  }
  return access
}

// Payload defaults custom tool checkboxes to on for new keys. Uploads must opt in.
export function requireMediaUploadOptIn(config: CollectionConfig): CollectionConfig {
  return {
    ...config,
    fields: config.fields.map((field) => field.type !== 'collapsible' ? field : {
      ...field,
      fields: field.fields.map((group) => group.type !== 'group' || !('name' in group) || group.name !== 'payload-mcp-tool' ? group : {
        ...group,
        fields: group.fields.map((tool) => tool.type === 'checkbox' && tool.name === 'uploadMediaAsset'
          ? { ...tool, defaultValue: false, label: 'Upload Media Asset' }
          : tool),
      }),
    }),
  }
}

const parameters = {
  tenantId: z.string().regex(/^[a-f0-9]{24}$/i).describe('Destination tenant document ID.'),
  filename: z.string().regex(IMG_NAME).describe('A PNG, JPEG, or WebP filename, without a path.'),
  alt: z.string().trim().min(1).max(300).describe('Image description for accessibility.'),
  fileBase64: z.string().min(4).max(MAX_BASE64_LENGTH)
    .describe('Standard base64 of the local image (without a data-URL prefix), up to 3 MiB decoded.'),
}
const uploadInput = z.object(parameters).strict()

const failure = (message: string) => ({
  isError: true as const,
  content: [{ type: 'text' as const, text: message }],
})

function canUploadToTenant(user: MCPAccessSettings['user'], tenantId: string): boolean {
  if (!user || user.collection !== 'users' || !user.id) return false
  if (isSuperUser(user)) return true
  return Array.isArray(user.tenants) && user.tenants.some(({ tenant }) =>
    (typeof tenant === 'object' && tenant !== null ? tenant.id : tenant) === tenantId,
  )
}

export const uploadMediaAssetTool = {
  name: 'uploadMediaAsset',
  description:
    'Upload one PNG, JPEG, or WebP from base64 into an authorized WebsiteGov tenant’s Media Library. Returns its media ID. Does not attach the image to or publish a post. Media files can be publicly reachable by URL.',
  parameters,
  handler: async (args: Record<string, unknown>, req: PayloadRequest) => {
    const user = authenticatedKeyOwners.get(req)
    if (!user?.id || user.collection !== 'users') return failure('An authorized MCP key is required.')

    const parsed = uploadInput.safeParse(args)
    if (!parsed.success) {
      return failure('Use a tenant ID, a plain PNG/JPEG/WebP filename, alt text, and up to 3 MiB of base64 image data.')
    }
    const { alt, fileBase64, filename } = parsed.data
    const tenantId = parsed.data.tenantId.toLowerCase()
    if (!canUploadToTenant(user, tenantId)) return failure('This MCP key cannot upload to that tenant.')

    const bytes = Buffer.from(fileBase64, 'base64')
    if (!bytes.length || bytes.length > MAX_FILE_BYTES || bytes.toString('base64') !== fileBase64) {
      return failure('The image must be nonempty standard base64 and no larger than 3 MiB.')
    }

    const extension = filename.split('.').at(-1)?.toLowerCase()
    const format = extension === 'png' ? 'png' : extension === 'webp' ? 'webp' : 'jpeg'
    let clean: Buffer
    try {
      const input = sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'warning' })
      const info = await input.metadata()
      if (info.format !== format || !info.width || !info.height ||
          info.width * info.height > MAX_IMAGE_PIXELS || (info.pages ?? 1) !== 1) {
        return failure('Use a still image whose format matches its extension, up to 16 megapixels.')
      }
      // Re-encode instead of storing unchecked original bytes or embedded metadata.
      clean = await input.rotate().toFormat(format).timeout({ seconds: 5 }).toBuffer()
    } catch {
      return failure('The image could not be decoded. Use a valid still PNG, JPEG, or WebP.')
    }
    if (clean.length > 8 * 1024 * 1024) return failure('The processed image is too large. Resize it and retry.')

    try {
      // Non-super users also pass the explicit membership check above; Payload
      // still enforces collection and field access as the same verified user.
      const tenantDoc = await req.payload.findByID({
        collection: 'tenants',
        id: tenantId,
        depth: 0,
        disableErrors: true,
        overrideAccess: false,
        req,
        select: { archived: true },
        user,
      })
      if (!tenantDoc || tenantDoc.archived) return failure('The destination tenant was not found or is archived.')

      const doc = await req.payload.create({
        collection: 'media',
        data: { alt, tenant: tenantId },
        file: { data: clean, mimetype: formats[format], name: filename, size: clean.length },
        depth: 0,
        draft: true,
        overrideAccess: false,
        overwriteExistingFiles: false,
        req,
        user,
      })
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({ id: doc.id, tenantId, filename: doc.filename, url: doc.url, ogUrl: doc.sizes?.og?.url }),
        }],
      }
    } catch {
      return failure('WebsiteGov did not confirm the upload. Check the tenant Media Library before retrying.')
    }
  },
}
