import type { EditorAgentState } from '@/lib/live-editor/agent'
import type { UnsteadyAgentBinding } from '@/lib/live-editor/siteTools'
import { MAX_CHAT_IMAGE, type DesignToolCall } from '@/lib/live-editor/designChatProtocol'

export async function stageSitePreview(apiURL: string, { revision, document: draft }: EditorAgentState, signal?: AbortSignal, callId?: string) {
  const timeout = AbortSignal.timeout(12_000)
  const response = await fetch(`${apiURL}/${callId ? 'design-chat/preview' : callId===''?'preview?capture=1':'preview'}`, {
    method: 'POST', credentials: 'same-origin', signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callId:callId||undefined, layout: draft.layout ?? [], title: typeof draft.title === 'string' ? draft.title : undefined, revision }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || typeof result?.url !== 'string') throw new Error(result?.error || 'The website preview could not start.')
  return { url: result.url as string, revision }
}

export async function captureDesignSite({ apiURL, binding, call, signal }: {
  apiURL: string
  binding: UnsteadyAgentBinding
  call: DesignToolCall
  signal: AbortSignal
}): Promise<{ screenshot: string; info: unknown }> {
  const args = call.arguments as { viewport?: unknown; heading?: unknown; position?: unknown } | null
  const width = args?.viewport === 'mobile' ? 390 : args?.viewport === 'tablet' ? 820 : 1440
  const { url: href, revision } = await stageSitePreview(apiURL, binding.getState(), signal, call.id)
  signal.throwIfAborted()
  const url = new URL(href)
  const frame = document.createElement('iframe')
  frame.title = 'Design assistant website preview'
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  frame.inert = true
  frame.tabIndex = -1
  frame.referrerPolicy = 'no-referrer'
  // Chromium pauses animation frames in offscreen cross-origin frames. The preview's JPEG renderer needs one to finish.
  frame.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:900px;border:0;opacity:0;z-index:-1;pointer-events:none;`
  const captureSignal = AbortSignal.any([signal, AbortSignal.timeout(24_000)])
  try {
    const preview = await new Promise<{ screenshot: string; info: unknown }>((resolve, reject) => {
      captureSignal.throwIfAborted()
      let ready = false
      const receive = (event: MessageEvent) => {
        if (event.origin !== url.origin || event.source !== frame.contentWindow) return
        if (event.data?.type === 'design-preview-ready') {
          ready = true
          frame.contentWindow?.postMessage({
            type: 'design-preview-capture',
            heading: typeof args?.heading === 'string' ? args.heading.slice(0, 180) : undefined,
            position: args?.position,
          }, url.origin)
          return
        }
        if (event.data?.type !== 'design-preview-result') return
        dispose()
        if (typeof event.data.screenshot !== 'string' || event.data.screenshot.length > MAX_CHAT_IMAGE || event.data.info?.revision !== revision) {
          reject(new Error(typeof event.data.error === 'string' ? event.data.error : 'Unable to draw the website preview.'))
        } else resolve({ screenshot: event.data.screenshot, info: event.data.info })
      }
      const stop = () => {
        dispose()
        reject(signal.aborted ? signal.reason : new Error(ready
          ? 'The website preview loaded but timed out while drawing its screenshot.'
          : 'The website preview timed out before it was ready to capture.'))
      }
      const dispose = () => {
        window.removeEventListener('message', receive)
        captureSignal.removeEventListener('abort', stop)
      }
      window.addEventListener('message', receive)
      captureSignal.addEventListener('abort', stop, { once: true })
      frame.src = url.href
      document.body.appendChild(frame)
    })
    if (binding.getState().revision !== revision) throw new Error('The draft changed during capture. Inspect the latest revision.')
    return preview
  } finally {
    frame.remove()
  }
}
