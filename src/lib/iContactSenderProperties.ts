import { createHash } from 'node:crypto'

import {
  getIContactConfigFromEnv,
  iContactFetch,
  listIContactClientFolders,
  resolveIContactAccountId,
  type IContactConfig,
} from './icontact'

type Row = Record<string, unknown>
const id = /^[1-9]\d*$/
const maxCreatesPerRequest = 10
const text = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
const fields = [
  'name', 'description', 'fromName', 'fromEmail', 'company', 'companyName',
  'street', 'city', 'state', 'zip', 'country', 'useAccountAddress',
  'forwardToFriend', 'subscriptionManagement', 'clickTrackMode', 'archiveByDefault',
] as const

const pathFor = (account: string, folder: string) => `/icp/a/${account}/c/${folder}/campaigns`
export const getIContactSenderIdentity = (row: Row) => [row.name, row.fromName, row.fromEmail].map((value) => text(value).toLowerCase()).join('\u0000')
function senderWithUniqueCopyName(row: Row): Row {
  const suffix = createHash('sha256').update(getIContactSenderIdentity(row)).digest('hex').slice(0, 10)
  return { ...row, name: `${text(row.name).slice(0, 28)} — ${suffix}` }
}

export function findIContactSenderCopies(rows: Row[], source: Row): Row[] {
  const identity = getIContactSenderIdentity(source)
  const exact = rows.filter(row => getIContactSenderIdentity(row) === identity)
  if (exact.length) return exact
  const alternate = getIContactSenderIdentity(senderWithUniqueCopyName(source))
  return rows.filter(row => getIContactSenderIdentity(row) === alternate)
}

export const isArchivedIContactSender = (row: Row) => [row.archived, row.isArchived, row.status].some((value) =>
  value === true || ['true', '1', 'yes', 'archived'].includes(text(value).toLowerCase()))
const writable = (row: Row) => Object.fromEntries(fields.flatMap((field) => {
  const value = row[field]
  return typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' ? [[field, value]] : []
}))

function getSenderPage(data: unknown) {
  const envelope = data && typeof data === 'object' && !Array.isArray(data) ? data as Row : undefined
  const campaigns = envelope?.campaigns
  const totalValue = envelope?.total
  const total = typeof totalValue === 'number' || (typeof totalValue === 'string' && /^\d+$/.test(totalValue))
    ? Number(totalValue)
    : undefined
  if (Array.isArray(campaigns)) return { batch: campaigns as Row[], total }
  if (campaigns && typeof campaigns === 'object' && Object.keys(campaigns).every(key => /^\d+$/.test(key))) {
    return { batch: Object.values(campaigns) as Row[], total }
  }
  if (Array.isArray(data) && data.length === 0) return { batch: [], total }
  if (envelope && !envelope.errors && (campaigns === null || campaigns === undefined && total !== undefined)) {
    return { batch: [], total }
  }
  return { batch: undefined, total, keys: envelope ? Object.keys(envelope).join(', ') : typeof data }
}

export async function listIContactSenderProperties(config: IContactConfig, account: string, folder: string): Promise<Row[]> {
  const rows: Row[] = []
  const seen = new Set<string>()
  let limit = 200
  let expectedTotal: number | undefined
  for (let offset = 0; ; offset = rows.length) {
    let result = await iContactFetch(config, `${pathFor(account, folder)}?limit=${limit}&offset=${offset}`, { cache: 'no-store' })
    let page = getSenderPage(result.data)
    if (limit === 200 && ((result.ok && !page.batch) || result.status === 400)) {
      limit = 50
      result = await iContactFetch(config, `${pathFor(account, folder)}?limit=${limit}&offset=${offset}`, { cache: 'no-store' })
      page = getSenderPage(result.data)
    }
    if (!result.ok || !page.batch) {
      const details = result.ok ? `, offset ${offset}, response fields: ${page.keys || 'none'}` : ''
      throw new Error(`Unable to read sender properties in folder ${folder} (HTTP ${result.status}${details}).`)
    }
    expectedTotal = page.total ?? expectedTotal
    if (!page.batch.length && expectedTotal !== undefined && rows.length < expectedTotal) {
      throw new Error(`iContact stopped listing sender properties in folder ${folder} at offset ${offset} of ${expectedTotal}.`)
    }
    for (const row of page.batch) {
      const campaignId = text(row?.campaignId)
      if (!id.test(campaignId) || seen.has(campaignId)) throw new Error(`Unexpected sender pagination in folder ${folder}.`)
      seen.add(campaignId)
      rows.push(row)
    }
    if (expectedTotal !== undefined && rows.length >= expectedTotal) break
    if (!page.batch.length || (expectedTotal === undefined && page.batch.length < Math.min(limit, 100))) break
  }
  return rows
}

export async function copyIContactSenderProperties(args: {
  destinationFolderId: string
  sourceFolderIds: string[]
  dryRun: boolean
}) {
  const { destinationFolderId, sourceFolderIds, dryRun } = args
  if (!id.test(destinationFolderId) || sourceFolderIds.length < 1 || sourceFolderIds.length > 10 ||
    sourceFolderIds.some((source) => !id.test(source) || source === destinationFolderId)) {
    throw new Error('Provide a destination and one to ten different source folder IDs.')
  }
  const config = getIContactConfigFromEnv()
  if (!config) throw new Error('iContact credentials are not configured.')
  const account = await resolveIContactAccountId(config)
  if (!id.test(account)) throw new Error('Invalid configured iContact account.')
  const { clientfolders } = await listIContactClientFolders(config, account)
  const folderIds = new Set(clientfolders.map((folder) => text(folder.clientFolderId)))
  if ([destinationFolderId, ...sourceFolderIds].some((folder) => !folderIds.has(folder))) {
    throw new Error('A folder was not found in the configured iContact account.')
  }

  const destination = await listIContactSenderProperties(config, account, destinationFolderId)
  const folders = [...new Set(sourceFolderIds)]
  const sourceReads = await Promise.allSettled(
    folders.map((folderId) => listIContactSenderProperties(config, account, folderId)),
  )
  const sourceErrors = []
  const sources = []
  for (const [index, read] of sourceReads.entries()) {
    const folderId = folders[index]!
    if (read.status === 'fulfilled') {
      sources.push({ folderId, rows: read.value })
    } else {
      sourceErrors.push({
        folderId,
        reason: read.reason instanceof Error ? read.reason.message : 'Unable to read source sender properties.',
      })
    }
  }
  const results = []
  const planned = new Map<string, string>()
  let createdCount = 0
  for (const { folderId, rows } of sources) {
    for (const source of rows) {
      const sourceCampaignId = text(source.campaignId)
      const sender = {
        sourceFolderId: folderId,
        sourceCampaignId,
        name: text(source.name),
        fromName: text(source.fromName),
        fromEmail: text(source.fromEmail),
      }
      const nameIsTaken = (row: Row) => {
        const name = text(row.name).toLowerCase()
        const existing = planned.get(name)
        return (existing !== undefined && existing !== getIContactSenderIdentity(row)) ||
          destination.some(candidate => text(candidate.name).toLowerCase() === name)
      }
      const copy = nameIsTaken(source) ? senderWithUniqueCopyName(source) : source
      const destinationName = text(copy.name)
      const nameKey = destinationName.toLowerCase()
      const key = getIContactSenderIdentity(copy)
      const matches = findIContactSenderCopies(destination, source)
      if (isArchivedIContactSender(source) || !sender.name || !sender.fromEmail || !sender.fromName) {
        results.push({ ...sender, status: 'skipped', reason: isArchivedIContactSender(source) ? 'archived source' : 'missing sender fields' })
      } else if (matches.length > 1 || matches.some(isArchivedIContactSender)) {
        results.push({ ...sender, status: 'conflict', reason: 'ambiguous or archived destination match' })
      } else if (matches.length === 1) {
        results.push({ ...sender, status: 'existing', destinationCampaignId: text(matches[0]?.campaignId) })
      } else if (nameIsTaken(copy)) {
        results.push({ ...sender, status: 'conflict', reason: 'destination copy name is already used' })
      } else if (dryRun) {
        results.push({ ...sender, destinationName, status: planned.has(nameKey) ? 'duplicate in sources' : 'would create' })
        planned.set(nameKey, key)
      } else if (createdCount >= maxCreatesPerRequest) {
        results.push({ ...sender, status: 'pending', reason: 'Run the copy again to continue with the remaining senders.' })
      } else {
        try {
          const result = await iContactFetch(config, pathFor(account, destinationFolderId), {
            method: 'POST', body: [writable(copy)],
          })
          if (!result.ok) throw new Error(`iContact rejected creation (HTTP ${result.status}).`)
          const verified = await listIContactSenderProperties(config, account, destinationFolderId)
          const copies = verified.filter((row) => getIContactSenderIdentity(row) === key && !isArchivedIContactSender(row))
          if (copies.length !== 1) {
            throw new Error('The create request succeeded but the new sender could not be verified. Re-run the preview before retrying.')
          }
          const campaignId = text(copies[0]?.campaignId)
          destination.splice(0, destination.length, ...verified)
          results.push({ ...sender, status: 'created', destinationName, destinationCampaignId: campaignId })
          createdCount += 1
        } catch (error) {
          results.push({ ...sender, status: 'failed', reason: error instanceof Error ? error.message : 'request failed' })
          return { destinationFolderId, dryRun, stoppedEarly: true, sourceErrors, results }
        }
      }
    }
  }
  return { destinationFolderId, dryRun, stoppedEarly: false, sourceErrors, results }
}
