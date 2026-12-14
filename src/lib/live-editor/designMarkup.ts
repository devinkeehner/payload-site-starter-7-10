import { XMLParser, XMLValidator } from 'fast-xml-parser'

export const MAX_DESIGN_MARKUP = 24_000

const containers = new Set(['div', 'header', 'aside', 'section', 'footer'])
const elements = {
  'wg-heading': { blockType: 'sectionHeading', text: 'text', attributes: { level: 'level' } },
  'wg-text': { blockType: 'sectionText', text: 'body', attributes: {} },
  'wg-image': { blockType: 'sectionImage', attributes: { image: 'image', caption: 'caption', placeholder:'placeholder', ratio:'ratio', backdrop:'backdrop', ink:'ink', mode:'mode', overlay:'overlay', headline:'headline', summary:'summary' } },
  'wg-video': { blockType: 'sectionVideo', attributes: { 'youtube-url': 'youtubeUrl', file: 'file', caption: 'caption' } },
  'wg-link': { blockType: 'sectionLink', text: 'text', attributes: { href: 'url' } },
  'wg-button': { blockType: 'sectionButton', text: 'text', attributes: { href: 'url' } },
  'wg-icon': { blockType: 'sectionIcon', text: 'text', attributes: { symbol: 'symbol', size: 'size', color: 'color' } },
  'wg-form': { blockType: 'sectionForm', attributes: { form: 'form', appearance:'appearance', accent:'accent', density:'density', surface:'surface', radius:'radius', 'label-color':'labelColor', 'button-width':'buttonWidth' } },
} satisfies Record<string, { blockType: string; text?: string; attributes: Record<string, string> }>

type MarkupNode = { ':@'?: Record<string, string>; '#text'?: string } & Record<string, unknown>
type LayoutStyle = Record<string, string>
type MarkupLayout = {
  tag?: string
  field?: string
  anchor?: string
  style?: LayoutStyle
  responsive?: { mobile?: LayoutStyle; tablet?: LayoutStyle }
  children?: MarkupLayout[]
}

const parser = new XMLParser({
  preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '',
  parseTagValue: false, trimValues: false, processEntities: false,
})
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (value: string) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => entities[name]!)

function declarations(input: string): LayoutStyle {
  return Object.fromEntries(input.split(';').map(line => line.trim()).filter(Boolean).map(line => {
    const declaration = /^([a-z][a-z-]*)\s*:\s*(.+)$/s.exec(line)
    if (!declaration) throw new Error('Use standard CSS declarations such as max-width: 26rem.')
    const property = declaration[1]!.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())
    return [property, declaration[2]!.trim()]
  }))
}

/** Translate authoring markup to the existing design and native-field format. */
export function compileDesignMarkup(markup: unknown) {
  if (typeof markup !== 'string' || !markup.trim() || markup.length > MAX_DESIGN_MARKUP) {
    throw new Error(`Provide section markup up to ${MAX_DESIGN_MARKUP} characters.`)
  }
  // No declarations or custom entities. Bound the number of tags before parsing.
  if (/<[!?]/.test(markup) || (markup.match(/</g)?.length ?? 0) > 512 ||
      XMLValidator.validate(markup) !== true) {
    throw new Error('Use well-formed section markup with quoted attributes and closed tags.')
  }
  const roots = (parser.parse(markup) as MarkupNode[]).filter(node => node['#text']?.trim() !== '')
  if (roots.length !== 1) throw new Error('Wrap the design in one layout container.')
  const fields: Array<{ name: string; element: Record<string, unknown> }> = []

  function visit(node: MarkupNode, depth: number): MarkupLayout {
    if (depth > 8) throw new Error('Use at most 8 levels of layout nesting.')
    const tag = Object.keys(node).find(key => key !== ':@')!
    const kids = node[tag]
    if (!Array.isArray(kids)) throw new Error('Put text inside a native field such as <wg-text>.')
    const { id, style, 'style-hover':hover, reveal, 'style-mobile': mobile, 'style-tablet': tablet, ...attributes } = Object.fromEntries(
      Object.entries(node[':@'] ?? {}).map(([key, value]) => [key, decode(value)]),
    )
    const layout: MarkupLayout = {
      ...(hover===undefined?{}:{hover:declarations(hover)}),
      ...(reveal===undefined?{}:{animation:{effect:reveal}}),
      ...(id === undefined ? {} : { anchor: id }),
      ...(style === undefined ? {} : { style: declarations(style) }),
      ...(mobile === undefined && tablet === undefined ? {} : { responsive: {
        ...(mobile === undefined ? {} : { mobile: declarations(mobile) }),
        ...(tablet === undefined ? {} : { tablet: declarations(tablet) }),
      } }),
    }
    if (containers.has(tag)) {
      if (Object.keys(attributes).length) throw new Error(`Unsupported attribute on <${tag}>.`)
      return { ...layout, tag, children: (kids as MarkupNode[]).filter(child => child['#text']?.trim() !== '').map(child => visit(child, depth + 1)) }
    }
    if (!Object.hasOwn(elements, tag)) throw new Error(`Unsupported section tag <${tag}>.`)
    const spec = elements[tag as keyof typeof elements]
    const { ref, ...properties } = attributes
    if (!ref?.trim()) throw new Error(`Give <${tag}> a unique ref for its editable field.`)
    const element: Record<string, unknown> = { blockType: spec.blockType }
    for (const [name, value] of Object.entries(properties)) {
      if (!Object.hasOwn(spec.attributes, name)) throw new Error(`Unsupported attribute ${name} on <${tag}>.`)
      element[(spec.attributes as Record<string, string>)[name]!] = value
    }
    if ((kids as MarkupNode[]).some(child => typeof child['#text'] !== 'string')) {
      throw new Error(`Put only plain text inside <${tag}>.`)
    }
    const content = decode((kids as MarkupNode[]).map(child => child['#text']).join('')).trim()
    if ('text' in spec) element[spec.text] = content
    else if (content) throw new Error(`Use attributes for the content of <${tag}>.`)
    fields.push({ name: ref, element })
    return { ...layout, field: ref }
  }

  return { layout: visit(roots[0]!, 1), fields }
}
