import { expect, it, vi } from 'vitest'
import { getPageBuilderSchema } from '@/lib/puck/schema'
import { createUnsteadyAgentTools } from './siteTools'
import { designChatToolDefinitions } from './designChatTools'
import type { EditorAgentState } from './agent'
import { buildDesignedSection } from './pageSections'
import { readMarkup } from './markupTools'

const schemas = getPageBuilderSchema()
const markup = `<Section background="navy" padding="xl"><Container width="1200">
<Heading editable="Headline" size="display">Choose Your Tax Relief</Heading>
<ChoiceGrid columns="4" tablet="2" mobile="1" accent="red" editable="Tax Options">
<Choice icon="home" value="250">Property Tax Relief</Choice>
<Choice icon="car" value="150">Vehicle Tax Relief</Choice>
</ChoiceGrid></Container></Section>`
function draft() {
  let state: EditorAgentState = {
    schemas,
    revision: 0,
    document: { collection: 'pages', layout: [] },
  }
  const commit = vi.fn((next) => {
    state = { ...state, ...next }
  })
  const tools = createUnsteadyAgentTools({ getState: () => state, commit })
  async function invoke(name: string, args: object) {
    const tool = tools.find((t) => t.name === 'live_editor_' + name)!
    expect(designChatToolDefinitions.some((t) => t.name === tool.name)).toBe(true)
    return tool.execute(args)
  }
  return { commit, get: () => state, invoke }
}
it('compiles editable grid components to native fields, icons, responsive presets and controls', () => {
  const result = buildDesignedSection({ title: 'Tax', markup }, schemas)
  expect(result.children).toMatchObject([
    { blockName: 'Headline', text: 'Choose Your Tax Relief' },
    {
      blockName: 'Tax Options',
      blockType: 'sectionChoices',
      columns: '4',
      tablet: '2',
      mobile: '1',
      cardAccent: 'red',
      items: [
        { icon: 'home', value: '250' },
        { icon: 'car', value: '150' },
      ],
    },
  ])
  expect(result.inspector).toMatchObject([
    { label: 'Headline', target: { field: 'text' } },
    { label: 'Tax Options', target: { field: 'items' } },
  ])
  expect(result.design).toMatchObject({
    style: { backgroundColor: '#000042' },
    children: [{ style: { maxWidth: '1200px' } }],
  })
})
it('inserts a Page atomically then round trips one section preserving native bindings', async () => {
  const { commit, get, invoke } = draft()
  const page =
    '<Page>' +
    markup.replace('<Section ', '<Section title="Tax" ') +
    `<Section title="Support">
 <Heading ref="A &amp; B" style-mobile="font-size:18px" style-hover="color:red" animation='{"effect":"fade","duration":400}'>A &amp; B</Heading>
 <Text editable="Body">Keep me</Text><Form editable="Registration" form="form_id" when='{"channel":"tax","test":"any"}'/>
 <Image editable="Photo" image="media_id"/></Section></Page>`
  const created = await invoke('write_markup', { markup: page, expectedRevision: 0 })
  expect(created.isError, JSON.stringify(created.structuredContent)).toBeFalsy()
  expect(commit).toHaveBeenCalledTimes(1)
  const before = structuredClone(get().document)
  const read = await invoke('read_markup', {})
  const sections = (read.structuredContent as { sections: { markup: string; blockId: string }[] })
    .sections
  expect(sections).toHaveLength(2)
  for (const section of sections) {
    const result = await invoke('write_markup', {
      blockId: section.blockId,
      markup: section.markup,
      expectedRevision: 1,
    })
    expect(result.isError, JSON.stringify(result.structuredContent)).toBeFalsy()
  }
  expect(get().document).toEqual(before)
  expect(commit).toHaveBeenCalledTimes(1)
  const second = sections[1]!
  const edited = second.markup
    .replace('>A &amp; B<', '>New heading<')
    .replace('<Section', '<Section padding="sm"')
  const result = await invoke('write_markup', {
    blockId: second.blockId,
    markup: edited,
    expectedRevision: 1,
  })
  expect(result.isError, JSON.stringify(result.structuredContent)).toBeFalsy()
  const expected = before.layout![1]!
  Object.assign((expected.children as object[])[0]!, { text: 'New heading' })
  Object.assign(expected.design as object, { style: { padding: '1rem' } })
  expect(get().document).toEqual(before)
  expect(commit).toHaveBeenCalledTimes(2)
  expect(
    (
      await invoke('write_markup', {
        blockId: second.blockId,
        markup: second.markup,
        expectedRevision: 1,
      })
    ).isError,
  ).toBe(true)
  expect(
    (
      await invoke('write_markup', {
        blockId: second.blockId,
        markup: edited.replace('ref="Body"', 'ref="Oops"'),
        expectedRevision: 2,
      })
    ).isError,
  ).toBe(true)
  expect(commit).toHaveBeenCalledTimes(2)
  expect(readMarkup(get(), second.blockId).sections).toHaveLength(1)
})
it('supports structured chart, video and calculator data and rejects invalid or unsafe batches', async () => {
  const { commit, invoke } = draft()
  const page = `<Page><Section title="Facts"><Comparison editable="Budget" unit="$"><Point category="A" value="3">2025</Point></Comparison>
 <Calculator formula="x * 2" editable="Values"><Input variable="x" value="1">Amount</Input></Calculator>
 <Playlist editable="Videos"><Clip youtubeUrl="https://youtu.be/123456789ab">Hearing</Clip></Playlist></Section></Page>`
  for (const bad of [
    '<script/>',
    '<ChoiceGrid ref="a"><Choice icon="fake">Hi</Choice></ChoiceGrid>',
    '<Button ref="b" href="javascript:alert(1)">Bad</Button>',
    '<Field ref="x"/>',
  ]) {
    expect(
      (
        await invoke('write_markup', {
          expectedRevision: 0,
          markup: page.replace('</Page>', '<Section title="Bad">' + bad + '</Section></Page>'),
        })
      ).isError,
    ).toBe(true)
  }
  expect(commit).not.toHaveBeenCalled()
  const result = await invoke('write_markup', { markup: page, expectedRevision: 0 })
  expect(result.isError, JSON.stringify(result.structuredContent)).toBeFalsy()
})

it('changes grid appearance via compact markup without rewriting rows, IDs or inspector bindings', async () => {
  const { get, invoke } = draft()
  const page = '<Page>' + markup.replace('<Section ', '<Section title="Options" ') + '</Page>'
  await invoke('write_markup', { markup: page, expectedRevision: 0 })
  const before = structuredClone(get().document)
  const first = readMarkup(get()).sections[0]!
  if (!('markup' in first) || typeof first.markup !== 'string') throw new Error('Missing section markup')
  expect(first.markup).toContain('<ChoiceGrid')
  const result = await invoke('write_markup', {
    blockId: first.blockId,
    expectedRevision: 1,
    markup: first.markup
      .replace('accent="red"', 'accent="navy"')
      .replace('columns="4"', 'columns="3"'),
  })
  expect(result.isError).toBeFalsy()
  Object.assign((before.layout![0]!.children as object[])[1]!, { columns: '3', cardAccent: 'navy' })
  expect(get().document).toEqual(before)
})

it('builds the cached manual examples as separate editable revisions, hero first', async () => {
  const { incrementalExamples } = await import('./designKnowledge')
  const { invoke, get, commit } = draft()
  let revision = 0
  for (const markup of incrementalExamples) {
    const result = await invoke('write_markup', { markup, expectedRevision: revision })
    expect(result.isError, JSON.stringify(result.structuredContent)).not.toBe(true)
    revision = (result.structuredContent as { revision: number }).revision
    expect(get().document.layout).toHaveLength(revision)
  }
  expect(commit).toHaveBeenCalledTimes(2)
  expect(get().document.layout?.map(section => section.title)).toEqual(['Welcome', 'Route'])
  expect(get().document.layout?.[0]?.inspector).toMatchObject([
    { label: 'Headline' }, { label: 'Introduction' }, { label: 'Hero photo' },
  ])
})
