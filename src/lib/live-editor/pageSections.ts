import type { PuckBlockSchema } from '@/lib/puck/types'
import { buildUnsteadyDefaults } from './catalog'
import { getBlock, updateBlock, type BlockRecord, type Id, type PageDocument } from './document'
import { createLexicalValueFromText } from './lexical'
import { parseDesignLayout, parseDesignStyle, parseResponsiveDesignStyle, type DesignNode } from '@/components/blocks/composable-section/DesignedSection'
import { sectionYouTubeEmbed } from '@/components/blocks/composable-section/media'
import { compileDesignMarkup } from './designMarkup'

export const PAGE_SECTION = 'composableSection'
export type SectionTemplate = { id: string; name: string; section: BlockRecord }

export function reorderDesignNode(page: PageDocument, sectionId: Id, parentPath: readonly number[], from: number, to: number, schemas: readonly PuckBlockSchema[]) {
  if (page.collection !== 'pages') throw new Error('Open a page layout to reorder a design.')
  const section = getBlock(page, sectionId, { schemas })
  if (section.blockType !== PAGE_SECTION || section.design == null) throw new Error('Choose a designed section.')
  const design = parseDesignLayout(section.design)
  let parent = design
  for (const index of parentPath) {
    if (!Number.isInteger(index) || index < 0 || !parent.children?.[index]) throw new Error('The design container no longer exists.')
    parent = parent.children[index]!
  }
  const siblings = parent.children
  if (!siblings || [from, to].some(index => !Number.isInteger(index) || index < 0 || index >= siblings.length)) {
    throw new Error('Choose two positions within the same design container.')
  }
  if (from === to) return { document: page, selectedId: sectionId }
  const [node] = siblings.splice(from, 1)
  siblings.splice(to, 0, node!)
  return updateBlock(page, sectionId, { design }, { schemas })
}

export function collectSectionSchemas(schemas: readonly PuckBlockSchema[]): PuckBlockSchema[] {
  const section = schemas.find(schema => schema.slug === PAGE_SECTION)
  const seen = new Map<string, PuckBlockSchema>()
  function visit(schema: PuckBlockSchema) {
    if (seen.has(schema.slug)) return
    seen.set(schema.slug, schema)
    schema.fields.find(field => field.name === 'children')?.blocks?.forEach(visit)
  }
  if (section) visit(section)
  return [...seen.values()]
}

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)))

function findStyleTarget(node: DesignNode, key: 'field' | 'anchor', name: string): DesignNode | undefined {
  if (node[key] === name) return node
  for (const child of node.children ?? []) {
    const match = findStyleTarget(child, key, name)
    if (match) return match
  }
}

function resolveStyleTarget(design: DesignNode, target: unknown): DesignNode {
  if (!record(target) || Object.keys(target).length !== 1) throw new Error('Choose one target by field, anchor, or path.')
  if (Array.isArray(target.path) && target.path.length <= 7 &&
      target.path.every(index => Number.isInteger(index) && index >= 0)) {
    let node: DesignNode | undefined = design
    for (const index of target.path) node = node?.children?.[index]
    if (node) return node
  } else {
    const key = Object.hasOwn(target, 'field') ? 'field' : 'anchor'
    const name = target[key]
    if (typeof name !== 'string' || !name.trim() || name.length > 80) {
      throw new Error('Choose a field name, an anchor name, or a path of child indexes.')
    }
    const node = findStyleTarget(design, key, name)
    if (node) return node
  }
  throw new Error('The design target no longer exists. Read the section and choose a current target.')
}

export function editDesignStyles(page: PageDocument, sectionId: Id, edits: unknown, schemas: readonly PuckBlockSchema[]) {
  if (page.collection !== 'pages') throw new Error('Open a page layout to edit design styles.')
  const section = getBlock(page, sectionId, { schemas })
  if (section.blockType !== PAGE_SECTION || section.design == null) throw new Error('Choose a designed section.')
  if (!Array.isArray(edits) || edits.length < 1 || edits.length > 16) throw new Error('Provide between 1 and 16 style edits.')
  const design = parseDesignLayout(section.design)
  let changed = false
  for (const edit of edits) {
    if (!record(edit) || Object.keys(edit).some(key => !['target', 'style', 'viewport'].includes(key)) ||
        !Object.hasOwn(edit, 'target') || !Object.hasOwn(edit, 'style')) {
      throw new Error('Each style edit needs a target and a style object.')
    }
    const viewport = edit.viewport
    if (viewport !== undefined && viewport !== 'mobile' && viewport !== 'tablet') throw new Error('Choose mobile or tablet, or omit viewport to edit base styles.')
    const node = resolveStyleTarget(design, edit.target)
    const style = viewport ? parseResponsiveDesignStyle(edit.style) : parseDesignStyle(edit.style)
    const previous = viewport ? node.responsive?.[viewport] : node.style
    const entries = Object.entries(style)
    if (!entries.length) throw new Error('Provide at least one style property.')
    if (entries.some(([key, value]) => previous?.[key as keyof typeof style] !== value)) {
      const next = { ...previous, ...style }
      if (viewport) node.responsive = { ...node.responsive, [viewport]: next }
      else node.style = next
      changed = true
    }
  }
  return changed ? updateBlock(page, sectionId, { design }, { schemas }) : { document: page, selectedId: sectionId }
}

/** Convert agent-authored data to the same native Payload blocks the canvas edits. */
export function buildPageSection(input: unknown, schemas: readonly PuckBlockSchema[]): BlockRecord {
  let count = 0
  let characters = 0
  function parse(value: unknown, candidates: readonly PuckBlockSchema[]): BlockRecord {
    if (!record(value) || typeof value.blockType !== 'string') throw new Error('Each element needs a blockType.')
    const schema = candidates.find(candidate => candidate.slug === value.blockType)
    if (!schema) throw new Error(`${value.blockType} is unavailable in this part of the section.`)
    if (++count > 100) throw new Error('A section can contain at most 100 elements and containers.')
    const result: BlockRecord = { ...buildUnsteadyDefaults(schema.fields), blockType: schema.slug }
    for (const [name, input] of Object.entries(value)) {
      if (name === 'blockType') continue
      const field = schema.fields.find(candidate => candidate.name === name)
      if (!field || name === 'design') throw new Error(`Unknown field ${name} on ${schema.label}.`)
      if (field.type === 'blocks') {
        if (!Array.isArray(input) || input.length > (field.maxRows ?? 16)) throw new Error(`Too many items in ${schema.label}.`)
        result[name] = input.map(child => parse(child, field.blocks ?? []))
        continue
      }
      if (field.type === 'upload' || field.type === 'relationship') {
        const isID = (id: unknown) => typeof id === 'string' && /^[a-z\d_-]{1,128}$/i.test(id)
        if (input !== null && (field.hasMany ? !Array.isArray(input) || input.length > 12 || !input.every(isID) : !isID(input))) {
          throw new Error(`${field.label} must use existing records from this site.`)
        }
      } else {
        if (typeof input !== 'string' || input.length > (field.maxLength ?? 4000) || (characters += input.length) > 25000) throw new Error(`${field.label} exceeds the section text limit.`)
        if (field.type === 'select' && !field.options?.some(option => option.value === input)) throw new Error(`Choose a supported value for ${field.label}.`)
        if (name === 'youtubeUrl' && input && !sectionYouTubeEmbed(input)) throw new Error('Use a valid YouTube video URL.')
        if (name === 'url' && input && !safeSectionURL(input)) throw new Error('Use an https, http, mailto, tel, or site-relative link.')
      }
      result[name] = field.type === 'richText' ? createLexicalValueFromText(input as string) : input
    }
    return result
  }
  const section = parse(input, schemas.filter(schema => schema.slug === PAGE_SECTION))
  if (!Array.isArray(section.children) || !section.children.length) throw new Error('Include at least one element in the section.')
  return section
}

export function buildDesignedSection(input: unknown, schemas: readonly PuckBlockSchema[]): BlockRecord {
  if (record(input) && Object.hasOwn(input, 'markup')) {
    if (Object.keys(input).some(key => key !== 'title' && key !== 'markup')) {
      throw new Error('Send either markup or layout and fields.')
    }
    input = { title: input.title, ...compileDesignMarkup(input.markup) }
  }
  if (!record(input) || Object.keys(input).some(key => !['title', 'layout', 'fields'].includes(key)) ||
      typeof input.title !== 'string' || !input.title.trim() || !Array.isArray(input.fields)) {
    throw new Error('Provide a section title, a layout tree and a list of editable fields.')
  }
  const design = parseDesignLayout(input.layout)
  const labels: string[] = []
  function collect(node: DesignNode) {
    if (node.field) labels.push(node.field)
    node.children?.forEach(collect)
  }
  collect(design)
  const leaves = collectSectionSchemas(schemas).filter(schema => !schema.fields.some(field => field.type === 'blocks'))
  const byLabel = new Map<string, Record<string, unknown>>()
  for (const field of input.fields) {
    if (!record(field) || Object.keys(field).some(key => !['name', 'element'].includes(key)) ||
        typeof field.name !== 'string' || !labels.includes(field.name) || byLabel.has(field.name) ||
        !record(field.element) || Object.hasOwn(field.element, 'blockName') ||
        !leaves.some(leaf => leaf.slug === (field.element as Record<string, unknown>).blockType)) {
      throw new Error('Bind each field to one unique label and a native content element such as Heading, Image or Video.')
    }
    byLabel.set(field.name, field.element)
  }
  if (labels.some(label => !byLabel.has(label))) throw new Error('Define an editable field for every label in the design.')
  const section = buildPageSection({
    blockType: PAGE_SECTION, title: input.title, children: labels.map(label => byLabel.get(label)),
  }, schemas)
  return {
    ...section,
    design,
    children: (section.children as BlockRecord[]).map((block, index) => ({ ...block, blockName: labels[index] })),
  }
}

export function safeSectionURL(input: unknown): string | undefined {
  if (typeof input !== 'string' || /[\x00-\x20\\]/.test(input)) return
  if (/^(?:https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(input)) return input
}

export const PAGE_SECTION_STARTERS = [
  {
    name: 'Budget highlights',
    recipe: {
      blockType: PAGE_SECTION, title: 'Budget highlights', tone: 'muted',
      children: [
        { blockType: 'sectionHeading', text: 'Budget highlights' },
        { blockType: 'sectionText', body: 'Summarize the proposal and what it means for residents.' },
        { blockType: 'sectionGrid', variant: 'three', children: [
          { blockType: 'sectionStatistic', value: '—', text: 'First figure' },
          { blockType: 'sectionStatistic', value: '—', text: 'Second figure' },
          { blockType: 'sectionStatistic', value: '—', text: 'Third figure' },
        ] },
        { blockType: 'sectionDocument', text: 'Read the full report' },
      ],
    },
  },
] as const
