// Keep specific dynamic endpoints beside Payload's REST catch-all so Next routes them first.
import configPromise from '@payload-config'
import { createPayloadRequest } from 'payload'

import { canUseEmailFeatures } from '@/lib/access/isSuperUser'
import { prepareEmailLayoutForRender } from '@/lib/email/footerContext'
import { renderEmail } from '@/lib/email/renderEmail'
import { getEmailWebVersionUrl } from '@/lib/email/webVersion'
import { isSameOriginDraftRequest } from '@/lib/live-editor/emailDraft'

type EmailDoc = {
  emailList?: unknown
  layout?: unknown[] | null
  preheader?: string | null
  subject?: string | null
}

async function getAuthenticatedPayloadRequest(req: Request) {
  const payloadReq = await createPayloadRequest({
    canSetHeaders: false,
    config: configPromise,
    request: req,
  })

  return { payload: payloadReq.payload, req: payloadReq, user: payloadReq.user }
}

function getRequestOrigin(req: Request): string {
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
  const host = forwardedHost || req.headers.get('host')?.split(',')[0]?.trim()
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const requestUrl = new URL(req.url)
  const protocol = forwardedProto || requestUrl.protocol.replace(':', '') || 'https'

  return host ? `${protocol}://${host}` : requestUrl.origin
}

async function renderSavedPreview(
  req: Request,
  id: string,
  { payload, req: payloadReq }: Awaited<ReturnType<typeof getAuthenticatedPayloadRequest>>,
) {
  const email = (await payload.findByID({
    collection: 'emails',
    depth: 2,
    draft: true,
    id,
    overrideAccess: false,
    req: payloadReq,
  })) as EmailDoc
  const { layout } = await prepareEmailLayoutForRender({
    email: email as Record<string, unknown>,
    payload,
    req: payloadReq,
  })
  const origin = getRequestOrigin(req)
  const subject = email.subject || 'Email preview'
  const rendered = await renderEmail({
    layout,
    origin,
    preheader: email.preheader || '',
    subject,
    webVersionUrl: getEmailWebVersionUrl(id, origin),
  })
  return { rendered, subject }
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const context = await getAuthenticatedPayloadRequest(req)
  if (!canUseEmailFeatures(context.user)) {
    return new Response('Unauthorized', { status: 403 })
  }

  try {
    const { rendered } = await renderSavedPreview(req, id, context)
    return Response.json(rendered)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to render email preview'
    return new Response(message, { status: 500 })
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isSameOriginDraftRequest(req)) return new Response('Forbidden', { status: 403 })

  const context = await getAuthenticatedPayloadRequest(req)
  if (!context.user || !canUseEmailFeatures(context.user)) return new Response('Unauthorized', { status: 403 })
  const recipient = context.user.email?.trim()
  if (!recipient || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(recipient)) {
    return new Response('Your WebsiteGov account needs a valid email address to receive a preview.', { status: 400 })
  }

  try {
    const { id } = await params
    const { rendered, subject } = await renderSavedPreview(req, id, context)
    await context.payload.sendEmail({
      ...rendered,
      subject: `[PREVIEW] ${subject}`.replace(/[\r\n]+/g, ' ').slice(0, 255),
      to: recipient,
    })
    return Response.json({ message: `Preview emailed to ${recipient}.` })
  } catch {
    return new Response('Could not email the preview. Check your inbox before trying again.', { status: 500 })
  }
}
