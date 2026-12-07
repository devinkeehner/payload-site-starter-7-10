import { createHash } from 'node:crypto'
import { APIError, type PayloadRequest } from 'payload'

const MINUTE = 60_000
const WINDOW = 15 * MINUTE
const HISTORY = 24 * 60 * MINUTE

type CooldownState = {
  _id: string
  attempts: number[]
  blockedUntil: number
  lastLockoutAt: number
  lockouts: number
  expiresAt: Date
}

function advanceCooldown(
  state: Pick<CooldownState, 'attempts' | 'lastLockoutAt' | 'lockouts'>,
  now: number,
) {
  const attempts = state.attempts.filter((attempt) => attempt >= now - WINDOW)
  const lockouts = state.lastLockoutAt > now - HISTORY ? state.lockouts : 0
  if (attempts.length >= 2) {
    const blockedUntil = now + (15 + 30 * lockouts) * MINUTE
    return {
      attempts: [],
      blockedUntil,
      lastLockoutAt: now,
      lockouts: lockouts + 1,
      expiresAt: new Date(Math.max(blockedUntil, now + HISTORY)),
    }
  }

  return {
    attempts: [...attempts, now],
    blockedUntil: 0,
    lastLockoutAt: state.lastLockoutAt,
    lockouts,
    expiresAt: new Date(Math.max(now + WINDOW, state.lastLockoutAt + HISTORY)),
  }
}

const ttlIndexes = new WeakMap<object, Promise<string>>()

export async function enforceSubmissionCooldown(
  req: PayloadRequest,
  { submitterIP, submitterEmail }: { submitterIP: string; submitterEmail: string },
) {
  const exemptIPs = (process.env.FORM_SUBMISSION_COOLDOWN_EXEMPT_IPS || '')
    .split(',').map((value) => value.trim()).filter(Boolean)
  const exemptDomains = (process.env.FORM_SUBMISSION_COOLDOWN_EXEMPT_EMAIL_DOMAINS || '')
    .split(',').map((value) => value.trim().toLowerCase()).filter(Boolean)
  if (exemptIPs.includes(submitterIP) || exemptDomains.includes(submitterEmail.split('@')[1] || '')) return

  // These keys are shared by all forms and tenants on this Payload database.
  const identities = (['submitterEmail', 'submitterIP'] as const)
    .map((field) => ({ field, value: field === 'submitterEmail' ? submitterEmail : submitterIP }))
    .filter(({ value }) => value)
    .map((identity) => ({
      ...identity,
      id: createHash('sha256').update(`${identity.field}:${identity.value}`).digest('hex'),
    }))
  if (!identities.length) return

  const { payload } = req
  const connection = payload.db.connection
  const db = connection?.db
  if (!db) throw new Error('The form submission cooldown database is unavailable.')
  const collection = db.collection<CooldownState>('form_submission_cooldowns')
  let ttlIndex = ttlIndexes.get(db)
  if (!ttlIndex) {
    ttlIndex = collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch((error) => {
      ttlIndexes.delete(db)
      throw error
    })
    ttlIndexes.set(db, ttlIndex)
  }
  await ttlIndex

  const session = connection.getClient().startSession()
  let blockedUntil: number
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        blockedUntil = await session.withTransaction(async () => {
          const states = await collection.find(
            { _id: { $in: identities.map(({ id }) => id) } },
            { session },
          ).toArray()
          const now = Date.now()
          const activeBlock = Math.max(0, ...states.map((state) => state.blockedUntil))
          if (activeBlock > now) return activeBlock

          const updates = []
          for (const { field, id, value } of identities) {
            let state = states.find(({ _id }) => _id === id)
            if (!state) {
              // Include recent submissions saved before cooldown state was introduced.
              const { docs } = await payload.find({
                collection: 'form-submissions',
                where: {
                  [field]: { equals: value },
                  createdAt: { greater_than_equal: new Date(now - WINDOW).toISOString() },
                },
                sort: '-createdAt',
                depth: 0,
                limit: 2,
                overrideAccess: true,
                select: { createdAt: true },
              })
              state = {
                _id: id,
                attempts: docs.map(({ createdAt }) => Date.parse(createdAt)),
                blockedUntil: 0,
                lastLockoutAt: 0,
                lockouts: 0,
                expiresAt: new Date(now),
              }
            }
            updates.push({ _id: id, ...advanceCooldown(state, now) })
          }

          const newBlock = Math.max(...updates.map((state) => state.blockedUntil))
          for (const state of updates) {
            // A rejection should only update identities that reached the threshold.
            if (!newBlock || state.blockedUntil) {
              await collection.replaceOne({ _id: state._id }, state, { session, upsert: true })
            }
          }
          return newBlock
        })
        break
      } catch (error) {
        // Two first-time transactions can race to insert the same unique key.
        if (attempt >= 2 || !error || typeof error !== 'object' || !('code' in error) || error.code !== 11000) {
          throw error
        }
      }
    }
  } finally {
    await session.endSession()
  }

  if (blockedUntil) {
    const retryAfter = Math.max(1, Math.ceil((blockedUntil - Date.now()) / 1000))
    const minutes = Math.ceil(retryAfter / 60)
    req.responseHeaders ??= new Headers()
    req.responseHeaders.set('Retry-After', String(retryAfter))
    throw new APIError(
      `Too many submissions. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
      429,
      { retryAfter },
    )
  }
}
