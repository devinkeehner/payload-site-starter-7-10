import type { AgentInputItem } from '@openai/agents'
import { it, expect } from 'vitest'
import { compactReplay } from './designReplay'
import { designMeter } from './designUsage'

type Result = Extract<AgentInputItem, { type: 'function_call_result' }>
function pair(id: string, tool: string, args: object, output: Result['output']): AgentInputItem[] {
  const name = 'live_editor_' + tool
  return [
    {
      type: 'function_call',
      callId: id,
      name,
      arguments: JSON.stringify(args),
      status: 'completed',
    },
    { type: 'function_call_result', callId: id, name, output, status: 'completed' },
  ]
}
const pixels = (image: string): Result['output'] => [
  { type: 'input_text', text: '{"mediaId":"photo123","alt":"Dome"}' },
  { type: 'input_image', image },
]
const changed = JSON.stringify({ ok: true, changed: true, data: { revision: 2 } })

it('keeps independent views, failed results and reference images while replacing obsolete screenshots', () => {
  const input = [
    ...pair('a', 'capture_site_preview', { viewport: 'mobile' }, pixels('obsolete')),
    ...pair('b', 'capture_site_preview', { viewport: 'desktop' }, pixels('desktop')),
    ...pair('c', 'capture_site_preview', { viewport: 'mobile', heading: 'FAQ' }, pixels('FAQ')),
    ...pair('d', 'read_reference_image', {}, pixels('original')),
    ...pair('e', 'capture_site_preview', { viewport: 'mobile' }, pixels('latest')),
    ...pair('f', 'capture_site_preview', { viewport: 'mobile' }, '{"ok":false}'),
  ]
  const result = compactReplay(input)
  expect(result.slice(2)).toEqual(input.slice(2))
  expect(JSON.stringify(result)).not.toContain('obsolete')
  expect(JSON.stringify(input)).toContain('obsolete')
})

it('retains identifiers and alt text after a successful photo selection', () => {
  const input = [
    ...pair('a', 'browse_gallery', {}, pixels('thumbnail')),
    ...pair('b', 'edit_draft', { command: { value: 'photo123' } }, '{"ok":false}'),
  ]
  expect(compactReplay(input)).toEqual(input)
  const result = JSON.stringify(
    compactReplay([
      ...input,
      ...pair('c', 'edit_draft', { command: { value: 'photo123' } }, changed),
    ]),
  )
  expect(result).not.toContain('thumbnail')
  expect(result).toContain('Dome')
  expect(result).toContain('photo123')
})

it('preserves the first cached read, deduplicates repeated reads and retires stale markup by scope', () => {
  const read = (id: string, blockId: string, revision: number, markup: string) =>
    pair(
      id,
      'read_markup',
      { blockId },
      {
        type: 'text',
        text: JSON.stringify({
          ok: true,
          data: { revision, sections: [{ markup: markup.repeat(400) }] },
        }),
      },
    )
  const input = [
    ...read('a', 'hero', 1, 'old'),
    ...read('b', 'faq', 1, 'other'),
    ...read('c', 'hero', 1, 'old'),
  ]
  expect(compactReplay(input).slice(0, 5)).toEqual(input.slice(0, 5))
  expect(JSON.stringify(compactReplay(input)[5])).toContain('unchangedSinceCall')
  const replay = compactReplay([...input, ...read('d', 'hero', 2, 'new')])
  expect(JSON.stringify(replay)).not.toContain('oldold')
  expect(replay[3]).toEqual(input[3])
  expect(JSON.stringify(replay.at(-1))).toContain('newnew')
})

it('drops redundant payloads from edit confirmations without dropping returned IDs', () => {
  const input = pair(
    'a',
    'batch',
    {},
    JSON.stringify({
      ok: true,
      changed: true,
      data: { revision: 9, ids: ['abc'], layout: 'x'.repeat(1500) },
    }),
  )
  expect(JSON.parse((compactReplay(input)[1] as Result).output as string)).toEqual({
    ok: true,
    changed: true,
    data: { revision: 9, ids: ['abc'] },
  })
})

it('prices cached reads, both write tiers, search, and output without counting reasoning twice', () => {
  const meter = designMeter('gpt-6.1-terra')
  const usage = {
    input_tokens: 10000,
    input_tokens_details: {
      cached_tokens: 5000,
      cache_write_tokens: 3000,
      cache_write_tokens_details: { ttl_12h_tokens: 1000, ttl_30m_tokens: 2000 },
    },
    output_tokens: 1000,
    output_tokens_details: { reasoning_tokens: 800 },
  }
  meter.record(usage, 'priority', ['web_1'])
  meter.record(usage, 'default', ['web_1'])
  expect(meter.total.estimatedUsd).toBeCloseTo(
    0.01 + (1.5 * (4000 + 500 + 5000 + 5000 + 10000)) / 1e6,
    8,
  )
  expect(meter.total).toMatchObject({ requests: 2, searches: 1, reasoning: 1600, output: 2000 })
})
