import { expect, it, vi } from 'vitest'
import { getPageBuilderSchema } from '@/lib/puck/schema'
import { calculate } from '@/components/blocks/composable-section/arithmetic'
import { buildDesignedSection, buildPageSection } from './pageSections'
import { createUnsteadyAgentTools } from './siteTools'
import { designChatToolDefinitions } from './designChatTools'
import type { EditorAgentState } from './agent'

const schemas = getPageBuilderSchema()
const markup =
  '<section style="background-image:linear-gradient(90deg,#000042,#a71e22);border-left:2px solid red" style-mobile="font-size:clamp(16px,5vw,32px)" reveal="fadeUp"><wg-image ref="portrait" placeholder="Portrait" ratio="4/3" style-hover="transform:scale(1.02)"/></section>'
it('builds a replaceable placeholder and accepts responsive style and motion', () => {
  const section = buildDesignedSection({ title: 'Intro', markup }, schemas)
  expect(section.children).toMatchObject([{ placeholder: 'Portrait', ratio: '4/3' }])
  expect(section.design).toMatchObject({
    animation: { effect: 'fadeUp' },
    responsive: { mobile: { fontSize: 'clamp(16px,5vw,32px)' } },
  })
  expect(() =>
    buildDesignedSection(
      { title: 'Intro', markup: markup.replace('scale(1.02)', 'url(x)') },
      schemas,
    ),
  ).toThrow()
})
it('supports 64 fields, 50 chart values, and per-field form styling', () => {
  const items = Array.from({ length: 64 }, (_, i) => ({
    name: 'field' + i,
    element: { blockType: 'sectionHeading', text: String(i) },
  }))
  const design = {
    title: 'Test',
    layout: { children: items.map(({ name }) => ({ field: name })) },
    fields: items,
  }
  expect(buildDesignedSection(design, schemas).children).toHaveLength(64)
  const build = (n: number) =>
    buildPageSection(
      {
        blockType: 'composableSection',
        children: [
          {
            blockType: 'sectionForm',
            form: 'f1',
            appearance: 'soft',
            fieldStyles: [{ keyName: 'name', span: 'half', surface: '#111111' }],
          },
          {
            blockType: 'sectionBarChart',
            bars: Array.from({ length: n }, (_, i) => ({ label: String(i), value: i })),
          },
        ],
      },
      schemas,
    )
  expect(build(50).children).toHaveLength(2)
  expect(() => build(51)).toThrow()
})
it('commits a batch once, keeps content when redesigning and rolls back failed edits', async () => {
  let state: EditorAgentState = {
    document: { collection: 'pages', layout: [] },
    revision: 0,
    schemas,
  }
  const commit = vi.fn(({ document, revision }) => {
    state = { ...state, document, revision }
  })
  const tools = createUnsteadyAgentTools({ getState: () => state, commit, resource: vi.fn() })
  for (const name of ['edit_form', 'find_forms', 'create_form', 'generate_image'])
    expect(tools.some((t) => t.name === 'live_editor_' + name)).toBe(true)
  const batch = tools.find((t) => t.name === 'live_editor_batch')!
  expect(designChatToolDefinitions.map((t) => t.name)).toContain(batch.name)
  const create = { type: 'design_section', section: { title: 'Cover', markup } }
  expect(
    (await batch.execute({ expectedRevision: 0, commands: [create, { type: 'invalid' }] })).isError,
  ).toBe(true)
  expect(commit).not.toHaveBeenCalled()
  await batch.execute({ expectedRevision: 0, commands: [create, { ...create }] })
  expect(commit).toHaveBeenCalledTimes(1)
  const first = state.document.layout![0]!
  const redesign = {
    type: 'redesign_section',
    blockId: first.id,
    layout: { children: [{ field: 'portrait', style: { width: '60%' } }] },
  }
  expect(await batch.execute({ expectedRevision: 1, commands: [redesign] })).toMatchObject({
    structuredContent: { revision: 2 },
  })
  expect(state.document.layout![0]!.children).toEqual(first.children)
  expect(
    (
      await batch.execute({
        expectedRevision: 2,
        commands: [{ ...redesign, layout: { children: [{ field: 'wrong' }] } }],
      })
    ).isError,
  ).toBe(true)
})
it('calculates only finite arithmetic on named inputs', () => {
  const vars = new Map([
    ['income', 4000],
    ['rate', 2.5],
  ])
  expect(calculate('(income - 1000) * rate / 100', vars)).toBe(75)
  for (const formula of ['1/0', 'eval(3)', 'constructor', 'income.x', '-', '2**2'])
    expect(calculate(formula, vars)).toBeNull()
})
