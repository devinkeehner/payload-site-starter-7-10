import type { Block, Field, TextField } from 'payload'
import { lexicalEditor } from '@payloadcms/richtext-lexical'

import { PAGE_SECTION, parseSectionControls } from '@/lib/live-editor/pageSections'
import { parseDesignLayout } from './DesignedSection'
import { sectionYouTubeEmbed } from './media'
import { sectionIconColors, sectionIconOptions, sectionIconSizes } from './SectionIcon'
import { chartBarColors } from './chartData'

const name = (slug: string, label: string, fields: Field[]): Block => ({
  slug,
  interfaceName: `Page${slug[0]!.toUpperCase()}${slug.slice(1)}`,
  labels: { singular: label, plural: label },
  fields,
})
const text = (field: string, label: string, maxLength = 240): TextField => ({
  name: field,
  label,
  type: 'text',
  maxLength,
})
const select = (
  field: string,
  label: string,
  options: string[],
  defaultValue = options[0],
): Field => ({
  name: field,
  label,
  type: 'select',
  options,
  defaultValue,
})
const richText = (): Field => ({
  name: 'body',
  label: 'Body',
  type: 'richText',
  editor: lexicalEditor(),
})
const url = (): Field => text('url', 'Link URL', 2048)
const barChart = name('sectionBarChart', 'Bar chart', [
  text('title', 'Chart title'),
  text('description', 'Description', 1000),
  select('orientation', 'Orientation', ['vertical', 'horizontal']),
  select('format', 'Value format', ['number', 'dollars']),
  {
    name: 'bars',
    label: 'Bar data',
    type: 'array',
    maxRows: 50,
    fields: [
      { ...text('label', 'Label', 80), required: true },
      { name: 'value', label: 'Value', type: 'number', min: 0, required: true, defaultValue: 0 },
      {
        name: 'color',
        label: 'Bar color',
        type: 'select',
        options: Object.entries(chartBarColors).map(([value, { label }]) => ({ value, label })),
      },
      {
        name: 'highlight',
        type: 'checkbox',
        admin: { hidden: true },
        custom: { liveEditor: false },
      },
    ],
  },
])

const rows = (label: string, fields: Field[], maxRows = 30): Field => ({
  name: 'items',
  label,
  type: 'array',
  fields,
  maxRows,
})
const label = () => ({ ...text('label', 'Label'), required: true })
const detail = () => text('detail', 'Details', 1600)
const imageField = (name: string, label: string): Field => ({
  name,
  label,
  type: 'upload',
  relationTo: 'media',
})
const channel = () => text('channel', 'Shared selection name', 64)
const leaves = [
  name('sectionChoices', 'Selectable cards', [
    channel(),
    text('title', 'Heading'),
    text('limit', 'Maximum total'),
    text('action', 'Review button'),
    url(),
    select('format', 'Units', ['dollars', 'number']),
    select('mode', 'Selection', ['multiple', 'single']),
    ...['columns','tablet','mobile'].map((key,i)=>select(key, ['Desktop columns','Tablet columns','Phone columns'][i]!, ['auto','1','2','3','4','5','6'])),
    select('cardDensity', 'Card spacing', ['standard', 'compact', 'roomy']),
    select('cardAccent', 'Selected card color', ['blue', 'navy', 'red']),
    select('cardShape', 'Card corners', ['standard', 'square', 'round']),
    rows(
      'Choices',
      [
        label(),
        detail(),
        text('category', 'Category'),
        text('value', 'Amount'),
        text('group', 'Mutually exclusive group'),
        text('keyName', 'Choice key', 64),
        {name:'icon',label:'Icon',type:'select',options:sectionIconOptions},
        imageField('image', 'Illustration'),
      ],
      50,
    ),
  ]),
  name('sectionSelection', 'Live result', [
    channel(),
    text('title', 'Label'),
    select('mode', 'Display', ['total', 'balance', 'count', 'list']),
  ]),
  name('sectionPlaylist', 'Video playlist', [
    text('title', 'Playlist name'),
    rows('Videos', [label(), text('youtubeUrl', 'YouTube URL', 2048), detail()]),
  ]),
  name('sectionComparison', 'Grouped chart and data table', [
    text('title', 'Heading'),
    text('unit', 'Units'),
    rows(
      'Figures',
      [
        label(),
        text('category', 'Series'),
        text('value', 'Amount'),
        text('color', 'Series color', 7),
      ],
      50,
    ),
  ]),
  name('sectionPanel', 'Interactive panel', [
    text('title', 'Trigger label'),
    detail(),
    select('mode', 'Presentation', [
      'dialog',
      'drawer',
      'popover',
      'tooltip',
      'command',
      'carousel',
      'toggle',
    ]),
    rows('Items', [label(), detail(), url()]),
  ]),
  name('sectionSlider', 'Range slider', [
    text('title', 'Label'),
    text('min', 'Minimum'),
    text('max', 'Maximum'),
    text('value', 'Starting value'),
    text('step', 'Increment'),
    text('suffix', 'Unit'),
    channel(),
  ]),

  name('sectionAccordion', 'Questions and answers', [
    rows('Questions', [{ ...label(), label: 'Question' }, text('detail', 'Answer', 1600)]),
  ]),
  name('sectionTimeline', 'Timeline', [
    rows('Milestones', [text('date', 'Date'), label(), detail()]),
  ]),
  name('sectionFilter', 'Filterable cards', [
    rows('Cards', [label(), text('category', 'Category'), detail(), url()]),
  ]),
  name('sectionNavigation', 'Sticky jump links', [
    text('title', 'Menu label'),
    select('placement', 'Position', ['sticky', 'inline', 'floating']),
    rows('Destinations', [
      label(),
      text('anchor', 'Section anchor', 80),
      text('category', 'Dropdown group'),
      url(),
    ]),
  ]),
  name('sectionQuestion', 'Decision guide', [
    text('title', 'Question'),
    rows('Answers', [label(), text('detail', 'Show this result', 1600), url()]),
  ]),
  name('sectionCountdown', 'Countdown', [
    text('title', 'Event'),
    text('deadline', 'Date and time with UTC offset (ISO 8601)'),
    text('complete', 'Message after deadline'),
  ]),
  name('sectionCounter', 'Animated number', [
    text('value', 'Target number'),
    text('prefix', 'Before number'),
    text('suffix', 'After number'),
    text('title', 'Label'),
  ]),
  name('sectionGauge', 'Progress ring', [
    text('title', 'Label'),
    text('value', 'Percent complete'),
    text('accent', 'Ring color', 7),
  ]),
  name('sectionCompare', 'Image comparison', [
    imageField('before', 'First image'),
    imageField('after', 'Second image'),
    text('first', 'First label'),
    text('second', 'Second label'),
  ]),
  name('sectionCarousel', 'Slideshow with lightbox', [
    { name: 'images', type: 'upload', relationTo: 'media', hasMany: true },
    text('title', 'Gallery name'),
  ]),
  name('sectionMap', 'Connecticut locations', [
    text('title', 'Map title'),
    rows('Places', [
      label(),
      text('latitude', 'Latitude'),
      text('longitude', 'Longitude'),
      detail(),
    ]),
  ]),
  name('sectionVector', 'Vector illustration', [
    text('title', 'Accessible description'),
    rows('Shapes', [
      label(),
      text('path', 'SVG path in a 1000 × 600 view box', 4000),
      text('fill', 'Fill hex or none'),
      text('stroke', 'Outline hex'),
      text('x', 'Text left'),
      text('y', 'Text top'),
      text('caption', 'Visible text'),
    ]),
  ]),
  name('sectionCalculator', 'Calculator', [
    text('title', 'Result label'),
    rows(
      'Number inputs',
      [label(), text('variable', 'Formula name'), text('value', 'Starting number')],
      12,
    ),
    text('formula', 'Formula, e.g. amount * rate / 100'),
    select('format', 'Display result', ['number', 'dollars', 'percent']),
  ]),
  name('sectionHeading', 'Heading', [
    text('text', 'Heading'),
    select('level', 'Heading level', ['h2', 'h3', 'h4']),
  ]),
  name('sectionText', 'Rich text', [richText()]),
  name('sectionImage', 'Image', [
    { name: 'image', type: 'upload', relationTo: 'media' },
    text('caption', 'Caption'),
    select('fit', 'Crop mode', ['cover', 'contain', 'fill']),
    text('focusX', 'Horizontal focus (%)'),
    text('focusY', 'Vertical focus (%)'),
    text('placeholder', 'Placeholder label (shown until you choose an image)'),
    select('ratio', 'Image shape', ['original', '16/9', '4/3', '1/1', '3/4', '21/9']),
    text('backdrop', 'Placeholder background hex', 7),
    text('ink', 'Placeholder text hex', 7),
    select('mode', 'Image placement', ['inline', 'background']),
    text('overlay', 'Overlay hex', 9),
    text('headline', 'Overlay heading'),
    text('summary', 'Overlay copy', 800),
  ]),
  name('sectionLink', 'Link', [text('text', 'Label'), url()]),
  name('sectionButton', 'Button', [text('text', 'Label'), url()]),
  name('sectionDocument', 'Document link', [
    text('text', 'Label'),
    { name: 'file', type: 'upload', relationTo: 'media' },
  ]),
  name('sectionVideo', 'Video', [
    { name: 'file', label: 'Video file', type: 'upload', relationTo: 'media' },
    {
      name: 'youtubeUrl',
      label: 'YouTube URL',
      type: 'text',
      maxLength: 2048,
      validate: (value: string | null | undefined) =>
        !value?.trim() || Boolean(sectionYouTubeEmbed(value)) || 'Enter a valid YouTube video URL.',
    },
    text('caption', 'Caption'),
  ]),
  name('sectionGallery', 'Gallery', [
    { name: 'images', type: 'upload', relationTo: 'media', hasMany: true },
  ]),
  name('sectionIcon', 'Icon', [
    {
      name: 'symbol',
      label: 'Symbol',
      type: 'select',
      defaultValue: 'check',
      options: sectionIconOptions,
    },
    {
      name: 'size',
      label: 'Icon size',
      type: 'select',
      options: sectionIconSizes.map((value) => ({ value, label: `${value} px` })),
    },
    {
      name: 'color',
      label: 'Icon color',
      type: 'select',
      options: Object.entries(sectionIconColors).map(([value, label]) => ({ value, label })),
    },
    text('text', 'Label'),
  ]),
  name('sectionQuote', 'Quote', [text('text', 'Quote', 1000), text('attribution', 'Attribution')]),
  name('sectionStatistic', 'Statistic', [text('value', 'Value', 60), text('text', 'Label')]),
  name('sectionCallout', 'Callout', [text('text', 'Heading'), richText()]),
  name('sectionList', 'List', [
    { name: 'text', label: 'One item per line', type: 'textarea', maxLength: 4000 },
  ]),
  name('sectionDivider', 'Divider', []),
  name('sectionForm', 'Form', [
    { name: 'form', type: 'relationship', relationTo: 'forms' },
    select('arrangement', 'Form layout', ['site', 'inline', 'steps']),
    text('submitLabel', 'Custom submit text'),
    select('submitAlign', 'Submit alignment', ['site', 'left', 'center', 'right']),
    select('appearance', 'Form style', ['site', 'outline', 'soft', 'underline']),
    text('accent', 'Button and focus color', 7),
    text('buttonText', 'Button text color', 7),
    text('surface', 'Input background', 7),
    text('ink', 'Input text', 7),
    text('labelColor', 'Label color', 7),
    select('density', 'Spacing', ['site', 'compact', 'roomy']),
    select('radius', 'Corner radius', ['site', '0', '6', '12', '24']),
    select('buttonWidth', 'Submit button', ['site', 'full', 'fit']),
    {
      name: 'fieldStyles',
      type: 'array',
      label: 'Individual field overrides',
      maxRows: 50,
      fields: [
        { ...text('keyName', 'Form field name'), required: true },
        select('span', 'Desktop width', [
          'site',
          'full',
          'half',
          'third',
          'two-thirds',
          ...Array.from({ length: 12 }, (_, i) => String(i + 1)),
        ]),
        text('step', 'Step name'),
        text('surface', 'Input background', 7),
        text('labelColor', 'Label color', 7),
        text('ink', 'Input text', 7),
        text('accent', 'Border color', 7),
      ],
    },
  ]),
  barChart,
]

const children = (blocks: Block[], maxRows = 64): Field => ({
  name: 'children',
  label: 'Elements',
  type: 'blocks',
  blocks,
  maxRows,
})
const cards = name('sectionCard', 'Card', [children(leaves)])
const stacks = name('sectionStack', 'Stack', [children([...leaves, cards])])
const column = name('sectionColumn', 'Column', [children([...leaves, cards, stacks])])
const columns = name('sectionColumns', 'Columns', [
  select('variant', 'Layout', ['equal', 'wide-left', 'wide-right', 'stacked']),
  children([column], 4),
])
const grid = name('sectionGrid', 'Grid', [
  select('variant', 'Layout', ['two', 'three', 'four'], 'three'),
  children([...leaves, cards], 12),
])
const tabPanel = name('sectionTabPanel', 'Tab panel', [
  text('title', 'Tab label', 80),
  children([...leaves, cards, stacks, columns, grid]),
])
const tabs = name('sectionTabs', 'Tabs', [text('title', 'Tabs label', 80), children([tabPanel], 8)])

export const ComposableSectionConfig = name(PAGE_SECTION, 'Section', [
  text('title', 'Editor label'),
  select('pageTemplate', 'Page template (first section only)', [
    'site',
    'standalone',
    'noBanner',
    'noHeader',
    'noFooter',
  ]),
  {
    name: 'facts',
    label: 'Shared page values',
    type: 'array',
    maxRows: 32,
    fields: [
      { ...text('label', 'Editor label'), required: true },
      { ...text('keyName', 'Reference key', 64), required: true },
      { ...text('value', 'Value', 500), required: true },
    ],
  },
  select('tone', 'Background', ['plain', 'muted', 'accent']),
  {
    name: 'design',
    type: 'json',
    admin: { hidden: true },
    validate: (value) => {
      if (value == null) return true
      try {
        parseDesignLayout(value)
        return true
      } catch (error) {
        return error instanceof Error ? error.message : 'Invalid section design.'
      }
    },
  },
  {
    name: 'inspector',
    type: 'json',
    admin: { hidden: true },
    validate: (value) => {
      if (value == null) return true
      try {
        parseSectionControls(value)
        return true
      } catch (error) {
        return error instanceof Error ? error.message : 'Invalid section controls.'
      }
    },
  },
  children([...leaves, cards, stacks, columns, grid, tabs]),
])
