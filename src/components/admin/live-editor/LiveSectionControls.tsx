import type { PuckBlockSchema } from '@/lib/puck/types'
import type { BlockRecord } from '@/lib/live-editor/document'
import { parseSectionControls, resolveSectionControl } from '@/lib/live-editor/pageSections'
import { LiveEmailFields, type LiveEmailArrayAction } from './LiveEmailFields'
import styles from './live-editor.module.css'

type ResolvedControl = ReturnType<typeof resolveSectionControl>
type StyleTarget = Extract<ResolvedControl, { kind: 'style' }>['target']

export function LiveSectionControls({ section, schemas, lexicalBlockSchemas, onFieldChange, onArrayAction, onStyleChange }: {
  section: BlockRecord
  schemas: PuckBlockSchema[]
  lexicalBlockSchemas: PuckBlockSchema[]
  onFieldChange: (blockId: string, name: string, value: unknown) => void
  onArrayAction: (blockId: string, action: LiveEmailArrayAction) => void
  onStyleChange: (target: StyleTarget, value: string) => void
}) {
  let controls: ReturnType<typeof parseSectionControls>
  try { controls = parseSectionControls(section.inspector) } catch { return null }
  if (!controls.length) return null
  return <section className={styles.layerGroup} aria-label="Section controls">
    <h3>Section controls</h3>
    {controls.map(control => {
      let resolved: ResolvedControl
      try { resolved = resolveSectionControl(section, control, schemas) } catch {
        return <p key={control.label} className={styles.emptyState}>{control.label} is unavailable in this section.</p>
      }
      if (resolved.kind === 'style') {
        const { target, value } = resolved
        return <label key={control.label} className={styles.pageField}>{control.label}
          <input key={value ?? ''} defaultValue={value ?? ''} maxLength={120}
            onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
            onBlur={event => {
              const next = event.currentTarget.value.trim()
              if (next && next !== value) onStyleChange(target, next)
              event.currentTarget.value = value ?? ''
            }} />
        </label>
      }
      const { block, field, schema, projectedRows } = resolved
      if (block.id == null) return null
      const id = String(block.id)
      return <LiveEmailFields key={control.label} schema={{ ...schema, fields: [{ ...field, label: control.label }] }}
        value={block} lexicalBlockSchemas={lexicalBlockSchemas} hideRootArrayActions={projectedRows}
        onChange={next => onFieldChange(id, field.name, next[field.name])}
        onArrayAction={action => onArrayAction(id, action)} />
    })}
  </section>
}
