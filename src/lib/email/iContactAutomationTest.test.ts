import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getIContactAutomationTestTarget,
  sendIContactAutomationTestEmail,
  verifyIContactAutomationMessage,
} from './iContactAutomationTest'

const clientFolderId = '100'
const recipientEmail = 'tester@example.com'
const listId = '200'
const contactId = '300'
const messageId = '400'
const campaignId = '500'
const target = { campaignId, listId, messageId, recipientEmail }
const listName = `HRO Web Test — ${recipientEmail} — ${createHash('sha256').update(recipientEmail).digest('hex').slice(0, 10)}`
const folderPath = `/icp/a/99/c/${clientFolderId}`
const messagePath = `${folderPath}/messages/${messageId}`
const content = { html: '<p>New draft</p>', preheader: 'Preview', subject: '[TEST 12345678] Weekly draft', text: 'New draft' }

beforeEach(() => {
  vi.stubEnv('ICONTACT_ACCOUNT_ID', '99')
  vi.stubEnv('ICONTACT_API_BASE', 'https://provider.example.test')
  vi.stubEnv('ICONTACT_APP_ID', 'fixture-app')
  vi.stubEnv('ICONTACT_USERNAME', 'fixture-user')
  vi.stubEnv('ICONTACT_PASSWORD', 'fixture-password')
  vi.stubEnv('ICONTACT_TEST_AUTOMATIONS', undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function mockProvider({
  additionalContact = false,
  listNotifications = false,
  messageName = 'TEST — Monthly draft',
  providerListName = listName,
  persistUpdate = true,
  updateError,
  collectionUpdateError,
  collectionMessageId = messageId,
}: {
  additionalContact?: boolean
  listNotifications?: boolean
  messageName?: string
  providerListName?: string
  persistUpdate?: boolean
  updateError?: { message: string; status: number }
  collectionUpdateError?: string
  collectionMessageId?: string
} = {}) {
  const events: string[] = []
  let subscriptionStatus = 'normal'
  let message = {
    campaignId,
    clientFolderId,
    htmlBody: '<p>Old draft</p>',
    messageId,
    messageName,
    messageType: 'normal',
    previewText: 'Old preview',
    replyToCampaignId: '501',
    subject: content.subject,
    textBody: 'Old draft',
  }

  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    const path = url.pathname
    events.push(`${init?.method} ${path}`)
    if (path === `${folderPath}/lists/${listId}`) {
      return Response.json({ list: { emailOwnerOnChange: Number(listNotifications), listId: Number(listId), name: providerListName } })
    }
    if (path === `${folderPath}/contacts`) {
      return Response.json({ contacts: [{ contactId, email: recipientEmail, status: 'normal' }] })
    }
    if (path === `${folderPath}/subscriptions` && init?.method === 'GET') {
      const subscriptions = [{ contactId, listId, status: subscriptionStatus }]
      if (additionalContact) subscriptions.push({ contactId: '301', listId, status: 'normal' })
      return Response.json({ subscriptions, total: subscriptions.length })
    }
    if (path === `${folderPath}/subscriptions` && init?.method === 'POST') {
      const [subscription] = JSON.parse(String(init.body)) as Array<{ status: string }>
      if (!subscription) throw new Error('Missing test subscription update')
      subscriptionStatus = subscription.status
      events.push(subscriptionStatus)
      return Response.json({})
    }
    if (path === messagePath && init?.method === 'GET') {
      return Response.json({ message })
    }
    if (path === messagePath && init?.method === 'POST') {
      if (updateError) return Response.json({ errors: [updateError.message] }, { status: updateError.status })
      const update = JSON.parse(String(init.body)) as Partial<typeof message>
      if (persistUpdate) message = { ...message, ...update }
      return Response.json({ message: { ...message, ...update } })
    }
    if (path === `${folderPath}/messages/` && init?.method === 'POST') {
      if (collectionUpdateError) return Response.json({ errors: [collectionUpdateError] }, { status: 400 })
      const [update] = JSON.parse(String(init.body)) as Array<{
        campaignId: number
        htmlBody: string
        messageId: number
        previewText: string
        subject: string
        textBody: string
      }>
      if (!update) throw new Error('Missing collection message update')
      const updated = { ...message, ...update, campaignId: String(update.campaignId), messageId: collectionMessageId }
      if (persistUpdate) message = updated
      return Response.json({ messages: [updated] })
    }
    throw new Error(`Unexpected fixture request ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { events, fetchMock }
}

describe('iContact automation test email', () => {
  it('opts in only configured client folders and requires a complete setup', () => {
    expect(getIContactAutomationTestTarget(clientFolderId)).toBeNull()
    vi.stubEnv('ICONTACT_TEST_AUTOMATIONS', JSON.stringify({ [clientFolderId]: { listId: 200, messageId, recipientEmail: 'TESTER@example.com' } }))
    expect(getIContactAutomationTestTarget(clientFolderId)).toEqual({ listId, messageId, recipientEmail })
    expect(getIContactAutomationTestTarget('101')).toBeNull()

    vi.stubEnv('ICONTACT_TEST_AUTOMATIONS', JSON.stringify({ [clientFolderId]: { listId, messageId } }))
    expect(() => getIContactAutomationTestTarget(clientFolderId)).toThrow('ICONTACT_TEST_AUTOMATIONS')
  })

  it('rejects an unexpected sender property before making changes', async () => {
    const provider = mockProvider()
    await expect(sendIContactAutomationTestEmail({ ...content, clientFolderId, expectedCampaignId: '502', recipientEmail, target }))
      .rejects.toThrow('uses a different sender property')
    expect(provider.events).toEqual([
      `GET ${folderPath}/lists/${listId}`,
      `GET ${folderPath}/contacts`,
      `GET ${folderPath}/subscriptions`,
      `GET ${messagePath}`,
    ])
  })

  it('updates the same message and verifies it before resetting and re-adding only the test contact', async () => {
    const provider = mockProvider()
    const beforeTrigger = vi.fn(async () => { provider.events.push('before trigger') })
    await expect(sendIContactAutomationTestEmail({ ...content, beforeTrigger, clientFolderId, recipientEmail, target }))
      .resolves.toMatchObject({ activeRecipientCount: 1, contactId, listId, messageId, recipientCount: 1 })

    const posts = provider.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(posts.map(([url, init]) => [new URL(url).pathname, JSON.parse(String(init?.body))])).toEqual([
      [messagePath, {
        campaignId,
        htmlBody: content.html,
        messageId,
        messageType: 'normal',
        previewText: content.preheader,
        subject: content.subject,
        textBody: content.text,
      }],
      [`${folderPath}/subscriptions`, [{ contactId, listId, status: 'unsubscribed' }]],
      [`${folderPath}/subscriptions`, [{ contactId, listId, status: 'normal' }]],
    ])
    expect(provider.events).toEqual([
      `GET ${folderPath}/lists/${listId}`,
      `GET ${folderPath}/contacts`,
      `GET ${folderPath}/subscriptions`,
      `GET ${messagePath}`,
      `POST ${messagePath}`,
      `GET ${messagePath}`,
      `GET ${folderPath}/subscriptions`,
      `POST ${folderPath}/subscriptions`,
      'unsubscribed',
      `GET ${folderPath}/subscriptions`,
      'before trigger',
      `POST ${folderPath}/subscriptions`,
      'normal',
      `GET ${folderPath}/subscriptions`,
    ])
  })

  it('rejects a mismatched recipient before calling iContact', async () => {
    const provider = mockProvider()
    await expect(sendIContactAutomationTestEmail({ ...content, clientFolderId, recipientEmail: 'other@example.com', target }))
      .rejects.toThrow('configured for a different recipient')
    expect(provider.fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    [{ providerListName: 'Production audience' }, 'not the dedicated test list'],
    [{ listNotifications: true }, 'notifications and welcome messages disabled'],
    [{ additionalContact: true }, 'an active recipient other than the configured contact'],
    [{ messageName: 'Production draft' }, 'not an identifiable test draft'],
  ])('rejects the wrong provider setup before any mutation', async (options, expectedError) => {
    const provider = mockProvider(options)
    await expect(sendIContactAutomationTestEmail({ ...content, clientFolderId, recipientEmail, target })).rejects.toThrow(expectedError)
    expect(provider.events.every((event) => event.startsWith('GET '))).toBe(true)
  })

  it('does not trigger if the provider does not persist the updated content', async () => {
    const provider = mockProvider({ persistUpdate: false })
    const beforeTrigger = vi.fn()
    await expect(sendIContactAutomationTestEmail({ ...content, beforeTrigger, clientFolderId, recipientEmail, target }))
      .rejects.toThrow('did not confirm the updated test draft')
    expect(provider.events.filter((event) => event.startsWith('POST '))).toEqual([`POST ${messagePath}`])
    expect(beforeTrigger).not.toHaveBeenCalled()
  })

  it('verifies the saved automation message without posting to the subscription endpoint', async () => {
    const provider = mockProvider()
    await expect(verifyIContactAutomationMessage({ ...content, clientFolderId, recipientEmail, target }))
      .resolves.toBeUndefined()
    expect(provider.events.filter((event) => event.startsWith('POST '))).toEqual([`POST ${messagePath}`])
    expect(provider.events.at(-1)).toBe(`GET ${messagePath}`)
  })

  it('uses the same message ID in the collection update after a single-message 400', async () => {
    const provider = mockProvider({ updateError: { message: 'Bad Request Syntax', status: 400 } })
    await expect(sendIContactAutomationTestEmail({ ...content, clientFolderId, recipientEmail, target }))
      .resolves.toMatchObject({ listId, messageId, recipientCount: 1 })
    const collectionPost = provider.fetchMock.mock.calls.find(([url, init]) =>
      new URL(url).pathname === `${folderPath}/messages/` && init?.method === 'POST')
    expect(JSON.parse(String(collectionPost?.[1]?.body))).toEqual([{
      campaignId: Number(campaignId),
      htmlBody: content.html,
      messageId: Number(messageId),
      messageType: 'normal',
      previewText: content.preheader,
      subject: content.subject,
      textBody: content.text,
    }])
    expect(provider.events.indexOf(`POST ${folderPath}/messages/`)).toBeLessThan(
      provider.events.lastIndexOf(`GET ${messagePath}`),
    )
    expect(provider.events.lastIndexOf(`GET ${messagePath}`)).toBeLessThan(
      provider.events.indexOf(`POST ${folderPath}/subscriptions`),
    )
  })

  it('reports both rejections without re-enrolling the recipient', async () => {
    const provider = mockProvider({
      updateError: { message: 'Bad Request Syntax', status: 400 },
      collectionUpdateError: 'The message cannot be edited.',
    })
    const beforeTrigger = vi.fn()
    await expect(sendIContactAutomationTestEmail({ ...content, beforeTrigger, clientFolderId, recipientEmail, target }))
      .rejects.toThrow('Single message: (400) Bad Request Syntax Collection: (400) The message cannot be edited.')
    expect(provider.events.filter((event) => event.startsWith('POST '))).toEqual([
      `POST ${messagePath}`,
      `POST ${folderPath}/messages/`,
    ])
    expect(beforeTrigger).not.toHaveBeenCalled()
  })

  it('does not retry an authorization failure through the collection', async () => {
    const provider = mockProvider({ updateError: { message: 'Denied', status: 403 } })
    await expect(sendIContactAutomationTestEmail({ ...content, clientFolderId, recipientEmail, target }))
      .rejects.toThrow('Could not update the iContact test message (403) Denied')
    expect(provider.events.filter((event) => event.startsWith('POST '))).toEqual([`POST ${messagePath}`])
  })

  it('does not re-enroll the recipient when the collection returns a different message', async () => {
    const provider = mockProvider({
      updateError: { message: 'Bad Request Syntax', status: 400 },
      collectionMessageId: '401',
    })
    const beforeTrigger = vi.fn()
    await expect(sendIContactAutomationTestEmail({ ...content, beforeTrigger, clientFolderId, recipientEmail, target }))
      .rejects.toThrow('did not confirm the configured test message')
    expect(provider.events.filter((event) => event.startsWith('POST '))).toEqual([
      `POST ${messagePath}`,
      `POST ${folderPath}/messages/`,
    ])
    expect(beforeTrigger).not.toHaveBeenCalled()
  })
})
