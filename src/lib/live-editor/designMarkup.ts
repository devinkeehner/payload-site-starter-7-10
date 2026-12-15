import { XMLParser, XMLValidator } from 'fast-xml-parser'

export const MAX_DESIGN_MARKUP = 24_000

const containers = new Set(['div', 'header', 'aside', 'section', 'footer'])
const aliases = new Map(
  Object.entries({
    Section: 'section',
    Container: 'div',
    Heading: 'wg-heading',
    Text: 'wg-text',
    Image: 'wg-image',
    Video: 'wg-video',
    Link: 'wg-link',
    Button: 'wg-button',
    Icon: 'wg-icon',
    Form: 'wg-form',
  }),
)
const elements = {
  Selection: {
    blockType: 'sectionSelection',
    attributes: { channel: 'channel', title: 'title', mode: 'mode' },
  },
  ChoiceGrid: {
    blockType: 'sectionChoices',
    attributes: {
      channel: 'channel',
      title: 'title',
      action: 'action',
      limit: 'limit',
      format: 'format',
      mode: 'mode',
      href: 'url',
      columns: 'columns',
      tablet: 'tablet',
      mobile: 'mobile',
      accent: 'cardAccent',
      density: 'cardDensity',
      shape: 'cardShape',
    },
  },
  Comparison: { blockType: 'sectionComparison', attributes: { title: 'title', unit: 'unit' } },
  Calculator: {
    blockType: 'sectionCalculator',
    attributes: { title: 'title', format: 'format', formula: 'formula' },
  },
  Playlist: { blockType: 'sectionPlaylist', attributes: { title: 'title' } },

  'wg-heading': { blockType: 'sectionHeading', text: 'text', attributes: { level: 'level' } },
  'wg-text': { blockType: 'sectionText', text: 'body', attributes: {} },
  'wg-image': {
    blockType: 'sectionImage',
    attributes: {
      image: 'image',
      caption: 'caption',
      placeholder: 'placeholder',
      ratio: 'ratio',
      backdrop: 'backdrop',
      ink: 'ink',
      mode: 'mode',
      overlay: 'overlay',
      headline: 'headline',
      summary: 'summary',
    },
  },
  'wg-video': {
    blockType: 'sectionVideo',
    attributes: { 'youtube-url': 'youtubeUrl', file: 'file', caption: 'caption' },
  },
  'wg-link': { blockType: 'sectionLink', text: 'text', attributes: { href: 'url' } },
  'wg-button': { blockType: 'sectionButton', text: 'text', attributes: { href: 'url' } },
  'wg-icon': {
    blockType: 'sectionIcon',
    text: 'text',
    attributes: { symbol: 'symbol', size: 'size', color: 'color' },
  },
  'wg-form': {
    blockType: 'sectionForm',
    attributes: {
      form: 'form',
      appearance: 'appearance',
      accent: 'accent',
      density: 'density',
      surface: 'surface',
      radius: 'radius',
      'label-color': 'labelColor',
      'button-width': 'buttonWidth',
    },
  },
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
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  trimValues: false,
  processEntities: false,
})
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => entities[name]!)

function declarations(input: string): LayoutStyle {
  return Object.fromEntries(
    input
      .split(';')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const declaration = /^([a-z][a-z-]*)\s*:\s*(.+)$/s.exec(line)
        if (!declaration) throw new Error('Use standard CSS declarations such as max-width: 26rem.')
        const property = declaration[1]!.replace(/-([a-z])/g, (_, letter: string) =>
          letter.toUpperCase(),
        )
        return [property, declaration[2]!.trim()]
      }),
  )
}

const rows = new Map<string, [string, string[]]>([
  ['ChoiceGrid', ['Choice', ['value', 'icon', 'image', 'keyName', 'group', 'category', 'detail']]],
  ['Comparison', ['Point', ['value', 'category', 'color']]],
  ['Calculator', ['Input', ['value', 'variable']]],
  ['Playlist', ['Clip', ['youtubeUrl', 'detail']]],
])
const primary: Record<string, string> = {
  sectionText: 'body',
  sectionImage: 'image',
  sectionVideo: 'youtubeUrl',
  sectionIcon: 'symbol',
  sectionForm: 'form',
  sectionSelection: 'title',
}
const plain = (nodes: MarkupNode[]) => {
  if (nodes.some((child) => typeof child['#text'] !== 'string'))
    throw new Error('Use plain text in this field.')
  return decode(nodes.map((child) => child['#text']).join('')).trim()
}
function preset(value: string, choices: Record<string, string>) {
  if (!Object.hasOwn(choices, value))
    throw new Error('Choose one of ' + Object.keys(choices).join(', '))
  return choices[value]!
}

function parseRoot(markup: unknown, limit: number) {
  if (typeof markup !== 'string' || !markup.trim() || markup.length > limit) {
    throw new Error(`Provide section markup up to ${limit} characters.`)
  }
  // No declarations or custom entities. Bound the number of tags before parsing.
  if (
    /<[!?]/.test(markup) ||
    (markup.match(/</g)?.length ?? 0) > (limit === MAX_DESIGN_MARKUP ? 512 : 2048) ||
    XMLValidator.validate(markup) !== true
  ) {
    throw new Error('Use well-formed section markup with quoted attributes and closed tags.')
  }
  const roots = (parser.parse(markup) as MarkupNode[]).filter(
    (node) => node['#text']?.trim() !== '',
  )
  if (roots.length !== 1) throw new Error('Wrap the design in one layout container.')
  return roots[0]!
}

export function compileDesignMarkup(markup: unknown, existing = false) {
  return compileRoot(parseRoot(markup, MAX_DESIGN_MARKUP), existing)
}

export function compilePageMarkup(markup: unknown) {
  const root = parseRoot(markup, 120000)
  if (!Array.isArray(root.Page) || root[':@']) throw new Error('Wrap sections in <Page>.')
  const nodes = (root.Page as MarkupNode[]).filter((n) => n['#text']?.trim() !== '')
  if (!nodes.length || nodes.length > 24) throw new Error('Provide 1–24 sections per batch.')
  return nodes.map((n) => {
    const title = n[':@']?.title
    if (!Array.isArray(n.Section) || !title?.trim())
      throw new Error('Each Page child must be a Section with a title.')
    delete n[':@']!.title
    return { title: decode(title), ...compileRoot(n, false) }
  })
}

function compileRoot(root: MarkupNode, existing: boolean) {
  const controls: Array<{ label: string; target: { block: string; field: string } }> = []
  const fields: Array<{ name: string; element: Record<string, unknown> }> = []

  function visit(node: MarkupNode, depth: number): MarkupLayout {
    if (depth > 8) throw new Error('Use at most 8 levels of layout nesting.')
    const original = Object.keys(node).find((key) => key !== ':@')!
    const tag = aliases.get(original) ?? original
    const kids = node[original]
    if (!Array.isArray(kids)) throw new Error('Put text inside a native field such as <wg-text>.')
    const {
      id,
      style,
      when,
      animation,
      'style-hover': hover,
      reveal,
      'style-mobile': mobile,
      'style-tablet': tablet,
      ...attributes
    } = Object.fromEntries(
      Object.entries(node[':@'] ?? {}).map(([key, value]) => [key, decode(value)]),
    )
    const defaults: LayoutStyle = {}
    if (original === 'Section') {
      if (attributes.background !== undefined) {
        defaults.backgroundColor = preset(attributes.background, {
          navy: '#000042',
          red: '#A71E22',
          white: '#FFFFFF',
          slate: '#334155',
        })
        defaults.color = attributes.background === 'white' ? '#000042' : '#FFFFFF'
        delete attributes.background
      }
      if (attributes.padding !== undefined) {
        defaults.padding = preset(attributes.padding, {
          none: '0',
          sm: '1rem',
          md: '1.5rem',
          lg: 'clamp(1rem,4vw,3rem)',
          xl: 'clamp(1.25rem,6vw,5rem)',
        })
        delete attributes.padding
      }
    }
    if (original === 'Container' && attributes.width !== undefined) {
      if (!/^[1-9]\d{0,3}$/.test(attributes.width))
        throw new Error('Container width must be a pixel count.')
      Object.assign(defaults, {
        maxWidth: attributes.width + 'px',
        width: '100%',
        marginInline: 'auto',
      })
      delete attributes.width
    }
    if (original === 'Heading' && attributes.size !== undefined) {
      defaults.fontSize = preset(attributes.size, {
        display: 'clamp(32px,5vw,68px)',
        heading: 'clamp(24px,3vw,40px)',
        small: '1.25rem',
      })
      delete attributes.size
    }
    if (animation && reveal) throw new Error('Use animation or reveal, not both.')
    const layout: MarkupLayout = {
      ...(when === undefined ? {} : { when: JSON.parse(when) }),
      ...(animation === undefined ? {} : { animation: JSON.parse(animation) }),
      ...(hover === undefined ? {} : { hover: declarations(hover) }),
      ...(reveal === undefined ? {} : { animation: { effect: reveal } }),
      ...(id === undefined ? {} : { anchor: id }),
      ...(style === undefined && !Object.keys(defaults).length
        ? {}
        : { style: { ...defaults, ...declarations(style ?? '') } }),
      ...(mobile === undefined && tablet === undefined
        ? {}
        : {
            responsive: {
              ...(mobile === undefined ? {} : { mobile: declarations(mobile) }),
              ...(tablet === undefined ? {} : { tablet: declarations(tablet) }),
            },
          }),
    }
    if (containers.has(tag)) {
      if (Object.keys(attributes).length) throw new Error(`Unsupported attribute on <${tag}>.`)
      return {
        ...layout,
        tag,
        children: (kids as MarkupNode[])
          .filter((child) => child['#text']?.trim() !== '')
          .map((child) => visit(child, depth + 1)),
      }
    }
    if (
      tag === 'Field' &&
      existing &&
      attributes.ref &&
      Object.keys(attributes).length === 1 &&
      !kids.length
    ) {
      return { ...layout, field: attributes.ref }
    }
    if (!Object.hasOwn(elements, tag)) throw new Error(`Unsupported section tag <${tag}>.`)
    const spec = elements[tag as keyof typeof elements]
    const { editable, ref = editable, ...properties } = attributes
    if (existing && editable !== undefined)
      throw new Error('Keep existing refs. Modify inspector controls separately.')
    if (editable !== undefined && ref)
      controls.push({
        label: editable,
        target: {
          block: ref,
          field: rows.has(tag) ? 'items' : (primary[spec.blockType] ?? 'text'),
        },
      })
    if (!ref?.trim()) throw new Error(`Give <${tag}> a unique ref for its editable field.`)
    const element: Record<string, unknown> = { blockType: spec.blockType }
    for (const [name, value] of Object.entries(properties)) {
      if (!Object.hasOwn(spec.attributes, name))
        throw new Error(`Unsupported attribute ${name} on <${tag}>.`)
      element[(spec.attributes as Record<string, string>)[name]!] = value
    }
    const row = rows.get(tag)
    if (row) {
      const items = (kids as MarkupNode[])
        .filter((n) => n['#text']?.trim() !== '')
        .map((n) => {
          const [name, allowed] = row
          const attrs = n[':@'] ?? {}
          if (!Array.isArray(n[name]) || Object.keys(attrs).some((k) => !allowed.includes(k)))
            throw new Error('Expected ' + name + ' with ' + allowed.join(', '))
          const label = plain(n[name] as MarkupNode[])
          if (!label) throw new Error('Give each row a label.')
          return {
            label,
            ...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, decode(v)])),
          }
        })
      if (items.length) element.items = items
      else if (!existing) throw new Error('Add at least one ' + row[0] + '.')
      if (tag === 'ChoiceGrid') {
        if (
          new Set(items.map((i) => ('keyName' in i && i.keyName) || i.label)).size !== items.length
        )
          throw new Error('Give each Choice a unique keyName or label.')
        if (!existing && element.columns) {
          element.tablet ??= '2'
          element.mobile ??= '1'
        }
      }
    } else {
      const content = plain(kids)
      if ('text' in spec) element[spec.text] = content
      else if (content) throw new Error('Use attributes for the content of <' + tag + '>.')
    }
    fields.push({ name: ref, element })
    return { ...layout, field: ref }
  }

  return { layout: visit(root, 1), fields, ...(controls.length ? { controls } : {}) }
}
