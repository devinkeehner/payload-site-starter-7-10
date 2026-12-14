import { Condition } from './ExperienceState'
import { Reveal } from './Reveal'
import { Fragment, type CSSProperties, type ReactNode } from 'react'

const tags = ['div', 'header', 'aside', 'section', 'footer'] as const
type DesignTag = (typeof tags)[number]

export const properties = [
  'whiteSpace',
  'textDecoration',
  'fontStyle',
  'fontVariantNumeric',
  'wordBreak',
  'textWrap',
  'flexBasis',
  'flexGrow',
  'flexShrink',
  'scrollMarginTop',
  'listStyleType',
  'borderStyle',
  'borderWidth',
  'borderColor',
  'outlineOffset',
  'columnCount',
  'columnWidth',
  'breakInside',
  'backgroundImage',
  'backgroundPosition',
  'backgroundSize',
  'backgroundRepeat',
  'backgroundBlendMode',
  'position',
  'top',
  'bottom',
  'left',
  'right',
  'inset',
  'zIndex',
  'overflow',
  'isolation',
  'borderLeft',
  'borderRight',
  'boxShadow',
  'textShadow',
  'transform',
  'transformOrigin',
  'transition',
  'opacity',
  'clipPath',
  'aspectRatio',
  'objectFit',
  'objectPosition',
  'height',
  'minWidth',
  'maxHeight',
  'gridColumn',
  'gridRow',
  'gridTemplateRows',
  'justifyItems',
  'justifySelf',
  'order',
  'flex',
  'overflowWrap',
  'display',
  'gridTemplateColumns',
  'gap',
  'columnGap',
  'rowGap',
  'flexDirection',
  'flexWrap',
  'alignItems',
  'alignContent',
  'justifyContent',
  'alignSelf',
  'padding',
  'paddingBlock',
  'paddingInline',
  'margin',
  'marginBlock',
  'marginInline',
  'maxWidth',
  'width',
  'minHeight',
  'backgroundColor',
  'color',
  'border',
  'borderTop',
  'borderBottom',
  'borderRadius',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'letterSpacing',
  'textAlign',
  'textTransform',
] as const

type DesignStyle = Partial<Record<(typeof properties)[number], string>>
const responsiveDefaults: Record<(typeof properties)[number], string> = {
  ...(Object.fromEntries(properties.map((key) => [key, 'unset'])) as Record<
    (typeof properties)[number],
    string
  >),
  gridTemplateColumns: 'minmax(0, 1fr)',
  gap: 'normal',
  padding: '0',
  width: 'auto',
  maxWidth: 'none',
  alignItems: 'normal',
  textAlign: 'inherit',
} as const
type ResponsiveStyles = Partial<Record<'mobile' | 'tablet', DesignStyle>>

export type DesignNode = {
  when?: {
    channel: string
    test: 'selected' | 'any' | 'empty' | 'review' | 'atLeast'
    choice?: string
    threshold?: number
  }
  hover?: DesignStyle
  animation?: {
    effect: 'fadeUp' | 'fade' | 'zoom' | 'slide'
    duration?: number
    delay?: number
    stagger?: number
    once?: boolean
    trigger?: 'inView'
  }
  anchor?: string
  tag?: DesignTag
  field?: string
  style?: DesignStyle
  responsive?: ResponsiveStyles
  children?: DesignNode[]
}

const safeValue = /^[a-z\d#% .(),+*/'-]{1,120}$/i
const supportedFunctions = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'clamp',
  'min',
  'max',
  'calc',
  'minmax',
  'repeat',
  'linear-gradient',
  'radial-gradient',
  'conic-gradient',
  'polygon',
  'circle',
  'ellipse',
  'inset',
  'rotate',
  'rotatex',
  'rotatey',
  'translate',
  'translatex',
  'translatey',
  'scale',
  'scalex',
  'scaley',
  'skew',
  'skewx',
  'skewy',
  'cubic-bezier',
])
const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

export function parseDesignStyle(value: unknown): DesignStyle {
  if (!record(value)) throw new Error('Use a style object on each design node.')
  const style: DesignStyle = {}
  for (const [name, entry] of Object.entries(value)) {
    const property = properties.find((key) => key === name)
    if (
      (name === 'position' &&
        !['relative', 'absolute', 'static', 'sticky'].includes(String(entry))) ||
      (name === 'backgroundImage' &&
        !/^(none$|(linear|radial|conic)-gradient\()/i.test(String(entry))) ||
      !property ||
      typeof entry !== 'string' ||
      !safeValue.test(entry) ||
      entry.includes('/*') ||
      [...entry.matchAll(/([a-z-]+)\s*\(/gi)].some(
        (match) => !supportedFunctions.has(match[1]!.toLowerCase()),
      )
    ) {
      throw new Error(`Unsupported design style: ${name}.`)
    }
    style[property] = entry
  }
  return style
}

export function parseResponsiveDesignStyle(value: unknown): DesignStyle {
  const style = parseDesignStyle(value)
  for (const property of Object.keys(style)) {
    if (!Object.hasOwn(responsiveDefaults, property))
      throw new Error(`Unsupported responsive design style: ${property}.`)
  }
  return style
}

function responsiveCSS(node: DesignNode) {
  const css: Record<string, string> = {}
  for (const key of Object.keys(responsiveDefaults) as Array<keyof typeof responsiveDefaults>) {
    const mobile = node.responsive?.mobile?.[key]
    const tablet = node.responsive?.tablet?.[key]
    if (mobile === undefined && tablet === undefined) continue
    css[`--design-mobile-${key}`] = mobile ?? 'initial'
    css[`--design-tablet-${key}`] = tablet ?? 'initial'
    if (key !== 'gridTemplateColumns') {
      css[key] = `var(--design-active-${key}, ${node.style?.[key] ?? responsiveDefaults[key]})`
    }
  }
  return css
}

export function parseDesignLayout(input: unknown): DesignNode {
  let count = 0
  const fields = new Set<string>()
  const anchors = new Set<string>()
  function visit(value: unknown, depth: number): DesignNode {
    if (!record(value) || depth > 8 || ++count > 256)
      throw new Error('Use a design tree with at most 256 nodes and 8 levels.')
    if (
      Object.keys(value).some(
        (key) =>
          ![
            'tag',
            'field',
            'style',
            'responsive',
            'children',
            'anchor',
            'hover',
            'when',
            'animation',
          ].includes(key),
      )
    ) {
      throw new Error('Use tag, field, style, responsive, children or anchor on a design node.')
    }
    const node: DesignNode = {}
    if (value.when !== undefined) {
      const w = value.when
      if (
        !record(w) ||
        typeof w.channel !== 'string' ||
        !w.channel.trim() ||
        w.channel.length > 64 ||
        typeof w.test !== 'string' ||
        !['selected', 'any', 'empty', 'review', 'atLeast'].includes(w.test) ||
        (w.test === 'selected' && typeof w.choice !== 'string') ||
        (w.test === 'atLeast' && !Number.isFinite(w.threshold)) ||
        Object.keys(w).some((k) => !['channel', 'test', 'choice', 'threshold'].includes(k))
      )
        throw new Error('Use a named channel and a valid visibility condition.')
      node.when = w as DesignNode['when']
    }
    if (value.hover !== undefined) node.hover = parseDesignStyle(value.hover)
    if (value.animation !== undefined) {
      const a = value.animation
      if (
        !record(a) ||
        typeof a.effect !== 'string' ||
        !['fadeUp', 'fade', 'zoom', 'slide'].includes(a.effect) ||
        Object.keys(a).some(
          (k) => !['effect', 'duration', 'delay', 'stagger', 'once', 'trigger'].includes(k),
        ) ||
        (a.trigger !== undefined && a.trigger !== 'inView') ||
        (a.once !== undefined && typeof a.once !== 'boolean') ||
        [a.duration, a.delay, a.stagger].some(
          (v) =>
            v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 5000),
        )
      )
        throw new Error('Invalid reveal animation.')
      node.animation = a as DesignNode['animation']
    }
    if (value.anchor !== undefined) {
      if (
        typeof value.anchor !== 'string' ||
        !/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(value.anchor) ||
        anchors.has(value.anchor)
      ) {
        throw new Error(
          'Give each anchor a unique name beginning with a letter, using letters, numbers, dashes or underscores.',
        )
      }
      anchors.add(value.anchor)
      node.anchor = value.anchor
    }
    if (value.style !== undefined) node.style = parseDesignStyle(value.style)
    if (value.responsive !== undefined) {
      const responsive = value.responsive
      if (
        !record(responsive) ||
        Object.keys(responsive).some((key) => key !== 'mobile' && key !== 'tablet')
      ) {
        throw new Error('Use mobile or tablet responsive overrides.')
      }
      node.responsive = {}
      for (const size of ['mobile', 'tablet'] as const) {
        if (Object.hasOwn(responsive, size))
          node.responsive[size] = parseResponsiveDesignStyle(responsive[size])
      }
    }
    if (value.field !== undefined) {
      if (
        value.tag !== undefined ||
        value.children !== undefined ||
        typeof value.field !== 'string' ||
        !value.field.trim() ||
        value.field.trim() !== value.field ||
        value.field.length > 80 ||
        fields.has(value.field)
      ) {
        throw new Error('Use a unique editable field label of up to 80 characters on each leaf.')
      }
      fields.add(value.field)
      return { ...node, field: value.field }
    }
    const tag = tags.find((name) => name === (value.tag ?? 'div'))
    if (!tag || !Array.isArray(value.children) || !value.children.length) {
      throw new Error('Use div, header, aside, section or footer with at least one child.')
    }
    return { ...node, tag, children: value.children.map((child) => visit(child, depth + 1)) }
  }
  const layout = visit(input, 1)
  if (layout.field || !fields.size)
    throw new Error('Use a container with at least one editable field.')
  return layout
}

type DesignNodeControls = {
  attributes?: Record<`data-${string}`, string | number | boolean | undefined>
  handle?: ReactNode
}

function designNodeKey(node: DesignNode): string {
  if (node.field) return node.field
  return node.children!.map(designNodeKey).reduce((first, name) => (name < first ? name : first))
}

export function DesignedSection({
  layout,
  blocks,
  renderField,
  nodeControls,
  className = '',
  gridClassName = '',
}: {
  layout: unknown
  blocks: Record<string, unknown>[]
  renderField: (
    block: Record<string, unknown>,
    index: number,
    path?: number[],
    siblingCount?: number,
  ) => ReactNode
  nodeControls?: (node: DesignNode, path: number[], siblingCount: number) => DesignNodeControls
  className?: string
  gridClassName?: string
}) {
  let design: DesignNode
  try {
    design = parseDesignLayout(layout)
  } catch {
    return (
      <>
        {blocks.map((block, index) => (
          <Fragment key={String(block.id ?? index)}>{renderField(block, index)}</Fragment>
        ))}
      </>
    )
  }
  const sources = new Map(
    blocks.map((block) => [block.blockName, block.text ?? block.value ?? block.title]),
  )
  function bind(block: Record<string, unknown>) {
    const next = { ...block }
    for (const key of [
      'text',
      'title',
      'caption',
      'summary',
      'headline',
      'attribution',
      'label',
      'value',
      'detail',
      'date',
      'complete',
    ]) {
      const value = next[key]
      if (typeof value === 'string' && value.includes('{{'))
        next[key] = value.replace(/\{\{([^{}]{1,80})\}\}/g, (full, name) => {
          const source = sources.get(name)
          return typeof source === 'string' ? source : full
        })
    }
    return next
  }
  const unused = new Set(blocks.keys())
  function render(node: DesignNode, path: number[], siblingCount: number): ReactNode {
    if (node.when && !nodeControls) {
      const { when, ...visible } = node
      return (
        <Condition key={designNodeKey(node)} when={when}>
          {render(visible, path, siblingCount)}
        </Condition>
      )
    }
    const { gridTemplateColumns, ...style } = node.style ?? {}
    const css = {
      ...style,
      ...responsiveCSS(node),
      '--design-columns': gridTemplateColumns,
      '--design-link-color': style.color,
    } as CSSProperties
    for (const [key, val] of Object.entries(node.hover ?? {})) {
      const vars = css as Record<string, string>
      vars['--design-hover-' + key] = val
      vars[key] = 'var(--design-over-' + key + ', ' + (vars[key] ?? 'unset') + ')'
    }
    if (node.animation)
      Object.assign(css, {
        '--reveal-duration': (node.animation.duration ?? 500) + 'ms',
        '--reveal-delay':
          Math.min(
            5000,
            (node.animation.delay ?? 0) +
              (path[path.length - 1] ?? 0) * (node.animation.stagger ?? 0),
          ) + 'ms',
      })
    const effects = {
      'data-hover': node.hover ? true : undefined,
      'data-reveal': node.animation?.effect,
      'data-repeat': node.animation?.once === false || undefined,
    }
    const hasColumns =
      gridTemplateColumns ||
      node.responsive?.mobile?.gridTemplateColumns ||
      node.responsive?.tablet?.gridTemplateColumns
    const classNames = hasColumns ? `${className} ${gridClassName}` : className
    const controls = nodeControls?.(node, path, siblingCount)
    if (node.field) {
      const match = blocks.findIndex((block, i) => unused.has(i) && block.blockName === node.field)
      if (match < 0) return null
      unused.delete(match)
      // Saved compositions may already link to the stable ID of a heading or form.
      const blockId = blocks[match]!.id
      const anchor = node.anchor ?? (typeof blockId === 'string' ? blockId : undefined)
      return (
        <div
          key={node.field}
          id={anchor}
          className={classNames}
          data-design-name={node.field}
          data-design-id={blockId == null ? undefined : String(blockId)}
          data-designed-field
          data-design-responsive={node.responsive ? true : undefined}
          style={css}
          {...effects}
          {...controls?.attributes}
        >
          {renderField(bind(blocks[match]!), match, path, siblingCount)}
        </div>
      )
    }
    const Tag = node.tag ?? 'div'
    return (
      <Tag
        key={designNodeKey(node)}
        id={node.anchor}
        className={classNames}
        data-design-responsive={node.responsive ? true : undefined}
        style={css}
        {...effects}
        {...controls?.attributes}
      >
        {controls?.handle}
        {path.length === 0 && <Reveal />}
        {node.children?.map((child, index, siblings) =>
          render(child, [...path, index], siblings.length),
        )}
      </Tag>
    )
  }
  const rendered = render(design, [], 1)
  return (
    <>
      {rendered}
      {[...unused].map((index) => (
        <Fragment key={String(blocks[index]!.id ?? index)}>
          {renderField(blocks[index]!, index)}
        </Fragment>
      ))}
    </>
  )
}
