'use client'

import { Button, useConfig } from '@payloadcms/ui'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  CircleAlert,
  ExternalLink,
  Link2,
  MailCheck,
  RefreshCw,
  Send,
  TriangleAlert,
  X,
} from 'lucide-react'
import { formatAdminURL } from 'payload/shared'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { EmailWorkflowLinkCheck } from '@/lib/email/workflowTypes'

import { EmailCampaignShell } from './EmailCampaignShell'
import { useEmailWorkflow } from './useEmailWorkflow'

type EmailPreview = {
  html: string
  text: string
}

type PreparedTest = {
  contentRevision: string
  listId: string
  recipientEmail: string
}

const omittedReviewChecks = new Set(['test-recipient', 'compliance-address', 'unsubscribe', 'send-status', 'audience'])

type AutomationPilot = {
  busy: boolean
  pending: { runId: string; subject: string } | null
  recipientEmail: string
}

function LinkStateIcon({ state }: { state: EmailWorkflowLinkCheck['status'] }) {
  if (state === 'invalid') return <X aria-hidden="true" />
  if (state === 'warning') return <TriangleAlert aria-hidden="true" />
  return <Check aria-hidden="true" />
}

export function EmailReviewStageViewClient({
  emailId,
  title,
}: {
  emailId: string
  title: string
}) {
  const {
    config: {
      routes: { admin: adminRoute },
    },
  } = useConfig()
  const {
    error: workflowError,
    isLoading: workflowLoading,
    refresh: refreshWorkflow,
    workflow,
  } = useEmailWorkflow(emailId)
  const [preview, setPreview] = useState<EmailPreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewLoading, setPreviewLoading] = useState(true)
  const [sendingPreview, setSendingPreview] = useState(false)
  const [previewSendResult, setPreviewSendResult] = useState<{ message: string; error?: boolean } | null>(null)
  const [previewSize, setPreviewSize] = useState<'desktop' | 'mobile'>('desktop')
  const [testRecipientDraft, setTestRecipientDraft] = useState<string | null>(null)
  const [preparedTest, setPreparedTest] = useState<PreparedTest | null>(null)
  const [state, setState] = useState<'error' | 'idle' | 'refreshing' | 'sendingTest' | 'sent'>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [automationPilot, setAutomationPilot] = useState<AutomationPilot | null>(null)
  const [pilotError, setPilotError] = useState<string | null>(null)
  const [pilotBusy, setPilotBusy] = useState(false)
  const loadVersion = useRef(0)
  const baseURL = useMemo(
    () => formatAdminURL({ adminRoute, path: `/collections/emails/${emailId}` }),
    [adminRoute, emailId],
  )
  const builderURL = '/live-editor/emails/' + encodeURIComponent(emailId)
  const deliveryURL = `${baseURL}/delivery`
  const testRecipient = testRecipientDraft ?? workflow?.email.recipientEmail ?? ''
  const currentRevision = workflow?.email.contentRevision
  const confirmedPreparation = preparedTest?.contentRevision === currentRevision &&
    preparedTest?.recipientEmail === testRecipient.trim().toLowerCase() ? preparedTest : null
  const sendTestURL = `/api/emails/${encodeURIComponent(emailId)}/send-test`
  const previewURL = `/api/emails/${encodeURIComponent(emailId)}/preview`
  const isPilotRecipient = testRecipient.trim().toLowerCase() === automationPilot?.recipientEmail
  const pendingAutomationTest = automationPilot?.pending

  const loadPreview = useCallback(async () => {
    const version = ++loadVersion.current

    try {
      const response = await fetch(previewURL, {
        cache: 'no-store',
        credentials: 'include',
      })
      if (!response.ok) throw new Error(await response.text())
      const nextPreview = await response.json() as EmailPreview
      if (loadVersion.current !== version) return
      setPreviewError(null)
      setPreview(nextPreview)
    } catch (loadError) {
      if (loadVersion.current !== version) return
      setPreviewError(loadError instanceof Error ? loadError.message : 'Unable to load email preview')
    } finally {
      if (loadVersion.current === version) setPreviewLoading(false)
    }
  }, [previewURL])

  useEffect(() => {
    void loadPreview()
  }, [loadPreview])

  const loadAutomationPilot = useCallback((signal?: AbortSignal) => (
    fetch(sendTestURL, { cache: 'no-store', credentials: 'include', signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(await response.text())
        const result = await response.json() as AutomationPilot | null
        if (signal?.aborted) return
        setAutomationPilot(result)
        setPilotError(null)
      })
      .catch((error: unknown) => {
        if (signal?.aborted) return
        setPilotError(error instanceof Error ? error.message : 'Unable to load the automation pilot.')
      })
  ), [sendTestURL])

  useEffect(() => {
    const controller = new AbortController()
    void loadAutomationPilot(controller.signal)
    return () => controller.abort()
  }, [loadAutomationPilot])

  async function refreshReview() {
    setState('refreshing')
    setMessage(null)
    await Promise.all([
      refreshWorkflow({ quiet: true }),
      loadPreview(),
      loadAutomationPilot(),
    ])
    setState('idle')
  }

  async function emailPreview() {
    setSendingPreview(true)
    setPreviewSendResult(null)
    try {
      const response = await fetch(previewURL, { credentials: 'include', method: 'POST' })
      if (!response.ok) throw new Error(await response.text())
      const result = await response.json() as { message: string }
      setPreviewSendResult(result)
    } catch (error) {
      setPreviewSendResult({ error: true, message: error instanceof Error ? error.message : 'Unable to email the preview.' })
    } finally {
      setSendingPreview(false)
    }
  }

  async function sendTest() {
    const recipientEmail = testRecipient.trim()
    if (!recipientEmail || !currentRevision) {
      setState('error')
      setMessage('Enter the email address that should receive the test.')
      return
    }

    setState('sendingTest')
    setMessage(null)

    try {
      const response = await fetch(sendTestURL, {
        body: JSON.stringify({
          recipientEmail,
          expectedRevision: currentRevision,
          ...(confirmedPreparation ? { preparedListId: confirmedPreparation.listId } : { dryRun: true }),
        }),
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        method: 'POST',
      })
      if (!response.ok) throw new Error(await response.text())
      const payload = await response.json() as {
        activeRecipientCount?: number
        contentRevision?: string
        listId?: string
        message?: string
        recipientEmail?: string
        testedRevisionHash?: string
      }
      if (!confirmedPreparation) {
        if (payload.activeRecipientCount !== 1 || !payload.listId || !payload.recipientEmail || payload.contentRevision !== currentRevision) {
          throw new Error('The test recipient could not be verified for this version.')
        }
        setPreparedTest({
          contentRevision: currentRevision,
          listId: payload.listId,
          recipientEmail: payload.recipientEmail,
        })
        setState('idle')
        setMessage(null)
        return
      }
      setPreparedTest(null)
      await refreshWorkflow({ quiet: true })
      setState('sent')
      setMessage(payload.message || `Test sent to ${payload.recipientEmail || recipientEmail}.`)
    } catch (sendError) {
      setPreparedTest(null)
      setState('error')
      setMessage(sendError instanceof Error ? sendError.message : 'Unable to send test email')
    }
  }

  async function submitAutomationPilot(body: { automationPilot: true; expectedRevision: string; dryRun?: true } | { confirmAutomationRunId: string }) {
    setPilotBusy(true)
    setPilotError(null)
    setMessage(null)

    try {
      const response = await fetch(sendTestURL, {
        body: JSON.stringify(body),
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      })
      if (!response.ok) throw new Error(await response.text())
      const result = await response.json() as { message: string }
      setState('idle')
      setMessage(result.message)
    } catch (error) {
      setState('error')
      setMessage(error instanceof Error ? error.message : 'Unable to run the automation test.')
    } finally {
      await loadAutomationPilot()
      setPilotBusy(false)
    }
  }

  async function confirmLink(link: EmailWorkflowLinkCheck) {
    setState('refreshing')
    setMessage(null)

    try {
      const response = await fetch(`/api/emails/${encodeURIComponent(emailId)}/link-review`, {
        body: JSON.stringify({
          href: link.href,
          label: link.label,
          reason: link.reason || (link.remoteStatus ? `Remote check returned ${link.remoteStatus}` : undefined),
        }),
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        method: 'POST',
      })
      if (!response.ok) throw new Error(await response.text())
      await refreshWorkflow({ quiet: true })
      setState('idle')
      setMessage('Link warning confirmed.')
    } catch (confirmError) {
      setState('error')
      setMessage(confirmError instanceof Error ? confirmError.message : 'Unable to confirm link')
    }
  }

  const readiness = workflow?.readiness || null
  const links = readiness?.quality?.links || []
  const checklist = useMemo(() => {
    const order = { fail: 0, warn: 1, pass: 2 } as const
    return (readiness?.items || [])
      .filter((item) => !omittedReviewChecks.has(item.key))
      .sort((left, right) => order[left.status] - order[right.status])
  }, [readiness?.items])
  const visibleFailures = checklist.filter((item) => item.status === 'fail').length
  const visibleWarnings = checklist.filter((item) => item.status === 'warn').length
  const otherBlockers = readiness?.items.filter((item) => omittedReviewChecks.has(item.key) && item.status === 'fail')
  const invalidLinks = links.filter((link) => link.status === 'invalid')
  const testMatches = workflow?.test.state === 'current'
  const canContinue = Boolean(testMatches && readiness?.canSend)
  const editingLocked = workflow?.email.readOnly || false
  const pilotActionDisabled = editingLocked || !currentRevision || invalidLinks.length > 0 ||
    state === 'sendingTest' || pilotBusy || Boolean(automationPilot?.busy)

  return (
    <EmailCampaignShell
      activeStage="review"
      description="Review the message and links, then send a test of this version."
      emailId={emailId}
      error={workflowError || previewError}
      isLoading={workflowLoading}
      title={title}
      workflow={workflow}
    >
      <main className="email-stage email-stage--review">
        {message ? (
          <div aria-live="polite" className="email-stage__notice" data-state={state === 'error' ? 'error' : 'success'}>
            {message}
          </div>
        ) : null}

        <div className="email-stage__review-layout">
          <div className="email-stage__review-column">
            <section className="email-stage__preview-panel">
              <div className="email-stage__section-heading">
                <div>
                  <h2>Email preview</h2>
                  <p>Rendered from the latest saved content.</p>
                </div>
                <Button
                  buttonStyle="secondary"
                  disabled={state === 'refreshing'}
                  onClick={() => void refreshReview()}
                  size="small"
                  type="button"
                >
                  <RefreshCw aria-hidden="true" />
                  {state === 'refreshing' ? 'Checking links…' : 'Recheck links'}
                </Button>
              </div>
              <Button buttonStyle="secondary" disabled={sendingPreview || !preview} onClick={() => void emailPreview()} size="small" type="button">
                {sendingPreview ? 'Emailing preview…' : 'Email Preview to Me'}
              </Button>
              <p>Sends to your WebsiteGov account email. Use the test send to check iContact delivery.</p>
              {previewSendResult && (
                <div aria-live="polite" className="email-stage__notice" data-state={previewSendResult.error ? 'error' : 'success'}>
                  {previewSendResult.message}
                </div>
              )}
              <div className="email-stage__actions" role="group" aria-label="Email preview size">
                <button type="button" aria-pressed={previewSize === 'desktop'} onClick={() => setPreviewSize('desktop')}>Desktop</button>
                <button type="button" aria-pressed={previewSize === 'mobile'} onClick={() => setPreviewSize('mobile')}>Mobile</button>
              </div>
              <div className="email-stage__preview" data-preview-size={previewSize}>
                {preview?.html ? (
                  <iframe sandbox="" srcDoc={preview.html} title={`Preview of ${title}`} />
                ) : (
                  <div className="email-stage__preview-loading">
                    {previewLoading ? 'Rendering preview…' : 'Preview is unavailable.'}
                  </div>
                )}
              </div>
            </section>

            <section className="email-stage__panel email-stage__checklist-panel">
              <div className="email-stage__section-heading">
                <div>
                  <h2>Readiness checklist</h2>
                  <p>Review the content and test status of this version.</p>
                </div>
                <span className="email-stage__readiness-count">
                  {readiness ? `${visibleFailures} blocking · ${visibleWarnings} warning${visibleWarnings === 1 ? '' : 's'}` : 'Checking…'}
                </span>
              </div>
              <div className="email-stage__checklist">
                {checklist.map((item) => (
                  <div data-state={item.status} key={item.key}>
                    <span className="email-stage__check-icon">
                      {item.status === 'pass'
                        ? <Check aria-hidden="true" />
                        : item.status === 'warn'
                          ? <TriangleAlert aria-hidden="true" />
                          : <X aria-hidden="true" />}
                    </span>
                    <span>
                      <strong>{item.label}</strong>
                      <small>{item.message}</small>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div className="email-stage__review-column">
            <section className="email-stage__panel">
              <div className="email-stage__section-heading">
                <div>
                  <h2>Message</h2>
                  <p>What recipients will see in their inbox.</p>
                </div>
                <MailCheck aria-hidden="true" />
              </div>
              <dl className="email-stage__summary-list">
                <div><dt>Subject</dt><dd>{workflow?.email.subject || 'Missing subject'}</dd></div>
                <div><dt>Preheader</dt><dd>{workflow?.email.preheader || 'No preheader'}</dd></div>
                <div><dt>Reply-to</dt><dd>{workflow?.email.replyTo || 'Default sender'}</dd></div>
              </dl>
              {!editingLocked ? <a className="email-stage__text-link" href={builderURL + '?from=review'}>Edit message</a> : null}
            </section>

            <section className="email-stage__panel email-stage__links-panel">
              <div className="email-stage__section-heading">
                <div>
                  <h2>Links</h2>
                  {currentRevision && <p>Links for version {currentRevision.slice(0, 8)}</p>}
                </div>
                <span className="email-stage__readiness-count"><Link2 aria-hidden="true" />{links.length} links</span>
              </div>
              {links.length ? (
                <div className="email-stage__link-list">
                  {links.map((link, index) => (
                    <div data-state={link.status} key={`${link.href}-${index}`}>
                      <span className="email-stage__link-state"><LinkStateIcon state={link.status} /></span>
                      <span className="email-stage__link-copy">
                        <strong>{link.label || 'Link'}</strong>
                        {link.status === 'invalid' || !link.href ? (
                          <small>{link.href || 'Missing destination'}</small>
                        ) : link.status === 'merge' ? (
                          <small>Personalized for each recipient</small>
                        ) : (
                          <a href={link.href} rel="noopener noreferrer" target="_blank">
                            {link.finalUrl && link.finalUrl !== link.href ? 'In email: ' : ''}{link.href}
                            <ExternalLink aria-hidden="true" />
                          </a>
                        )}
                        {link.finalUrl && link.finalUrl !== link.href && (
                          <a href={link.finalUrl} rel="noopener noreferrer" target="_blank">Lands on: {link.finalUrl}<ExternalLink aria-hidden="true" /></a>
                        )}
                      </span>
                      <span className="email-stage__link-note">
                        {link.confirmed ? 'Manually confirmed' : link.status === 'merge' ? 'Recipient-specific' : link.reason || (link.remoteStatus ? `HTTP ${link.remoteStatus}` : 'Address format checked')}
                      </span>
                      {link.status === 'invalid' && !editingLocked && (
                        <a className="email-stage__text-link" href={link.location
                          ? builderURL + '?' + new URLSearchParams({
                              from: 'review',
                              block: link.location.blockId,
                              field: JSON.stringify(link.location.fieldPath),
                            })
                          : builderURL + '?from=review'}>Fix in Compose</a>
                      )}
                      {link.status === 'warning' && !link.confirmed ? (
                        <button disabled={state === 'refreshing'} onClick={() => void confirmLink(link)} type="button">
                          Confirm
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : <p className="email-stage__empty">No links were found in this email.</p>}
            </section>

            <section className="email-stage__panel email-stage__test-panel" data-state={workflow?.test.state || 'never'}>
              <div className="email-stage__section-heading">
                <div>
                  <h2>Send a test</h2>
                  <p>A successful test only approves the current content version.</p>
                </div>
                <Send aria-hidden="true" />
              </div>
              <div className="email-stage__test-state">
                {testMatches ? <CheckCircle2 aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
                <span>
                  {workflow?.test.state === 'current'
                    ? `Current version tested${workflow.test.sentAt ? ` ${new Date(workflow.test.sentAt).toLocaleString()}` : ''}.`
                    : workflow?.test.state === 'stale'
                      ? 'The message changed after the last successful test.'
                      : workflow?.test.state === 'failed'
                        ? 'The last test failed. Send another test.'
                        : 'This version has not been tested yet.'}
                </span>
              </div>
              <label className="email-stage__field">
                <span>Test recipient</span>
                <input
                  autoComplete="email"
                  disabled={editingLocked || state === 'sendingTest'}
                  inputMode="email"
                  onChange={(event) => {
                    setTestRecipientDraft(event.target.value)
                    setPreparedTest(null)
                  }}
                  placeholder="name@example.com"
                  type="email"
                  value={testRecipient}
                />
              </label>
              <Button
                buttonStyle="primary"
                disabled={editingLocked || !workflow?.availableActions.includes('sendTest') || invalidLinks.length > 0 || state === 'sendingTest' || isPilotRecipient}
                onClick={() => void sendTest()}
                type="button"
              >
                {state === 'sendingTest'
                  ? confirmedPreparation ? 'Sending test…' : 'Verifying recipient…'
                  : confirmedPreparation ? 'Confirm and send test' : 'Verify test recipient'}
              </Button>
              {confirmedPreparation && <p role="status">iContact verified one active recipient for this version: {confirmedPreparation.recipientEmail}.</p>}
              {pilotError ? <p role="alert">{pilotError}</p> : null}
              {automationPilot ? (
                <>
                  <p>Automation pilot inbox: {automationPilot.recipientEmail}</p>
                  {pendingAutomationTest ? (
                    <>
                      <p>Look for “{pendingAutomationTest.subject}” before confirming receipt.</p>
                      <Button
                        buttonStyle="secondary"
                        disabled={pilotBusy}
                        onClick={() => void submitAutomationPilot({ confirmAutomationRunId: pendingAutomationTest.runId })}
                        type="button"
                      >
                        Confirm Automation Test Received
                      </Button>
                    </>
                  ) : (
                    <div className="email-stage__actions">
                      <Button
                        buttonStyle="secondary"
                        disabled={pilotActionDisabled}
                        onClick={() => {
                          if (currentRevision) void submitAutomationPilot({ automationPilot: true, dryRun: true, expectedRevision: currentRevision })
                        }}
                        type="button"
                      >
                        Verify Update Without Sending
                      </Button>
                      <Button
                        buttonStyle="secondary"
                        disabled={pilotActionDisabled}
                        onClick={() => {
                          if (currentRevision) void submitAutomationPilot({ automationPilot: true, expectedRevision: currentRevision })
                        }}
                        type="button"
                      >
                        {automationPilot.busy ? 'Automation Test Pending' : 'Send Automation Test'}
                      </Button>
                    </div>
                  )}
                </>
              ) : null}
            </section>
          </div>
        </div>

        <footer className="email-stage__footer email-stage__footer--review">
          <div>
            {canContinue ? (
              <>
                <CheckCircle2 aria-hidden="true" />
                <span>This exact version is tested and ready for delivery.</span>
              </>
            ) : (
              <>
                <CircleAlert aria-hidden="true" />
                <span>{otherBlockers?.length
                  ? otherBlockers.map((item) => item.message).join(' ')
                  : 'Resolve blocking checks and send a successful test to continue.'}</span>
              </>
            )}
          </div>
          <Button
            buttonStyle="primary"
            disabled={!canContinue}
            el="link"
            to={deliveryURL}
            type="button"
          >
            Continue to Delivery
            <ArrowRight aria-hidden="true" />
          </Button>
        </footer>
      </main>
    </EmailCampaignShell>
  )
}
