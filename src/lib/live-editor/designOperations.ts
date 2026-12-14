import { z } from 'zod-v4'
import type { UnsteadySiteTool } from './siteTools'

const id = z.union([z.string().min(1), z.number()])
const revision = { expectedRevision: z.int().nonnegative() }
const block = { ...revision, blockId: id }
const viewport = z.enum(['desktop', 'tablet', 'mobile'])
const field = z.string().min(1).max(80)
const layout = z.record(z.string(), z.unknown())

// These are shortcuts into the same command transaction as manual draft edits.
// No operation has its own storage, network access or revision handling.
export function designOperations(tools: UnsteadySiteTool[]) {
  const additions: UnsteadySiteTool[] = []
  function add<T extends z.ZodType>(
    name: string,
    title: string,
    description: string,
    schema: T,
    build: (args: z.output<T>) => unknown[],
    target = 'batch',
  ) {
    const delegate = tools.find((t) => t.name === 'live_editor_' + target)
    if (!delegate) return
    additions.push({
      name: 'live_editor_' + name,
      title,
      description,
      inputSchema: { ...z.toJSONSchema(schema, { target: 'draft-7' }) },
      annotations: delegate.annotations,
      async execute(input, options) {
        const parsed = schema.safeParse(input)
        if (!parsed.success) {
          const error = parsed.error.issues
            .slice(0, 4)
            .map((i) => i.path.join('.') + ' ' + i.message)
            .join(', ')
          return {
            isError: true,
            structuredContent: { error },
            content: [{ type: 'text', text: error }],
          }
        }
        const commands = build(parsed.data)
        if (target === 'review_layout' && commands.length === 2) {
          const measurement = await delegate.execute(commands[0], options)
          const data = measurement.structuredContent as { visual?: { bands?: number[] } }
          if (measurement.isError || !data?.visual?.bands?.length) return measurement
          const result = await tools
            .find((t) => t.name === 'live_editor_batch')!
            .execute(commands[1], options)
          if (result.isError) return result
          const combined = { ...(result.structuredContent as object), before: data.visual }
          return {
            ...result,
            structuredContent: combined,
            content: [{ type: 'text', text: JSON.stringify(combined) }],
          }
        }
        return delegate.execute(
          target === 'batch'
            ? {
                expectedRevision: (parsed.data as { expectedRevision: number }).expectedRevision,
                commands,
              }
            : commands[0],
          options,
        )
      },
    })
  }
  add(
    'redesign_section',
    'Redesign section',
    'Replace a designed section layout, retaining all existing named fields, bindings and controls.',
    z.strictObject({ ...block, layout }),
    ({ blockId, layout }) => [{ type: 'redesign_section', blockId, layout }],
  )
  add(
    'improve_typography',
    'Adjust typography',
    'Set a responsive type scale for named fields of a designed section. Use the parent section ID.',
    z.strictObject({
      ...block,
      fields: z
        .array(
          z.strictObject({
            field,
            role: z.enum(['display', 'heading', 'body', 'caption']),
            viewport: viewport.optional(),
          }),
        )
        .min(1)
        .max(16),
    }),
    ({ blockId, fields }) => [
      {
        type: 'edit_design_styles',
        blockId,
        edits: fields.map(({ field, role, viewport }) => {
          const [fontSize, fontWeight, lineHeight] = {
            display: ['clamp(32px,5vw,68px)', '800', '1.08'],
            heading: ['clamp(24px,3vw,40px)', '750', '1.16'],
            body: ['clamp(16px,1.3vw,19px)', '400', '1.6'],
            caption: ['14px', '500', '1.45'],
          }[role]
          return {
            target: { field },
            ...(viewport && viewport !== 'desktop' ? { viewport } : {}),
            style: { fontSize, fontWeight, lineHeight },
          }
        }),
      },
    ],
  )
  add(
    'style_interactive_cards',
    'Style choice cards',
    'Use the sectionChoices child ID. Adjust spacing, selection color and corners without changing options, icons or behavior.',
    z.strictObject({
      ...block,
      cardDensity: z.enum(['compact', 'standard', 'roomy']).optional(),
      cardAccent: z.enum(['blue', 'navy', 'red']).optional(),
      cardShape: z.enum(['standard', 'round', 'square']).optional(),
    }),
    ({ blockId, expectedRevision: _, ...settings }) =>
      Object.entries(settings).map(([key, value]) => ({
        type: 'set_field',
        blockId,
        path: [key],
        value,
      })),
  )
  add(
    'create_comparison_chart',
    'Create comparison chart',
    'Insert an editable grouped chart with a table. Label is the period, category is the series. Use consistent units and nonnegative amounts.',
    z.strictObject({
      ...revision,
      beforeId: id.optional(),
      title: field,
      unit: field,
      items: z
        .array(
          z.strictObject({
            label: field,
            category: field,
            value: z.number().nonnegative(),
            color: z
              .string()
              .regex(/^#[0-9a-fA-F]{6}$/)
              .optional(),
          }),
        )
        .min(1)
        .max(50),
    }),
    ({ beforeId, title, unit, items }) => [
      {
        type: 'design_section',
        ...(beforeId == null ? {} : { beforeId }),
        section: {
          title,
          layout: { children: [{ field: 'Figures' }] },
          fields: [
            {
              name: 'Figures',
              element: {
                blockType: 'sectionComparison',
                title,
                unit,
                items: items.map((i) => ({ ...i, value: String(i.value) })),
              },
            },
          ],
          controls: [
            { label: 'Chart values', target: { block: 'Figures', field: 'items' } },
            { label: 'Units', target: { block: 'Figures', field: 'unit' } },
          ],
        },
      },
    ],
  )
  add(
    'configure_editable_fields',
    'Configure editor controls',
    'Replace pinned section controls. Retain desired existing controls. Each control needs label and target (block and field, or layout and property).',
    z.strictObject({
      ...block,
      controls: z.array(z.strictObject({ label: field, target: layout })).max(64),
    }),
    ({ blockId, controls }) => [{ type: 'set_section_controls', blockId, controls }],
  )
  add(
    'repair_responsive_layout',
    'Repair responsive layout',
    'Apply verified collapsed-field fixes for this viewport as one undo step. Check again after repair.',
    z.strictObject({ ...revision, viewport }),
    (args) => [{ ...args, repair: true }],
    'review_layout',
  )
  add(
    'match_reference_layout',
    'Match reference layout',
    'Compare the current preview to an approved public reference for this viewport. Omit proposal to measure only. With proposal, apply the supplied matching layout after successful comparison and remeasure separately.',
    z.strictObject({
      reference: z.string().max(2048),
      viewport: z.enum(['desktop', 'mobile']),
      proposal: z.strictObject({ ...block, layout }).optional(),
    }),
    ({ proposal, ...args }) =>
      proposal
        ? [
            args,
            {
              expectedRevision: proposal.expectedRevision,
              commands: [
                { type: 'redesign_section', blockId: proposal.blockId, layout: proposal.layout },
              ],
            },
          ]
        : [args],
    'review_layout',
  )
  return additions
}
