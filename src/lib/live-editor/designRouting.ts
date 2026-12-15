import type { Model, ModelRequest } from '@openai/agents'
import type { DesignChatRequest } from './designChatProtocol'

export const groups = {
  layout: [
    'write_markup',
    'design_section',
    'insert_section',
    'redesign_section',
    'improve_typography',
    'configure_editable_fields',
    'read_catalog',
    'read_section_elements',
  ],
  interactive: ['style_interactive_cards', 'create_comparison_chart', 'read_section_elements'],
  forms: ['find_forms', 'create_form', 'edit_form', 'read_section_elements'],
  media: ['find_media', 'browse_gallery', 'import_image', 'generate_image'],
  review: ['review_layout', 'repair_responsive_layout', 'read_preview', 'scroll_preview'],
  reference: ['match_reference_layout', 'capture_reference_page', 'read_reference_image'],
  research: ['web_search', 'web_search_preview'],
} as const
export type Group = keyof typeof groups
export const core = new Set([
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
  'discover_tools',
])
const short = (name: string) => name.replace(/^live_editor_/, '')
export function routeDesign(request: DesignChatRequest) {
  const text = request.message.content
  const enabled = new Set<Group>()
  const matches: Record<Group, RegExp> = {
    layout:
      /\b(markup|layout|design|redesign|build|section|typography|heading|spacing|responsive|columns?|editable)\b/i,
    interactive: /\b(interactive|calculators?|cards?|charts?|graphs?|choices|playlist)\b/i,
    forms: /\b(forms?|signup|sign-up|registration|survey|petition)\b/i,
    media: /\b(gallery|media|photos?|images?|artwork|videos?|illustrations?)\b/i,
    review: /\b(overflow|mobile|desktop|tablet|review layout|repair|clipped|overlap)\b/i,
    reference: /https:\/\/|\b(reference|replicate|recreate|match|screenshot)\b/i,
    research: /\b(research|web search|look up|search online|find links?)\b/i,
  }
  for (const group of Object.keys(groups) as Group[])
    if (matches[group].test(text)) enabled.add(group)
  const simple =
    /\b(rename|reword|typo|spelling|label only|only the .*label)\b/i.test(text) &&
    !/(layout|spacing|restyle|redesign|colors?|colours?|typography|padding|font|mobile|style)/i.test(
      text,
    )
  const visual =
    !simple &&
    (request.message.attachments.some((a) => a.kind === 'image') ||
      /\b(build|layout|add|improve|create|design|redesign|restyle|style|spacing|typography|colors?|colours?|responsive|mobile|font|padding|recreate|rebuild|match|align|resize|compact|visual|rearrange|move)\b/i.test(
        text,
      ))
  if (simple) enabled.clear()
  return {
    visual,
    enabled,
    has: (name: string) =>
      core.has(short(name)) || [...enabled].some((g) => groups[g].some((n) => n === short(name))),
  }
}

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
  available: (name: string) => boolean,
): Model {
  return {
    getResponse: (r) => base.getResponse(r),
    async *getStreamedResponse(request: ModelRequest) {
      // Keep the provider's tool prefix identical when discovery changes the allowed set.
      function routed(input: ModelRequest): ModelRequest {
        const allowed = input.tools
          .filter((t) => available(t.name))
          .map((t) =>
            t.type === 'hosted_tool'
              ? { type: t.providerData?.type ?? t.name }
              : { type: 'function', name: t.name },
          )
        return {
          ...input,
          modelSettings: {
            ...input.modelSettings,
            providerData: {
              ...input.modelSettings.providerData,
              tool_choice: allowed.length
                ? { type: 'allowed_tools', mode: 'auto', tools: allowed }
                : 'none',
            },
          },
        }
      }
      let emitted = false
      try {
        for await (const event of base.getStreamedResponse(routed(request))) {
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
        yield* base.getStreamedResponse(
          routed({
            ...request,
            tools: request.tools.filter((t) => t.name !== rejected),
          }),
        )
      }
    },
  }
}
