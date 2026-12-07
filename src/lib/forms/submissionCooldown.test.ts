import type { PayloadRequest } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { enforceSubmissionCooldown } from './submissionCooldown'

const MINUTE = 60_000
const origin = Date.parse('2026-12-06T12:00:00Z')

function setup() {
  const states = new Map<string, { _id: string }>()
  const collection = {
    createIndex: async () => 'expiresAt_1',
    find: ({ _id }: { _id: { $in: string[] } }) => ({
      toArray: async () => _id.$in.flatMap((id) => states.get(id) ?? []),
    }),
    replaceOne: async ({ _id }: { _id: string }, state: { _id: string }) => states.set(_id, state),
  }
  const session = {
    withTransaction: async (run: () => Promise<number>) => run(),
    endSession: async () => {},
  }
  const find = vi.fn(async () => ({ docs: [] as { createdAt: string }[] }))
  const payload = {
    db: {
      connection: {
        db: { collection: () => collection },
        getClient: () => ({ startSession: () => session }),
      },
    },
    find,
  }
  return {
    find,
    request: (tenant: string) => ({ payload, context: { tenant } }) as unknown as PayloadRequest,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('form submission cooldown', () => {
  it('enforces full 15-, 45-, and 75-minute lockouts without extending them during a retry', async () => {
    vi.stubEnv('FORM_SUBMISSION_COOLDOWN_EXEMPT_IPS', '')
    vi.stubEnv('FORM_SUBMISSION_COOLDOWN_EXEMPT_EMAIL_DOMAINS', '')
    const clock = vi.spyOn(Date, 'now').mockReturnValue(origin)
    const { request } = setup()
    const identity = { submitterEmail: 'visitor@example.test', submitterIP: '192.0.2.1' }
    let start = origin
    for (const duration of [15, 45, 75, 15]) {
      clock.mockReturnValue(start)
      await enforceSubmissionCooldown(request('site-a'), identity)
      clock.mockReturnValue(start + 5 * MINUTE)
      await enforceSubmissionCooldown(request('site-b'), identity)
      const req = request('site-b')
      const lockedAt = start + 10 * MINUTE
      clock.mockReturnValue(lockedAt)
      await expect(enforceSubmissionCooldown(req, identity)).rejects.toMatchObject({
        status: 429,
        data: { retryAfter: duration * 60 },
      })
      expect(req.responseHeaders?.get('Retry-After')).toBe(String(duration * 60))

      const unlockAt = lockedAt + duration * MINUTE
      clock.mockReturnValue(unlockAt - 1)
      await expect(enforceSubmissionCooldown(request('site-a'), identity)).rejects.toMatchObject({
        status: 429,
        data: { retryAfter: 1 },
      })
      start = duration === 75 ? lockedAt + 24 * 60 * MINUTE : unlockAt
    }
  })

  it('honors an IP lockout across tenants and counts recent saved submissions at rollout', async () => {
    vi.stubEnv('FORM_SUBMISSION_COOLDOWN_EXEMPT_IPS', '')
    vi.stubEnv('FORM_SUBMISSION_COOLDOWN_EXEMPT_EMAIL_DOMAINS', '')
    vi.spyOn(Date, 'now').mockReturnValue(origin)
    const { find, request } = setup()
    const submitterIP = '192.0.2.2'
    find.mockResolvedValueOnce({
      docs: [1, 2].map((offset) => ({ createdAt: new Date(origin - offset * MINUTE).toISOString() })),
    })
    await expect(enforceSubmissionCooldown(request('site-a'), { submitterIP, submitterEmail: '' }))
      .rejects.toMatchObject({ status: 429 })
    await expect(enforceSubmissionCooldown(request('site-b'), { submitterIP, submitterEmail: 'other@example.test' }))
      .rejects.toMatchObject({ status: 429 })
    expect(find).toHaveBeenCalledTimes(1)
  })
})
