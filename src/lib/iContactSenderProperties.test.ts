import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveIContactSharedTestSender } from './email/iContactEmail'
import { copyIContactSenderProperties } from './iContactSenderProperties'

const source = { campaignId: '31', name: 'District', fromName: 'Rep. A', fromEmail: 'rep@example.test' }
const other = { campaignId: '32', name: 'District office', fromName: 'Rep. B', fromEmail: source.fromEmail }
const destination = { ...source, campaignId: '41' }
const sourceFolderId = '3'
const clientFolderId = '4'

beforeEach(() => {
  vi.stubEnv('ICONTACT_API_BASE', 'https://icontact.example.test')
  for (const key of ['APP_ID', 'PASSWORD', 'USERNAME']) vi.stubEnv('ICONTACT_' + key, 'fixture')
  vi.stubEnv('ICONTACT_ACCOUNT_ID', '1')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('iContact shared test sender properties', () => {
  it('selects the destination copy of the configured source ID across result pages', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const path = new URL(url)
      if (path.pathname.includes('/c/3/')) return Response.json({ total: 2, campaigns: [source, other] })
      if (path.searchParams.get('offset') === '0') {
        return Response.json({ total: 2, campaigns: [{ ...other, campaignId: '42' }] })
      }
      return Response.json({ total: '2', campaigns: { '1': destination } })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(resolveIContactSharedTestSender({
      campaignId: '31', clientFolderId, sourceFolderId, fromEmail: other.fromEmail, fromName: other.fromName,
    })).resolves.toEqual({ campaignId: '41', fromEmail: source.fromEmail })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('requires a selection when several active senders match the site settings', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('/c/3/')
        ? Response.json({ total: 2, campaigns: [source, other] })
        : Response.json({ total: 1, campaigns: [destination] }),
    ))

    await expect(resolveIContactSharedTestSender({
      clientFolderId, sourceFolderId, fromEmail: source.fromEmail,
    })).rejects.toThrow('Choose an active iContact sender property')
    await expect(resolveIContactSharedTestSender({
      clientFolderId, sourceFolderId, fromEmail: source.fromEmail, fromName: source.fromName,
    })).resolves.toMatchObject({ campaignId: '41' })
    await expect(resolveIContactSharedTestSender({
      clientFolderId, sourceFolderId, siteName: source.name,
    })).resolves.toMatchObject({ campaignId: '41' })
  })

  it('treats repeated source records for the same sender identity as one choice', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const campaigns = url.includes('/c/3/') ? [source, { ...source, campaignId: '39' }] : [destination]
      return Response.json({ total: campaigns.length, campaigns })
    }))

    await expect(resolveIContactSharedTestSender({ clientFolderId, sourceFolderId }))
      .resolves.toEqual({ campaignId: '41', fromEmail: source.fromEmail })
  })

  it('uses the sole active iContact sender when the website From address differs', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      Response.json({ total: 1, campaigns: [url.includes('/c/3/') ? source : destination] }),
    ))

    await expect(resolveIContactSharedTestSender({
      clientFolderId, sourceFolderId, fromEmail: 'website@example.test',
    })).resolves.toEqual({ campaignId: '41', fromEmail: source.fromEmail })
  })

  it('copies a same-name sender under a distinct label and resolves it using the source folder default', async () => {
    vi.stubEnv('ICONTACT_CAMPAIGN_ID', '32')
    const conflictingSender = { ...other, name: source.name }
    const destinationRows = [destination]
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/c?')) return Response.json({
        total: 2, clientfolders: ['3', '4'].map(clientFolderId => ({ clientFolderId })),
      })
      if (init?.method === 'POST') {
        const [row] = JSON.parse(String(init.body))
        destinationRows.push({ ...row, campaignId: '42' })
        return Response.json({})
      }
      const campaigns = url.includes('/c/3/') ? [source, conflictingSender] : destinationRows
      return Response.json({ total: campaigns.length, campaigns })
    })
    vi.stubGlobal('fetch', fetchMock)

    const input = { destinationFolderId: clientFolderId, dryRun: false, sourceFolderIds: [sourceFolderId] }
    await expect(copyIContactSenderProperties(input)).resolves.toMatchObject({
      results: [
        { status: 'existing', destinationCampaignId: '41' },
        { status: 'created', destinationCampaignId: '42', destinationName: expect.stringMatching(/^District — [a-f0-9]{10}$/) },
      ],
    })
    expect(destinationRows[1]).toMatchObject({ fromName: conflictingSender.fromName, fromEmail: conflictingSender.fromEmail })
    await expect(resolveIContactSharedTestSender({ clientFolderId, sourceFolderId }))
      .resolves.toEqual({ campaignId: '42', fromEmail: conflictingSender.fromEmail })
    const next = await copyIContactSenderProperties(input)
    expect(next.results.map(row => row.status)).toEqual(['existing', 'existing'])
    expect(destinationRows).toHaveLength(2)
  })

  it('reports an inaccessible source while previewing the other folders', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/c?')) return Response.json({
        total: 3, clientfolders: ['3', '4', '5'].map(clientFolderId => ({ clientFolderId })),
      })
      if (url.includes('/c/5/')) return new Response(null, { status: 403 })
      const campaigns = url.includes('/c/3/') ? [source] : []
      return Response.json({ total: campaigns.length, campaigns })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(copyIContactSenderProperties({
      destinationFolderId: clientFolderId, dryRun: true, sourceFolderIds: [sourceFolderId, '5'],
    })).resolves.toMatchObject({
      stoppedEarly: false,
      sourceErrors: [{ folderId: '5', reason: expect.stringContaining('403') }],
      results: [{ sourceCampaignId: '31', status: 'would create' }],
    })
  })
  it('verifies at most ten new senders per call and resumes with the remaining sender', async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({ ...source, campaignId: String(31 + i), name: `Sender ${i}` }))
    const copied: typeof rows = []
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/c?')) return Response.json({
        total: 2, clientfolders: ['3', '4'].map(clientFolderId => ({ clientFolderId })),
      })
      if (init?.method === 'POST') {
        const [row] = JSON.parse(String(init.body))
        copied.push({ ...row, campaignId: String(51 + copied.length) })
        return Response.json({})
      }
      const campaigns = url.includes('/c/3/') ? rows : copied
      return Response.json({ total: campaigns.length, campaigns })
    })
    vi.stubGlobal('fetch', fetchMock)

    const input = { destinationFolderId: clientFolderId, dryRun: false, sourceFolderIds: [sourceFolderId] }
    const first = await copyIContactSenderProperties(input)
    expect(first.results.filter(row => row.status === 'created')).toHaveLength(10)
    expect(first.results.filter(row => row.status === 'pending')).toHaveLength(1)
    const next = await copyIContactSenderProperties(input)
    expect(next.results.filter(row => row.status === 'existing')).toHaveLength(10)
    expect(next.results.filter(row => row.status === 'created')).toHaveLength(1)
    expect(copied).toHaveLength(11)
  })
})
