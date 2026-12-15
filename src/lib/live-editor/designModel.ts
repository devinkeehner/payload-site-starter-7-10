import { compactReplay } from './designReplay'
import type { Model, ModelRequest } from '@openai/agents'

const core = new Set([
  'read_document',
  'read_markup',
  'edit_draft',
  'batch',
  'undo',
  'redo',
  'design_guide',
  'diagnostics',
  'capture_site_preview',
  'capture_canvas',
])
const short = (name: string) => name.replace(/^live_editor_/, '')
// Only log provider identifiers, never messages (may include prompt text or signed URLs).
export function providerFailure(cause: unknown) {
  const e = cause as {
    status?: unknown
    code?: unknown
    param?: unknown
    request_id?: unknown
    message?: unknown
  } | null
  const token = (v: unknown) =>
    typeof v === 'string' && /^[\w.[\]-]{1,120}$/.test(v) ? v : undefined
  return {
    status: typeof e?.status === 'number' ? e.status : undefined,
    code: token(e?.code),
    param: token(e?.param),
    requestId: token(e?.request_id),
    tool:
      typeof e?.message === 'string'
        ? e.message.match(/\b(live_editor_\w+|capture_reference_page)\b/)?.[1]
        : undefined,
  }
}

// Retry just the rejected model request, not the agent run or its draft/resource actions.
export function resilientModel(
  base: Model,
  disabled: Set<string>,
  report: (notice: string) => void,
): Model {
  return {
    getResponse: (r) => base.getResponse(r),
    async *getStreamedResponse(request: ModelRequest) {
      if (Array.isArray(request.input)) request = { ...request, input: compactReplay(request.input) }
      let emitted = false
      try {
        for await (const event of base.getStreamedResponse(request)) {
          emitted = true
          yield event
        }
      } catch (cause) {
        if (emitted || request.signal?.aborted) throw cause
        const info = providerFailure(cause)
        const index = info.param?.match(/^tools\[(\d+)\]/)?.[1]
        const rejected =
          info.tool ?? (index === undefined ? undefined : request.tools[Number(index)]?.name)
        if (
          info.status !== 400 ||
          !rejected ||
          core.has(short(rejected)) ||
          !request.tools.some((t) => t.name === rejected)
        )
          throw cause
        disabled.add(rejected)
        console.warn('[design chat] Isolated optional tool', { ...info, tool: rejected })
        report('Continuing without ' + short(rejected).replaceAll('_', ' '))
        yield* base.getStreamedResponse({
          ...request,
          tools: request.tools.filter((t) => t.name !== rejected),
        })
      }
    },
  }
}
