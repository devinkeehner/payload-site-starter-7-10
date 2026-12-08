import { beforeEach, describe, expect, it, vi } from 'vitest'

import { GET, POST } from './route'

const fixtures = vi.hoisted(() => ({
  createPayloadRequest: vi.fn(),
  findByID: vi.fn(),
  sendEmail: vi.fn(),
}))

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ createPayloadRequest: fixtures.createPayloadRequest }))
vi.mock('@/lib/email/footerContext', () => ({ prepareEmailLayoutForRender: async () => ({ layout: [] }) }))
vi.mock('@/lib/email/renderEmail', () => ({ renderEmail: async () => ({ html: '<p>Draft</p>', text: 'Draft' }) }))
vi.mock('@/lib/email/webVersion', () => ({ getEmailWebVersionUrl: () => null }))

const url = 'https://example.gov/api/emails/draft/preview'
const params = { params: Promise.resolve({ id: 'draft' }) }

beforeEach(() => {
  vi.resetAllMocks()
  fixtures.findByID.mockResolvedValue({ subject: 'Newsletter' })
  fixtures.createPayloadRequest.mockResolvedValue({
    payload: { findByID: fixtures.findByID, sendEmail: fixtures.sendEmail },
    user: { email: 'staff@example.gov', roles: ['alphaTester'] },
  })
})

describe('email preview route', () => {
  it('renders the on-screen preview without sending mail', async () => {
    const response = await GET(new Request(url), params)
    expect(await response.json()).toEqual({ html: '<p>Draft</p>', text: 'Draft' })
    expect(fixtures.sendEmail).not.toHaveBeenCalled()
  })

  it('emails the saved preview only to the signed-in account', async () => {
    const response = await POST(new Request(url, {
      body: JSON.stringify({ to: 'someone-else@example.gov' }),
      method: 'POST',
    }), params)
    expect(response.status).toBe(200)
    expect(fixtures.findByID).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'emails',
      draft: true,
      id: 'draft',
      overrideAccess: false,
    }))
    expect(fixtures.sendEmail).toHaveBeenCalledExactlyOnceWith({
      html: '<p>Draft</p>',
      subject: '[PREVIEW] Newsletter',
      text: 'Draft',
      to: 'staff@example.gov',
    })
  })

  it('rejects cross-origin requests and users without email access', async () => {
    const crossOrigin = new Request(url, { headers: { origin: 'https://outside.example' }, method: 'POST' })
    expect((await POST(crossOrigin, params)).status).toBe(403)
    fixtures.createPayloadRequest.mockResolvedValueOnce({ user: { email: 'staff@example.gov', roles: [] } })
    expect((await POST(new Request(url, { method: 'POST' }), params)).status).toBe(403)
    expect(fixtures.sendEmail).not.toHaveBeenCalled()
  })
})
