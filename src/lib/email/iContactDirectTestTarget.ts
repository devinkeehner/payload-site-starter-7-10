import { z } from 'zod'

const folderId = z.string().regex(/^[1-9]\d*$/)
const targets = z.record(folderId, z.object({
  clientFolderId: folderId,
  fromEmail: z.string().trim().email(),
  recipientEmail: z.string().trim().email(),
}).strict())

export function getIContactDirectTestTarget(sourceFolderId: string) {
  const value = process.env.ICONTACT_DIRECT_TEST_TARGETS?.trim()
  if (!value) return undefined
  const configured = targets.parse(JSON.parse(value))
  return configured[sourceFolderId]
}

export function getIContactSharedTestFolderId(): string | undefined {
  const value = process.env.ICONTACT_DIRECT_TEST_FOLDER_ID?.trim()
  return value ? folderId.parse(value) : undefined
}
