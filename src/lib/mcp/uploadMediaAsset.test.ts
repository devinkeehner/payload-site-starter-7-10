import { mcpPlugin } from '@payloadcms/plugin-mcp'
import type { Config, PayloadRequest } from 'payload'
import sharp from 'sharp'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import { uploadToMcp } from '../../../scripts/upload-mcp-image.mjs'

import { rememberMcpKeyOwner, requireMediaUploadOptIn, uploadMediaAssetTool } from './uploadMediaAsset'

const tenantId = '68a8557d84928c2dc1c71897'
const otherTenant = '68761c2ec6a201e9f6436216'
let fileBase64: string

beforeAll(async () => {
  fileBase64 = (await sharp({
    create: { width: 24, height: 10, channels: 4, background: '#29364a00' },
  }).png().withMetadata({ exif: { IFD0: { Artist: 'metadata to remove' } } }).toBuffer()).toString('base64')
})

const args = () => ({ tenantId, filename: 'press-photo.png', alt: 'Press photo', fileBase64 })

function fixture(tenants: unknown[] = [{ tenant: tenantId }], roles: string[] = [], enabled = true) {
  const create = vi.fn().mockResolvedValue({
    id: 'fixture-media', filename: 'press-photo.png', url: '/media/press-photo.png',
    sizes: { og: { url: '/media/press-photo-og.png' } },
  })
  const findByID = vi.fn().mockResolvedValue({ id: tenantId, archived: false })
  const user = { collection: 'users', id: 'fixture-user', roles, tenants }
  const req = { payload: { create, findByID }, user: null } as unknown as PayloadRequest
  const auth = vi.fn().mockResolvedValue({ user, 'payload-mcp-tool': { uploadMediaAsset: enabled } })
  return { create, findByID, req, user, authenticate: () => rememberMcpKeyOwner(req, auth) }
}

describe('uploadMediaAsset', () => {
  it('uploads still image bytes with access checks, strips metadata, and returns the OG derivative', async () => {
    const f = fixture([{ tenant: { id: tenantId } }])
    await f.authenticate()
    expect(f.req.user).toBeNull()
    const result = await uploadMediaAssetTool.handler(args(), f.req)
    expect(JSON.parse(result.content[0]!.text)).toEqual({
      id: 'fixture-media', tenantId, filename: 'press-photo.png', url: '/media/press-photo.png',
      ogUrl: '/media/press-photo-og.png',
    })
    expect(f.create).toHaveBeenCalledOnce()
    const [write] = f.create.mock.calls[0]!
    expect(write).toMatchObject({
      collection: 'media', data: { alt: 'Press photo', tenant: tenantId }, draft: true,
      overrideAccess: false, overwriteExistingFiles: false,
      req: f.req, user: f.user, file: { name: 'press-photo.png', mimetype: 'image/png' },
    })
    expect(write.file.data.length).toBe(write.file.size)
    const metadata = await sharp(write.file.data).metadata()
    expect(metadata).toMatchObject({ format: 'png', width: 24, height: 10, hasAlpha: true })
    expect(metadata.exif).toBeUndefined()
  })

  it('does not use a caller-supplied request user and never shares key identity across requests', async () => {
    const trusted = fixture()
    await trusted.authenticate()
    const untrusted = fixture()
    untrusted.req.user = trusted.user as PayloadRequest['user']
    expect(await uploadMediaAssetTool.handler(args(), untrusted.req)).toMatchObject({ isError: true })
    expect(untrusted.create).not.toHaveBeenCalled()
  })

  it('does not authorize keys without the explicit upload permission', async () => {
    const f = fixture([], ['super'], false)
    await f.authenticate()
    expect(await uploadMediaAssetTool.handler(args(), f.req)).toMatchObject({ isError: true })
    expect(f.create).not.toHaveBeenCalled()
  })

  it('registers the upload permission unchecked for new MCP keys', () => {
    const config = mcpPlugin({
      mcp: { tools: [uploadMediaAssetTool] },
      overrideApiKeyCollection: requireMediaUploadOptIn,
      overrideAuth: rememberMcpKeyOwner,
    })({} as Config)
    const fields = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')?.fields ?? []
    expect(fields).toEqual(expect.arrayContaining([expect.objectContaining({
      type: 'collapsible', fields: expect.arrayContaining([expect.objectContaining({
        type: 'group', name: 'payload-mcp-tool', fields: expect.arrayContaining([
          expect.objectContaining({ name: 'uploadMediaAsset', type: 'checkbox', defaultValue: false }),
        ]),
      })]),
    })]))
  })

  it('rejects a non-member before writing and allows a current super admin', async () => {
    const limited = fixture([{ tenant: otherTenant }])
    await limited.authenticate()
    expect(await uploadMediaAssetTool.handler(args(), limited.req)).toMatchObject({ isError: true })
    expect(limited.create).not.toHaveBeenCalled()
    const admin = fixture([], ['super'])
    await admin.authenticate()
    expect(await uploadMediaAssetTool.handler(args(), admin.req)).not.toHaveProperty('isError')
    expect(admin.create).toHaveBeenCalledOnce()
  })

  it.each([
    { filename: '../press-photo.png' },
    { filename: 'press-photo.svg' },
    { filename: 'press-photo.jpeg' },
    { fileBase64: 'not-base64!' },
    { fileBase64: 'iVBORw0KGgo=' },
    { fileBase64: 'a'.repeat(4 * 1024 * 1024 + 4) },
    { filePath: '/tmp/no.png' },
  ])('rejects invalid or unsupported input %# without creating media', async (invalid) => {
    const f = fixture()
    await f.authenticate()
    expect(await uploadMediaAssetTool.handler({ ...args(), ...invalid }, f.req)).toMatchObject({ isError: true })
    expect(f.create).not.toHaveBeenCalled()
  })

  it('does not write if the tenant is missing or archived', async () => {
    const f = fixture()
    await f.authenticate()
    for (const lookup of [null, { id: tenantId, archived: true }]) {
      f.findByID.mockResolvedValueOnce(lookup)
      expect(await uploadMediaAssetTool.handler(args(), f.req)).toMatchObject({ isError: true })
    }
    expect(f.create).not.toHaveBeenCalled()
  })

  it('returns a safe error when Payload refuses the write', async () => {
    const f = fixture()
    f.create.mockRejectedValueOnce(new Error('storage details not safe to return'))
    await f.authenticate()
    const result = await uploadMediaAssetTool.handler(args(), f.req)
    expect(result).toMatchObject({ isError: true })
    expect(result.content[0]!.text).not.toContain('storage details')
  })
})

describe('Omarchy upload command transport', () => {
  it('sends file bytes through the MCP handshake and reads the Media result', async () => {
    const f = fixture()
    await f.authenticate()
    const requests: string[] = []
    const mockTransport = vi.fn(async (_url: unknown, requestOptions?: unknown) => {
      const init = requestOptions as RequestInit | undefined
      const request = JSON.parse(String(init?.body))
      requests.push(request.method)
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toBe('Bearer fixture-token')
      expect(init?.redirect).toBe('error')
      if (request.method === 'initialize') {
        return Response.json({
          jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' },
        }, { headers: { 'mcp-session-id': 'fixture-session' } })
      }
      expect(headers.get('mcp-session-id')).toBe('fixture-session')
      expect(headers.get('mcp-protocol-version')).toBe('2025-06-18')
      if (request.method === 'notifications/initialized') {
        expect(request.id).toBeUndefined()
        return new Response(null, { status: 202 })
      }
      expect(request.params.name).toBe('uploadMediaAsset')
      expect(request.params.arguments.fileBase64).toBe(fileBase64)
      const result = await uploadMediaAssetTool.handler(request.params.arguments, f.req)
      return new Response(
        `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: request.id, result })}\n\n`,
        { headers: { 'content-type': 'text/event-stream' } },
      )
    })
    await expect(uploadToMcp({
      tenantId, filename: args().filename, alt: args().alt,
      bytes: Buffer.from(fileBase64, 'base64'), token: 'fixture-token', fetchImpl: mockTransport,
    })).resolves.toMatchObject({ id: 'fixture-media', tenantId })
    expect(requests).toEqual(['initialize', 'notifications/initialized', 'tools/call'])
  })
})
