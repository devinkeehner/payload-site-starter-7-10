import type { PayloadRequest } from 'payload'
import { describe, expect, it, vi } from 'vitest'
import { PAGE_LAYOUT_BLOCKS } from '@/lib/blocks/pageLayoutBlocks'
import { getPageBuilderSchema } from '@/lib/puck/schema'
import { applyEditorCommand } from './agent'
import { buildDesignedSection, buildPageSection, PAGE_SECTION, parseSectionControls, resolveSectionControl } from './pageSections'
import { loadEditorPage, saveEditorPage, savePageSection } from './pageService'
import { createUnsteadyAgentTools } from './siteTools'

const updatedAt = '2026-11-26T20:00:00Z'
const legacy = { id: 'old-form', blockType: 'formBlock', form: 'existing-form' }
const recipe = {
  blockType: PAGE_SECTION, title: 'Report', children: [
    { blockType: 'sectionHeading', text: 'Budget at a glance' },
    { blockType: 'sectionDocument', text: 'Open the report', file: 'report' },
  ],
}
const schemas = getPageBuilderSchema()
function request(pageTenant = 'site-a', fileTenant = 'site-a') {
  const original = { id: 'page', tenant: pageTenant, title: 'Page', layout: [legacy], updatedAt }
  const findByID = vi.fn(async ({ collection }: { collection: string }) =>
    collection === 'pages' ? original : { id: 'report', tenant: fileTenant })
  const update = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...original, ...data }))
  const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'template', ...data }))
  const req = {
    user: { roles: ['alphaTester'], tenants: [{ tenant: 'site-a' }] },
    payload: { findByID, update, create, config: { collections: [{ slug: 'pages', fields: [{ name: 'layout', type: 'blocks', blocks: PAGE_LAYOUT_BLOCKS }] }] } },
  } as unknown as PayloadRequest
  return { req, update, create }
}

describe('composable pages', () => {
  it('exposes chart data in a nested tab and keeps the binding local to a copied section', async () => {
    const page = { collection: 'pages', layout: [legacy] }
    const inserted = applyEditorCommand(page, { type: 'insert_section', section: {
      blockType: PAGE_SECTION, children: [{ blockType: 'sectionTabs', children: [{
        blockType: 'sectionTabPanel', title: 'Spending', children: [{
          blockType: 'sectionBarChart', title: 'Road budget', bars: [{ label: 'Repairs', value: 10, color: 'blue' }],
        }],
      }] }],
    } }, { schemas, revision: 0, expectedRevision: 0 })
    const section = inserted.document.layout![1]!
    const descend = (block: typeof section) => (block.children as typeof section[])[0]!
    const chart = descend(descend(descend(section)))
    let state = { document: inserted.document, schemas, revision: 1 }
    const edit = createUnsteadyAgentTools({ getState: () => state,
      commit: ({ document, revision }) => { state = { document, schemas, revision } },
    }).find(tool => tool.name === 'live_editor_edit_draft')!
    const command = { type: 'set_section_controls', blockId: section.id, controls: [
      { label: 'Bar values', target: { blockId: chart.id, field: 'bars', rowFields: ['value'] } },
    ] }
    expect((await edit.execute({ expectedRevision: 1, command: { ...command, controls: [
      { label: 'Unavailable', target: { blockId: legacy.id, field: 'form' } },
    ] } })).isError).toBe(true)
    for (const target of [
      { field: 'bars', rowFields: ['highlight'] },
      { field: 'bars', rowFields: ['value', 'value'] },
      { field: 'title', rowFields: ['value'] },
    ]) {
      expect((await edit.execute({ expectedRevision: 1, command: { ...command, controls: [
        { label: 'Invalid projection', target: { blockId: chart.id, ...target } },
      ] } })).isError).toBe(true)
    }
    expect((await edit.execute({ expectedRevision: 1, command })).structuredContent).toMatchObject({ revision: 2 })
    expect((await edit.execute({ expectedRevision: 2, command: {
      type: 'set_field', blockId: chart.id, path: ['bars', 0, 'value'], value: -3,
    } })).isError).toBe(true)
    expect((await edit.execute({ expectedRevision: 2, command: {
      type: 'set_field', blockId: chart.id, path: ['bars', 0, 'color'], value: '#087f8c',
    } })).isError).toBe(true)
    for (const [revision, field, value] of [[2, 'value', 25], [3, 'color', 'navy']] as const) {
      expect((await edit.execute({ expectedRevision: revision, command: {
        type: 'set_field', blockId: chart.id, path: ['bars', 0, field], value,
      } })).structuredContent).toMatchObject({ revision: revision + 1 })
    }
    const duplicate = applyEditorCommand(state.document, { type: 'duplicate_block', blockId: section.id },
      { schemas, revision: 4, expectedRevision: 4 })
    const copy = duplicate.document.layout!.find(block => block.id === duplicate.selectedId)!
    const [control] = parseSectionControls(copy.inspector)
    const resolved = resolveSectionControl(copy, control!, schemas)
    expect(resolved).toMatchObject({ kind: 'field', projectedRows: true, field: { name: 'bars', fields: [{ name: 'value' }] }, block: {
      bars: [{ label: 'Repairs', value: 25, color: 'navy' }],
    } })
    if (resolved.kind !== 'field') throw new Error('Expected a field control.')
    expect(resolved.field.fields?.map(field => field.name)).toEqual(['value'])
    expect(resolved.kind === 'field' && resolved.block.id).not.toBe(chart.id)
    const exposed = await edit.execute({ expectedRevision: 4, command: { ...command, controls: [
      { label: 'Colors and values', target: { blockId: chart.id, field: 'bars', rowFields: ['color', 'value'] } },
    ] } })
    expect(exposed.structuredContent).toMatchObject({ revision: 5 })
    const updated = state.document.layout![1]!
    const [updatedControl] = parseSectionControls(updated.inspector)
    expect(resolveSectionControl(updated, updatedControl!, schemas)).toMatchObject({
      field: { fields: [{ name: 'color' }, { name: 'value' }] },
      block: { bars: [{ label: 'Repairs', value: 25, color: 'navy' }] },
    })
  })

  it('exposes a responsive style control on a named layout node during design creation', () => {
    const section = buildDesignedSection({
      title: 'Preview',
      markup: '<section id="main" style-tablet="gap: 2rem"><wg-heading ref="headline">Budget</wg-heading></section>',
      controls: [{ label: 'Tablet spacing', target: { layout: { anchor: 'main' }, property: 'gap', viewport: 'tablet' } }],
    }, schemas)
    const [control] = parseSectionControls(section.inspector)
    expect(resolveSectionControl(section, control!, schemas)).toMatchObject({ kind: 'style', value: '2rem' })
  })

  it('inserts the tree in one revision and rejects stale or invalid compositions', () => {
    const page = { collection: 'pages', layout: [legacy] }
    const options = { schemas, revision: 0, expectedRevision: 0 }
    const command = { type: 'insert_section', section: recipe }
    const result = applyEditorCommand(page, command, options)
    expect(result.revision).toBe(1)
    expect(result.document.layout?.[0]).toEqual(legacy)
    expect(result.document.layout?.[1]).toMatchObject({ id: result.selectedId, blockType: PAGE_SECTION })
    expect(() => applyEditorCommand(page, command, { ...options, expectedRevision: 1 })).toThrow(/draft changed/)
    expect(() => buildPageSection({ ...recipe, children: [legacy] }, schemas)).toThrow(/unavailable/)
    expect(() => buildPageSection({ ...recipe, children: [{ blockType: 'sectionLink', url: 'javascript:action' }] }, schemas)).toThrow(/site-relative/)
  })

  it('saves only page draft fields and normalizes populated template references', async () => {
    const { req, update, create } = request()
    const section = { blockType: PAGE_SECTION, children: [{ blockType: 'sectionDocument', file: { id: 'report', url: '/report.pdf' } }] }
    const stored = { ...section, children: [{ blockType: 'sectionDocument', file: 'report' }] }
    await saveEditorPage(req, 'page', { expectedUpdatedAt: updatedAt, page: { layout: [legacy, section], _status: 'published' } })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      draft: true, overrideAccess: false, overrideLock: false, data: { layout: [legacy, stored] },
    }))
    await savePageSection(req, 'site-a', { name: ' Report ', section })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      collection: 'page-section-templates', data: { tenant: 'site-a', name: 'Report', layout: [stored] },
    }))
  })

  it('inserts a designed layout and editable media in one revision and preserves them on draft save', async () => {
    const { req, update } = request()
    const page = { collection: 'pages', layout: [legacy] }
    const options = { schemas, revision: 0, expectedRevision: 0 }
    const section = {
      title: 'Budget feature',
      layout: { tag: 'header', style: { display: 'grid', gridTemplateColumns: '2fr 1fr' }, children: [
        { field: 'Headline', style: { fontSize: '4rem' } }, { field: 'Photo' }, { field: 'Video' },
      ] },
      fields: [
        { name: 'Photo', element: { blockType: 'sectionImage', image: 'report' } },
        { name: 'Headline', element: { blockType: 'sectionHeading', text: 'Budget highlights' } },
        { name: 'Video', element: { blockType: 'sectionVideo', youtubeUrl: 'https://youtu.be/2Ex83c49EJ8' } },
      ],
    }
    const result = applyEditorCommand(page, { type: 'design_section', section }, options)
    expect(result.revision).toBe(1)
    const designed = result.document.layout?.[1]
    expect(designed).toMatchObject({ design: section.layout, children: [
      { blockName: 'Headline', text: 'Budget highlights' },
      { blockName: 'Photo', image: 'report' },
      { blockName: 'Video', youtubeUrl: 'https://youtu.be/2Ex83c49EJ8' },
    ] })
    const reorder = { type: 'reorder_design', blockId: result.selectedId, parentPath: [], from: 0, to: 2 }
    const reordered = applyEditorCommand(result.document, reorder, { schemas, revision: 1, expectedRevision: 1 })
    expect(reordered.revision).toBe(2)
    expect(reordered.document.layout?.[1]?.design).toEqual({ ...section.layout, children: [
      section.layout.children[1], section.layout.children[2], section.layout.children[0],
    ] })
    expect(reordered.document.layout?.[1]?.children).toEqual(designed?.children)
    expect(() => applyEditorCommand(result.document, { ...reorder, parentPath: [0] }, { schemas, revision: 1, expectedRevision: 1 })).toThrow(/same design container/)
    expect(() => applyEditorCommand(reordered.document, reorder, { schemas, revision: 2, expectedRevision: 1 })).toThrow(/draft changed/)
    const heading = (designed?.children as Array<{ id: string }>)[0]!
    expect(() => applyEditorCommand(result.document, { type: 'move_block', blockId: heading.id, destination: { ownerId: 'root', path: 'layout' } },
      { schemas, revision: 1, expectedRevision: 1 })).toThrow(/inside its design container/)
    const revised = applyEditorCommand(reordered.document, {
      type: 'set_field', blockId: heading.id, path: ['text'], value: 'Budget overview',
    }, { schemas, revision: 2, expectedRevision: 2 })
    await saveEditorPage(req, 'page', { expectedUpdatedAt: updatedAt, page: revised.document })
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ draft: true, data: expect.objectContaining({
      layout: [legacy, expect.objectContaining({ design: reordered.document.layout?.[1]?.design, children: expect.arrayContaining([
        expect.objectContaining({ blockName: 'Headline', text: 'Budget overview' }),
        expect.objectContaining({ blockName: 'Photo', image: 'report' }),
      ]) })],
    }) }))
    expect(() => buildDesignedSection({ ...section, fields: [] }, schemas)).toThrow(/every label/)
    expect(() => buildDesignedSection({ ...section, layout: {
      ...section.layout, style: { color: 'red;position:fixed' },
    } }, schemas)).toThrow(/Unsupported design style/)
    expect(() => buildPageSection({ blockType: PAGE_SECTION, children: [
      { blockType: 'sectionVideo', youtubeUrl: 'https://youtube.com.example.org/watch?v=2Ex83c49EJ8' },
    ] }, schemas)).toThrow(/valid YouTube/)
  })

  it('rejects another site’s page, file, and draft revision', async () => {
    await expect(loadEditorPage(request('site-b').req, 'page')).rejects.toMatchObject({ status: 403 })
    const { req, create, update } = request('site-a', 'site-b')
    const section = buildPageSection(recipe, schemas)
    await expect(savePageSection(req, 'site-a', { name: 'Report', section })).rejects.toMatchObject({ status: 403 })
    await expect(saveEditorPage(req, 'page', { expectedUpdatedAt: '2026-11-26T19:00:00Z', page: { layout: [section] } })).rejects.toMatchObject({ status: 409 })
    expect(create).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('applies targeted style edits through the draft tool as one validated revision', async () => {
    const section = {
      id: 'hero', blockType: PAGE_SECTION,
      design: { tag: 'section', children: [
        { tag: 'div', anchor: 'hero-columns', style: { display: 'grid', gap: '2rem' }, children: [
          { field: 'Video', style: { width: '100%' } },
        ] },
      ] },
      children: [{ id: 'video', blockType: 'sectionVideo', blockName: 'Video', youtubeUrl: 'https://youtu.be/2Ex83c49EJ8' }],
    }
    let state = { document: { collection: 'pages', layout: [section, legacy] }, schemas, revision: 3 }
    const commit = vi.fn(({ document, revision }) => { state = { ...state, document, revision } })
    const tool = createUnsteadyAgentTools({ getState: () => state, commit })
      .find(({ name }) => name === 'live_editor_edit_draft')!
    const command = {
      type: 'edit_design_styles', blockId: section.id, edits: [
        { target: { anchor: 'hero-columns' }, style: { gridTemplateColumns: '1.45fr 1fr' } },
        { target: { field: 'Video' }, style: { maxWidth: '26rem' } },
      ],
    }
    const input = { expectedRevision: 3, command }
    for (const invalid of [
      { target: { field: 'Missing' }, style: { maxWidth: '26rem' } },
      { target: { field: 'Video' }, style: { maxWidth: 'url(example.com)' } },
    ]) {
      const response = await tool.execute({ ...input, command: { ...command, edits: [command.edits[0], invalid] } })
      expect(response.isError).toBe(true)
    }
    expect(commit).not.toHaveBeenCalled()
    expect(state.document.layout[0]).toBe(section)
    expect((await tool.execute(input)).structuredContent).toMatchObject({ revision: 4, selectedId: section.id })
    expect(commit).toHaveBeenCalledTimes(1)
    expect(state.document.layout).toEqual([{
      ...section, design: { tag: 'section', children: [
        { tag: 'div', anchor: 'hero-columns', style: { display: 'grid', gap: '2rem', gridTemplateColumns: '1.45fr 1fr' }, children: [
          { field: 'Video', style: { width: '100%', maxWidth: '26rem' } },
        ] },
      ] },
    }, legacy])
    expect((await tool.execute(input)).isError).toBe(true)
    expect((await tool.execute({ ...input, expectedRevision: 4, command: {
      ...command, edits: [{ target: { path: [0] }, style: { gridTemplateColumns: '1.45fr 1fr' } }],
    } })).structuredContent).toMatchObject({ revision: 4 })
    const tablet = { target: { anchor: 'hero-columns' }, viewport: 'tablet', style: { gridTemplateColumns: '1fr 1fr', gap: '1rem' } }
    expect((await tool.execute({ expectedRevision: 4, command: { ...command, edits: [tablet] } })).structuredContent)
      .toMatchObject({ revision: 5 })
    expect(state.document.layout[0]).toMatchObject({ design: { children: [{
      style: { gridTemplateColumns: '1.45fr 1fr', gap: '2rem' },
      responsive: { tablet: tablet.style },
    }] } })
    expect((await tool.execute({ expectedRevision: 5, command: {
      ...command, edits: [{ ...tablet, style: { position: 'fixed' } }],
    } })).isError).toBe(true)
  })
})
