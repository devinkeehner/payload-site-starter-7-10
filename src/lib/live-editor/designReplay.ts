import type { AgentInputItem } from '@openai/agents'

type Result = Extract<AgentInputItem, { type: 'function_call_result' }>
type Data = Record<string, unknown>
function object(value: unknown): Data {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Data) : {}
}
function parse(text: string): Data {
  try {
    return object(JSON.parse(text))
  } catch {
    return {}
  }
}
function resultText(output: Result['output']) {
  return typeof output === 'string'
    ? output
    : !Array.isArray(output) && output.type === 'text'
      ? output.text
      : ''
}

const reads = new Set(['live_editor_read_document', 'live_editor_read_markup'])
const previews = new Set(['live_editor_capture_site_preview', 'live_editor_capture_canvas'])
const edits = new Set([
  'live_editor_edit_draft',
  'live_editor_batch',
  'live_editor_write_markup',
  'live_editor_design_section',
  'live_editor_insert_section',
])

// Transform only the copy sent to the provider. Preserve calls, encrypted reasoning,
// references and error results. The SDK, CMS draft and undo history stay intact.
export function compactReplay(input: AgentInputItem[]): AgentInputItem[] {
  const replay = input.slice()
  const calls = new Map<string, string>()
  const snapshots = new Map<string, { index: number; revision: number; data: string }>()
  const captures = new Map<string, number>()
  const galleries = new Map<number, string[]>()
  for (const [index, item] of input.entries()) {
    if (item.type === 'function_call') {
      calls.set(item.callId, item.arguments)
      continue
    }
    if (item.type !== 'function_call_result' || item.status !== 'completed') continue
    const { output, name, callId } = item
    const raw = calls.get(callId)
    if (!raw) continue
    if (Array.isArray(output) && output.some((part) => part.type === 'input_image')) {
      if (previews.has(name)) {
        const { viewport, position, heading, blockId } = parse(raw)
        const key = JSON.stringify([name, viewport, position, heading, blockId])
        const prior = captures.get(key)
        if (prior !== undefined) {
          const prev = input[prior]
          if (prev?.type === 'function_call_result')
            replay[prior] = {
              ...prev,
              output: 'Superseded by a newer screenshot of the same view.',
            }
        }
        captures.set(key, index)
      } else if (name === 'live_editor_browse_gallery') {
        const ids = output.flatMap((part) => {
          const id = part.type === 'input_text' && parse(part.text).mediaId
          return typeof id === 'string' ? [id] : []
        })
        if (ids.length) galleries.set(index, ids)
      }
      continue
    }
    const text = resultText(output)
    const result = parse(text)
    if (result.ok !== true) continue
    const data = object(result.data)
    const revision = data.revision
    if (
      reads.has(name) &&
      typeof revision === 'number' &&
      (Array.isArray(data.blocks) || Array.isArray(data.sections))
    ) {
      const key = JSON.stringify([name, parse(raw).blockId])
      const prior = snapshots.get(key)
      const serialized = JSON.stringify(data)
      if (prior?.data === serialized && serialized.length > 350) {
        // Keep the earlier cached result byte-identical on repeated reads.
        replay[index] = {
          ...item,
          output: JSON.stringify({
            ok: true,
            revision,
            unchangedSinceCall: (input[prior.index] as Result).callId,
            secondsRemaining: result.secondsRemaining,
          }),
        }
        continue
      }
      if (prior && prior.revision < revision && prior.data.length > 350) {
        const prev = input[prior.index] as Result
        replay[prior.index] = {
          ...prev,
          output: JSON.stringify({ ok: true, revision: prior.revision, supersededBy: callId }),
        }
      }
      snapshots.set(key, { index, revision, data: serialized })
    }
    if (!edits.has(name) || result.changed !== true) continue
    // Only release thumbnails when a successful edit actually uses a candidate.
    for (const [at, ids] of galleries) {
      if (
        !ids.some(
          (id) =>
            raw.includes(JSON.stringify(id)) ||
            raw.includes(JSON.stringify(id).replaceAll('"', '\\"')) ||
            raw.includes("'" + id + "'"),
        )
      )
        continue
      const gallery = input[at] as Result
      if (Array.isArray(gallery.output)) {
        const metadata = gallery.output.filter((part) => part.type === 'input_text')
        replay[at] = {
          ...gallery,
          output: JSON.stringify({
            candidates: metadata.map((part) => parse(part.text)).filter((row) => row.mediaId),
            note: 'Thumbnails omitted after selection. Browse by mediaId to inspect again.',
          }),
        }
      }
      galleries.delete(at)
    }
    // Remove only redundant document echoes from successful edit receipts.
    if (text.length > 800 && typeof revision === 'number' && !data.error && !data.warnings) {
      const receipt = { ...data }
      for (const key of ['document', 'layout', 'blocks', 'sections', 'markup']) delete receipt[key]
      replay[index] = { ...item, output: JSON.stringify({ ...result, data: receipt }) }
    }
  }
  return replay
}
