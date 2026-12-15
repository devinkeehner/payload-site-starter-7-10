import type { PuckBlockSchema } from '@/lib/puck/types'
import { buildUnsteadyDefaults, flattenUnsteadyFields, isUnsteadyInternalField } from './catalog'
import { findBlockSchema, getBlock, updateBlock, type BlockRecord, type Id, type PageDocument } from './document'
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

type SectionControl = {
  label: string
  target: { block?: string; field: string; rowFields?: string[] } |
    { layout: { field: string } | { anchor: string }; property: string; viewport?: 'mobile' | 'tablet' }
}

export function parseSectionControls(value: unknown): SectionControl[] {
  if (!Array.isArray(value) || value.length > 64) throw new Error('Use up to 64 section controls.')
  const name = (input: unknown): input is string =>
    typeof input === 'string' && Boolean(input.trim()) && input.trim() === input && input.length <= 80
  const labels = new Set<string>()
  return value.map(control => {
    if (!record(control) || Object.keys(control).length !== 2 || !name(control.label) || !record(control.target)) {
      throw new Error('Give each section control a label and a target.')
    }
    if (labels.has(control.label)) throw new Error('Give each section control a unique label.')
    labels.add(control.label)
    const target = control.target
    if (Object.hasOwn(target, 'layout')) {
      const { layout, property, viewport } = target
      if (Object.keys(target).some(key => !['layout', 'property', 'viewport'].includes(key)) ||
          !record(layout) || Object.keys(layout).length !== 1 || !(name(layout.field) || name(layout.anchor)) ||
          !name(property) || (viewport !== undefined && viewport !== 'mobile' && viewport !== 'tablet')) {
        throw new Error('Layout controls need a named field or anchor and a supported style property.')
      }
      const validate = viewport ? parseResponsiveDesignStyle : parseDesignStyle
      validate({ [property]: property==='position'?'relative':property==='backgroundImage'?'none':'inherit' })
      return { label: control.label, target: {
        layout: name(layout.field) ? { field: layout.field } : { anchor: layout.anchor as string },
        property, ...(viewport ? { viewport } : {}),
      } }
    }
    if (Object.keys(target).some(key => !['block', 'field', 'rowFields'].includes(key)) || !name(target.field) ||
        isUnsteadyInternalField(target.field) || ['design', 'inspector'].includes(target.field) ||
        (target.block !== undefined && !name(target.block))) throw new Error('Choose an editable field on the section or a named block within it.')
    const { rowFields } = target
    if (rowFields !== undefined && (!Array.isArray(rowFields) || rowFields.length < 1 || rowFields.length > 16 ||
        !rowFields.every(field => name(field) && !isUnsteadyInternalField(field)) || new Set(rowFields).size !== rowFields.length)) {
      throw new Error('Choose between 1 and 16 distinct fields to show in each row.')
    }
    return { label: control.label, target: {
      field: target.field, ...(target.block ? { block: target.block } : {}), ...(rowFields ? { rowFields } : {}),
    } }
  })
}

export function resolveSectionControl(section: BlockRecord, control: SectionControl, schemas: readonly PuckBlockSchema[]) {
  const { target, label } = control
  if ('layout' in target) {
    if (section.design == null) throw new Error('Layout controls need a designed section.')
    const node = resolveStyleTarget(parseDesignLayout(section.design), target.layout)
    const styles = target.viewport ? node.responsive?.[target.viewport] : node.style
    return { kind: 'style' as const, label, target, value: styles?.[target.property as keyof typeof styles] as string | undefined }
  }
  const name = target.block
  const matches: BlockRecord[] = []
  function visit(block: BlockRecord) {
    if (block.blockName === name) matches.push(block)
    if (Array.isArray(block.children)) block.children.filter(record).forEach(visit)
  }
  if (name) visit(section)
  const block = name ? matches.length === 1 ? matches[0] : undefined : section
  const schema = block && findBlockSchema(block.blockType, schemas)
  const field = schema && flattenUnsteadyFields(schema.fields).find(field => field.name === target.field && field.type !== 'ui')
  if (!block || !schema || !field) throw new Error(`The target for “${label}” is missing or ambiguous.`)
  if (!target.rowFields) return { kind: 'field' as const, label, block, schema, field, projectedRows: false }
  if (field.type !== 'array') throw new Error(`“${label}” needs a repeating field to choose row fields.`)
  const available = flattenUnsteadyFields(field.fields ?? [])
  const fields = target.rowFields.map(name => {
    const match = available.find(candidate => candidate.name === name && candidate.type !== 'ui')
    if (!match) throw new Error(`“${label}” does not have an editable row field named “${name}”.`)
    return match
  })
  return { kind: 'field' as const, label, block, schema, field: { ...field, fields }, projectedRows: true }
}

export function sectionControls(section: BlockRecord, value: unknown, schemas: readonly PuckBlockSchema[]) {
  const controls = parseSectionControls(value)
  controls.forEach(control => resolveSectionControl(section, control, schemas))
  return controls
}

/** An existing unnamed block can be bound once by ID. Persist its name so section copies keep the control. */
export function bindSectionControls(section: BlockRecord, value: unknown, schemas: readonly PuckBlockSchema[]) {
  const next = structuredClone(section)
  const blocks: BlockRecord[] = []
  function collect(block: BlockRecord) {
    blocks.push(block)
    if (Array.isArray(block.children)) block.children.filter(record).forEach(collect)
  }
  collect(next)
  const controls = Array.isArray(value) && value.length <= 64 ? value.map(control => {
    if (!record(control) || !record(control.target) || !Object.hasOwn(control.target, 'blockId')) return control
    const { blockId, ...target } = control.target
    if (!(typeof blockId === 'string' || typeof blockId === 'number') || Object.keys(target).some(key => key !== 'field' && key !== 'rowFields')) {
      throw new Error('Use a block ID and field to bind an existing block.')
    }
    const index = blocks.findIndex(block => block.id != null && String(block.id) === String(blockId))
    if (index < 0) throw new Error('Choose a block within this section.')
    if (index === 0) return { ...control, target }
    const block = blocks[index]!
    if (typeof block.blockName !== 'string' || !block.blockName.trim()) {
      const names = new Set(blocks.map(item => item.blockName))
      let name = `control-block-${index}`
      while (names.has(name)) name += '-x'
      block.blockName = name
    }
    return { ...control, target: { ...target, block: block.blockName } }
  }) : value
  return { ...(Array.isArray(next.children) ? { children: next.children } : {}), inspector: sectionControls(next, controls, schemas) }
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
      if (name === 'blockName') {
        if (typeof input !== 'string' || !input.trim() || input.trim() !== input || input.length > 80) {
          throw new Error('Use a block name of up to 80 characters.')
        }
        result.blockName = input
        continue
      }
      const field = schema.fields.find(candidate => candidate.name === name)
      if (!field || ['design', 'inspector'].includes(name)) throw new Error(`Unknown field ${name} on ${schema.label}.`)
      if (field.type === 'blocks') {
        if (!Array.isArray(input) || input.length > (field.maxRows ?? 16)) throw new Error(`Too many items in ${schema.label}.`)
        result[name] = input.map(child => parse(child, field.blocks ?? []))
        continue
      }
      if (field.type === 'array') {
        if (!Array.isArray(input) || input.length > (field.maxRows ?? 16)) throw new Error(`Too many items in ${field.label}.`)
        result[name] = input.map(row => {
          if (!record(row)) throw new Error(`Each ${field.label} row must be an object.`)
          const rowFields = field.fields ?? []
          const next = buildUnsteadyDefaults(rowFields)
          for (const [key, value] of Object.entries(row)) {
            const member = rowFields.find(candidate => candidate.name === key)
            if (!member) throw new Error(`Unknown field ${key} in ${field.label}.`)
            if(key==='youtubeUrl' && value && !sectionYouTubeEmbed(value))throw new Error('Use a valid YouTube video URL.')
            if(key==='url' && value && (typeof value!=='string'||!safeSectionURL(value)))throw new Error('Use a safe destination.')
            const valid = (member.type==='upload'&&typeof value==='string'&&/^[a-z\d_-]{1,128}$/i.test(value)) || (member.type === 'number' && typeof value === 'number' && Number.isFinite(value) &&
                (member.min === undefined || value >= member.min)) ||
              (member.type === 'checkbox' && typeof value === 'boolean') ||
              (member.type === 'select' && member.options?.some(option => option.value === value)) ||
              (member.type === 'text' && typeof value === 'string' && value.length <= (member.maxLength ?? 240) &&
                (!member.required || Boolean(value.trim())))
            if (!valid) throw new Error(`Invalid ${member.label} in ${field.label}.`)
            next[key] = value
          }
          if (rowFields.some(member => member.required && (next[member.name] == null || next[member.name] === ''))) {
            throw new Error(`Complete the required fields in ${field.label}.`)
          }
          return next
        })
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
  const { controls, ...recipe } = record(input) ? input : {}
  const section = parse(recipe, schemas.filter(schema => schema.slug === PAGE_SECTION))
  if (!Array.isArray(section.children) || !section.children.length) throw new Error('Include at least one element in the section.')
  if (controls !== undefined) section.inspector = sectionControls(section, controls, schemas)
  return section
}

export function buildDesignedSection(input: unknown, schemas: readonly PuckBlockSchema[]): BlockRecord {
  if (record(input) && Object.hasOwn(input, 'markup')) {
    if (Object.keys(input).some(key => !['title', 'markup', 'controls','facts'].includes(key))) {
      throw new Error('Send either markup or layout and fields.')
    }
    const compiled=compileDesignMarkup(input.markup)
    input = { title: input.title, facts:input.facts, ...compiled, controls:input.controls??compiled.controls }
  }
  if (!record(input) || Object.keys(input).some(key => !['title', 'layout', 'fields', 'controls','facts'].includes(key)) ||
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
    blockType: PAGE_SECTION, title: input.title, ...(input.facts!==undefined?{facts:input.facts}:{}), children: labels.map(label => byLabel.get(label)),
  }, schemas)
  const result = {
    ...section,
    design,
    children: (section.children as BlockRecord[]).map((block, index) => ({ ...block, blockName: labels[index] })),
  }
  return input.controls === undefined ? result : { ...result, inspector: sectionControls(result, input.controls, schemas) }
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
