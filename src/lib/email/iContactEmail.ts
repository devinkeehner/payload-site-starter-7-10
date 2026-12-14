import { createHash } from 'node:crypto'

import {
  ensureIContactContactSubscription,
  ensureIContactList,
  getIContactConfigFromEnv,
  iContactFetch,
  resolveIContactAccountId,
  verifyIContactSingleRecipientList,
} from '@/lib/icontact'
import type { IContactConfig } from '@/lib/icontact'
import {
  findIContactSenderCopies,
  getIContactSenderIdentity,
  isArchivedIContactSender,
  listIContactSenderProperties,
} from '@/lib/iContactSenderProperties'

type UnknownRecord = Record<string, unknown>

export type IContactEmailResult = {
  message: string
  messageId: string
  recipientCount: number
  sendId: string
}

export type IContactTestPreparation = {
  activeRecipientCount: 1
  clientFolderId: string
  contactId: string
  listId: string
  listName: string
  recipientEmail: string
}

function getString(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

function isRecord(value: unknown): value is UnknownRecord {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

export function getIContactError(data: unknown, status: number): string {
  if (typeof data === 'string' && data.trim()) return data.trim()
  if (!isRecord(data)) return `iContact request failed with status ${status}.`

  const errors = data.errors
  if (Array.isArray(errors)) {
    const message = errors
      .map((error) => isRecord(error) ? getString(error.error || error.message) : getString(error))
      .filter(Boolean)
      .join('; ')
    if (message) return message
  }

  const warnings = data.warnings
  if (Array.isArray(warnings)) {
    const message = warnings
      .map((warning) => isRecord(warning) ? getString(warning.warning || warning.message) : getString(warning))
      .filter(Boolean)
      .join('; ')
    if (message) return message
  }

  return getString(data.message || data.error || data.errors) || `iContact request failed with status ${status}.`
}

function getFirstRecord(data: unknown, key: 'messages' | 'sends'): UnknownRecord | null {
  if (!isRecord(data)) return null
  const rows = data[key]
  return Array.isArray(rows) && isRecord(rows[0]) ? rows[0] : null
}

export async function resolveIContactTestFolderSender(clientFolderId: string, fromEmail: string) {
  const cfg = getIContactConfigFromEnv()
  if (!cfg) throw new Error('iContact API credentials are missing.')
  const accountId = await resolveIContactAccountId(cfg)
  const campaigns = await listIContactSenderProperties(cfg, accountId, clientFolderId)
  const matches = campaigns.filter(campaign =>
    !isArchivedIContactSender(campaign) && getString(campaign.fromEmail).toLowerCase() === fromEmail.trim().toLowerCase(),
  )
  if (matches.length !== 1) {
    throw new Error(`The iContact test folder must have exactly one active sender property for ${fromEmail}.`)
  }
  return getString(matches[0]?.campaignId)
}

export async function resolveIContactSharedTestSender({
  campaignId,
  clientFolderId,
  fromEmail,
  fromName,
  siteName,
  sourceFolderId,
}: {
  campaignId?: string
  clientFolderId: string
  fromEmail?: string
  fromName?: string
  siteName?: string
  sourceFolderId: string
}) {
  const cfg = getIContactConfigFromEnv()
  if (!cfg) throw new Error('iContact API credentials are missing.')
  const accountId = await resolveIContactAccountId(cfg)
  const [source, destination] = await Promise.all([
    listIContactSenderProperties(cfg, accountId, sourceFolderId),
    listIContactSenderProperties(cfg, accountId, clientFolderId),
  ])

  const address = fromEmail?.trim().toLowerCase()
  const name = fromName?.trim().toLowerCase()
  const available = source.filter(campaign => !isArchivedIContactSender(campaign) && getString(campaign.fromEmail))
  const active = [...new Map(available.map(campaign => [getIContactSenderIdentity(campaign), campaign])).values()]
  let matches = campaignId
    ? available.filter(campaign => getString(campaign.campaignId) === campaignId)
    : active.filter(campaign => !address || getString(campaign.fromEmail).toLowerCase() === address)
  if (!campaignId && name && matches.length > 1) {
    matches = matches.filter(campaign => getString(campaign.fromName).toLowerCase() === name)
  }
  if (!campaignId && matches.length === 0 && active.length === 1) matches = active
  const defaultCampaignId = process.env.ICONTACT_CAMPAIGN_ID?.trim()
  if (!campaignId && !address && !name && matches.length > 1) {
    const defaultSender = available.find(campaign => getString(campaign.campaignId) === defaultCampaignId)
    const site = siteName?.trim().toLowerCase()
    const siteMatches = matches.filter(campaign => site && getString(campaign.name).toLowerCase() === site)
    if (defaultSender) matches = [defaultSender]
    else if (siteMatches.length === 1) matches = siteMatches
  }

  const sender = matches[0]
  if (matches.length !== 1 || !sender) {
    throw new Error('Choose an active iContact sender property in Site Settings before sending this test.')
  }
  const copies = findIContactSenderCopies(destination, sender).filter(campaign => !isArchivedIContactSender(campaign))
  if (copies.length !== 1) {
    throw new Error(`The shared iContact Test folder must contain one active copy of “${getString(sender.name)}”.`)
  }
  return { campaignId: getString(copies[0]?.campaignId), fromEmail: getString(sender.fromEmail) }
}

async function getDeliveryContext({
  campaignId,
  clientFolderId,
  fromEmail,
  replyTo,
}: {
  campaignId?: string
  clientFolderId: string
  fromEmail?: string
  replyTo?: string
}) {
  const cfg = getIContactConfigFromEnv()
  if (!cfg) throw new Error('iContact API credentials are missing.')

  const accountId = await resolveIContactAccountId(cfg)
  let resolvedCampaignId = campaignId?.trim() || process.env.ICONTACT_CAMPAIGN_ID?.trim() || ''
  const replyAddress = replyTo?.trim().toLowerCase()
  const explicitReply = Boolean(replyAddress && replyAddress !== fromEmail?.trim().toLowerCase())
  let replyToCampaignId: string | undefined
  if ((!resolvedCampaignId && fromEmail?.trim()) || explicitReply) {
    const campaigns = await listIContactSenderProperties(cfg, accountId, clientFolderId)
    resolvedCampaignId ||= getString(campaigns.find(value =>
      getString(value.fromEmail).toLowerCase() === fromEmail?.trim().toLowerCase(),
    )?.campaignId)
    if (explicitReply) {
      replyToCampaignId = getString(campaigns.find(value =>
        getString(value.replyToEmail || value.replyTo || value.fromEmail).toLowerCase() === replyAddress,
      )?.campaignId)
      if (!replyToCampaignId) throw new Error('The selected reply-to address needs a matching iContact sender property.')
    }
  }
  if (!resolvedCampaignId) {
    throw new Error('Configure an iContact sender property ID on Rep & District Settings or set ICONTACT_CAMPAIGN_ID.')
  }

  return {
    accountId,
    campaignId: resolvedCampaignId,
    cfg,
    replyToCampaignId: replyToCampaignId || resolvedCampaignId,
  }
}

async function createIContactMessage({
  context,
  clientFolderId,
  html,
  messageName,
  preheader,
  subject,
  text,
}: {
  context: Awaited<ReturnType<typeof getDeliveryContext>>
  clientFolderId: string
  html: string
  messageName: string
  preheader?: string
  subject: string
  text: string
}) {
  const { accountId, campaignId, cfg, replyToCampaignId } = context
  const response = await iContactFetch(
    cfg,
    `/icp/a/${accountId}/c/${clientFolderId}/messages`,
    {
      body: [{
        campaignId: Number(campaignId),
        htmlBody: html,
        messageName,
        messageType: 'normal',
        ...(preheader ? { previewText: preheader } : {}),
        replyToCampaignId: Number(replyToCampaignId),
        subject,
        textBody: text,
      }],
      method: 'POST',
    },
  )
  if (!response.ok) throw new Error(`iContact message creation failed: ${getIContactError(response.data, response.status)}`)

  const message = getFirstRecord(response.data, 'messages')
  const messageId = getString(message?.messageId)
  if (!messageId) throw new Error('iContact created a message without returning a messageId.')
  return messageId
}

async function createIContactSend({
  accountId,
  cfg,
  clientFolderId,
  listId,
  messageId,
}: {
  accountId: string
  cfg: IContactConfig
  clientFolderId: string
  listId: string
  messageId: string
}) {
  const response = await iContactFetch(
    cfg,
    `/icp/a/${accountId}/c/${clientFolderId}/sends`,
    {
      body: [{
        includeListIds: listId,
        messageId: Number(messageId),
      }],
      method: 'POST',
    },
  )
  if (!response.ok) throw new Error(`iContact send creation failed: ${getIContactError(response.data, response.status)}`)

  const send = getFirstRecord(response.data, 'sends')
  const sendId = getString(send?.sendId)
  if (!sendId) throw new Error('iContact created a send without returning a sendId.')
  return {
    recipientCount: Number(send?.recipientCount) || 0,
    sendId,
    status: getString(send?.status),
  }
}

export function hasIContactDeliveryConfiguration(): boolean {
  return Boolean(getIContactConfigFromEnv())
}

export async function sendIContactCampaign({
  beforeSend,
  campaignId,
  clientFolderId,
  fromEmail,
  html,
  listId,
  messageName,
  preheader,
  replyTo,
  subject,
  text,
}: {
  beforeSend?: (messageId: string) => Promise<void>
  campaignId?: string
  clientFolderId: string
  fromEmail?: string
  html: string
  listId: string
  messageName: string
  preheader?: string
  replyTo?: string
  subject: string
  text: string
}): Promise<IContactEmailResult> {
  if (!clientFolderId || !listId) throw new Error('This audience is not linked to an iContact folder and list.')
  const context = await getDeliveryContext({ campaignId, clientFolderId, fromEmail, replyTo })
  const messageId = await createIContactMessage({
    context,
    clientFolderId,
    html,
    messageName,
    preheader,
    subject,
    text,
  })
  await beforeSend?.(messageId)
  const send = await createIContactSend({ accountId: context.accountId, cfg: context.cfg, clientFolderId, listId, messageId })
  if (send.recipientCount < 1) {
    throw new Error(`iContact send ${send.sendId} has no recipients.`)
  }

  return {
    message: `iContact send ${send.sendId} created${send.status ? ` (${send.status})` : ''}.`,
    messageId,
    recipientCount: send.recipientCount,
    sendId: send.sendId,
  }
}

export function getIContactTestListName(recipientEmail: string) {
  const normalizedEmail = recipientEmail.trim().toLowerCase()
  const recipientKey = createHash('sha256').update(normalizedEmail).digest('hex').slice(0, 10)
  return `HRO Web Test — ${normalizedEmail} — ${recipientKey}`.slice(0, 255)
}

export async function prepareIContactTestEmail({
  blockedListId,
  clientFolderId,
  expectedListId,
  recipientEmail,
}: {
  blockedListId?: string
  clientFolderId: string
  expectedListId?: string
  recipientEmail: string
}): Promise<IContactTestPreparation> {
  if (!clientFolderId.trim()) {
    throw new Error('Choose an iContact-backed audience before sending a test email.')
  }
  const normalizedEmail = recipientEmail.trim().toLowerCase()
  let listName = getIContactTestListName(normalizedEmail)
  const listOptions = {
    clientFolderId,
    description: 'Single-recipient test list managed automatically by HRO Web.',
  }
  let { listId } = await ensureIContactList({ ...listOptions, name: listName })
  if (listId === blockedListId) {
    listName = listName.replace('HRO Web Test — ', 'HRO Web Test — Direct — ').slice(0, 255)
    listId = (await ensureIContactList({ ...listOptions, name: listName })).listId
  }
  if (listId === blockedListId) {
    throw Object.assign(new Error('This iContact list is reserved for the automation pilot.'), { status: 409 })
  }
  if (expectedListId && listId !== expectedListId) {
    throw new Error('Safety check failed: the prepared iContact test list changed. Run the dry run again. No email was sent.')
  }
  const { contactId } = await ensureIContactContactSubscription({
    clientFolderId,
    email: normalizedEmail,
    listId,
  })
  const verification = await verifyIContactSingleRecipientList({ clientFolderId, contactId, listId })

  return {
    activeRecipientCount: verification.activeRecipientCount,
    clientFolderId,
    contactId,
    listId,
    listName,
    recipientEmail: normalizedEmail,
  }
}

export async function sendIContactTestEmail({
  blockedListId,
  campaignId,
  clientFolderId,
  fromEmail,
  html,
  preheader,
  preparedListId,
  recipientEmail,
  replyTo,
  subject,
  text,
}: {
  blockedListId?: string
  campaignId?: string
  clientFolderId: string
  fromEmail?: string
  html: string
  preheader?: string
  preparedListId: string
  recipientEmail: string
  replyTo?: string
  subject: string
  text: string
}): Promise<IContactEmailResult> {
  if (!preparedListId.trim()) {
    throw new Error('Run the recipient dry run before sending a test email.')
  }
  const preparation = await prepareIContactTestEmail({
    blockedListId,
    clientFolderId,
    expectedListId: preparedListId,
    recipientEmail,
  })
  const result = await sendIContactCampaign({
    campaignId,
    clientFolderId,
    fromEmail,
    html,
    listId: preparation.listId,
    messageName: `TEST — ${subject}`.slice(0, 255),
    preheader,
    replyTo,
    subject: `[TEST] ${subject}`.slice(0, 255),
    text,
  })

  if (result.recipientCount !== 1) {
    throw new Error(`iContact reported ${result.recipientCount} recipients for test send ${result.sendId}; expected exactly one.`)
  }

  return result
}
