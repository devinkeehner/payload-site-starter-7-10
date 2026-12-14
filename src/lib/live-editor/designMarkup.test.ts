import { describe, expect, it } from 'vitest'
import { getPageBuilderSchema } from '@/lib/puck/schema'
import { buildDesignedSection } from './pageSections'
import { createUnsteadyAgentTools } from './siteTools'
import type { EditorAgentState } from './agent'

const schemas = getPageBuilderSchema()
const hero = {
  title: 'Budget overview',
  markup: `<section id="budget" style="display: grid; grid-template-columns: 1.45fr 1fr; gap: 2rem" style-tablet="grid-template-columns: 1fr 1fr" style-mobile="gap: 1rem">
  <div>
    <wg-image ref="logo" image="budget-logo" style="max-width: 18rem" />
    <wg-heading ref="title" level="h2">Budget overview</wg-heading>
    <wg-text ref="intro">Taxes &amp; fees for FY 2026–27.</wg-text>
  </div>
  <wg-video ref="video" youtube-url="https://youtu.be/OuHKIQiIKvU" style="max-width: 26rem" />
</section>`,
}
const heroJSON = {
  title: hero.title,
  layout: {
    tag: 'section', anchor: 'budget', style: { display: 'grid', gridTemplateColumns: '1.45fr 1fr', gap: '2rem' },
    responsive: { tablet: { gridTemplateColumns: '1fr 1fr' }, mobile: { gap: '1rem' } },
    children: [
      { tag: 'div', children: [{ field: 'logo', style: { maxWidth: '18rem' } }, { field: 'title' }, { field: 'intro' }] },
      { field: 'video', style: { maxWidth: '26rem' } },
    ],
  },
  fields: [
    { name: 'logo', element: { blockType: 'sectionImage', image: 'budget-logo' } },
    { name: 'title', element: { blockType: 'sectionHeading', level: 'h2', text: 'Budget overview' } },
    { name: 'intro', element: { blockType: 'sectionText', body: 'Taxes & fees for FY 2026–27.' } },
    { name: 'video', element: { blockType: 'sectionVideo', youtubeUrl: 'https://youtu.be/OuHKIQiIKvU' } },
  ],
}

describe('section authoring markup', () => {
  it('builds the same editable hero as JSON through the existing tool', async () => {
    let state: EditorAgentState = { document: { collection: 'pages', layout: [] }, schemas, revision: 0 }
    const tool = createUnsteadyAgentTools({
      getState: () => state,
      commit: ({ document, revision }) => { state = { ...state, document, revision } },
    }).find(item => item.name === 'live_editor_design_section')!
    expect(await tool.execute({ expectedRevision: 0, section: hero })).toMatchObject({ structuredContent: { revision: 1 } })
    const block = state.document.layout?.[0]
    const expected = buildDesignedSection(heroJSON, schemas)
    expect(block).toMatchObject({ title: expected.title, design: expected.design, children: expected.children })
    expect(await tool.execute({ expectedRevision: 0, section: hero })).toMatchObject({ isError: true })
    expect(state.document.layout).toHaveLength(1)
  })

  it('builds equivalent markup and JSON for both rows of six Fast Facts cards', () => {
    const facts = [
      ['tax', 'banknote', 'Taxes and fees', 'An annual electric vehicle registration fee.'],
      ['energy', 'house', 'Energy bills', 'Lower electricity costs for homes and businesses.'],
      ['pension', 'shield', 'Pension debt', 'Funds directed toward pension debt.'],
      ['medicaid', 'heart', 'Medicaid rates', 'Higher payment rates for providers.'],
      ['agencies', 'landmark', 'Agency operations', 'A reduction in agency operating expenses.'],
      ['education', 'book-open', 'Education', 'Funding for youth programs and special education.'],
    ]
    // Each row is its own section, as in the existing page and section field limit.
    for (const [rowIndex, row] of [facts.slice(0, 3), facts.slice(3)].entries()) {
      const title = rowIndex === 0 ? 'Fast Facts' : 'Fast Facts continued'
      const markup = `<section style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem">
  ${row.map(([id, icon, heading, copy]) => `<div style="border: 1px solid #000042; border-radius: 0.85rem; padding: 1.4rem">
    <wg-icon ref="${id}-icon" symbol="${icon}" size="32" color="#000042" />
    <wg-heading ref="${id}-title" level="h3">${heading}</wg-heading>
    <wg-text ref="${id}-copy">${copy}</wg-text>
  </div>`).join('\n  ')}
</section>`
      const layout = {
        tag: 'section', style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem' },
        children: row.map(([id]) => ({
          tag: 'div', style: { border: '1px solid #000042', borderRadius: '0.85rem', padding: '1.4rem' },
          children: [{ field: `${id}-icon` }, { field: `${id}-title` }, { field: `${id}-copy` }],
        })),
      }
      const fields = row.flatMap(([id, icon, heading, copy]) => [
        { name: `${id}-icon`, element: { blockType: 'sectionIcon', symbol: icon, size: '32', color: '#000042', text: '' } },
        { name: `${id}-title`, element: { blockType: 'sectionHeading', level: 'h3', text: heading } },
        { name: `${id}-copy`, element: { blockType: 'sectionText', body: copy } },
      ])
      expect(buildDesignedSection({ title, markup }, schemas)).toEqual(buildDesignedSection({ title, layout, fields }, schemas))
    }
  })

  it.each([
    ['<!DOCTYPE section><section><wg-text ref="copy">Test</wg-text></section>', /well-formed/],
    ['<section><script>Test</script></section>', /Unsupported section tag/],
    ['<section><wg-heading ref="copy" onclick="run()">Test</wg-heading></section>', /Unsupported attribute/],
    ['<section><wg-text ref="copy">Test <b>this</b></wg-text></section>', /plain text/],
    ['<section style="background-color: url(example.com)"><wg-text ref="copy">Test</wg-text></section>', /Unsupported design style/],
    ['<section style-mobile="behavior: red"><wg-text ref="copy">Test</wg-text></section>', /Unsupported design style/],
    ['<section><wg-link ref="link" href="javascript:alert(1)">Test</wg-link></section>', /site-relative/],
    ['<section><wg-text ref="copy">First</wg-text><wg-text ref="copy">Second</wg-text></section>', /unique editable field/],
  ])('rejects unsupported markup %s', (markup, error) => {
    expect(() => buildDesignedSection({ title: 'Example', markup }, schemas)).toThrow(error)
  })
})
