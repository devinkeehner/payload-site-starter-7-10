import type { PuckBlockSchema } from '@/lib/puck/types'
import { useState } from 'react'
import { flattenUnsteadyFields, isUnsteadyInternalField } from '@/lib/live-editor/catalog'
import { findBlockSchema } from '@/lib/live-editor/document'
import { getPlainTextFromLexical } from '@/lib/live-editor/lexical'
import type { BlockRecord } from '@/lib/live-editor/document'
import { parseSectionControls, resolveSectionControl } from '@/lib/live-editor/pageSections'
import { LiveEmailFields, type LiveEmailArrayAction } from './LiveEmailFields'
import styles from './live-editor.module.css'

type ResolvedControl = ReturnType<typeof resolveSectionControl>
type StyleTarget = Extract<ResolvedControl, { kind: 'style' }>['target']

export function LiveSectionControls({
  section,
  schemas,
  lexicalBlockSchemas,
  onFieldChange,
  onArrayAction,
  onStyleChange,
}: {
  section: BlockRecord
  schemas: PuckBlockSchema[]
  lexicalBlockSchemas: PuckBlockSchema[]
  onFieldChange: (blockId: string, name: string, value: unknown) => void
  onArrayAction: (blockId: string, action: LiveEmailArrayAction) => void
  onStyleChange: (target: StyleTarget, value: string) => void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  let controls: ReturnType<typeof parseSectionControls>
  try {
    controls = parseSectionControls(section.inspector ?? [])
  } catch {
    controls = []
  }
  // Derive groups from the current tree so old sections and copied blocks work too.
  const pinned = new Set(
    controls.flatMap(({ target }) =>
      'block' in target && target.block && !target.rowFields
        ? [target.block + '.' + target.field]
        : [],
    ),
  )
  const groups: { block: BlockRecord; schema: PuckBlockSchema; label: string }[] = []
  function collect(parent: BlockRecord, context = '') {
    for (const child of Array.isArray(parent.children) ? parent.children : []) {
      if (!child?.id) continue
      const schema = findBlockSchema(child.blockType, schemas)
      if (!schema) continue
      const summary =
        child.title ||
        child.text ||
        child.caption ||
        child.placeholder ||
        (child.body && getPlainTextFromLexical(child.body)) ||
        child.blockName ||
        ''
      const title = String(summary)
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]/g, ' ')
        .slice(0, 48)
      const fields = flattenUnsteadyFields(schema.fields).filter(
        (f) =>
          !pinned.has(child.blockName + '.' + f.name) &&
          !isUnsteadyInternalField(f.name) &&
          !['blocks', 'ui', 'json'].includes(f.type),
      )
      if (fields.length)
        groups.push({
          block: child,
          schema: { ...schema, fields },
          label: context + schema.label + (title ? ' · ' + title : ''),
        })
      collect(child, child.blockType === 'sectionTabPanel' ? title + ' / ' : context)
    }
  }
  collect(section)
  if (!groups.length && !controls.length) return null
  return (
    <section className={styles.layerGroup} aria-label="Section controls">
      {Array.isArray(section.facts) && section.facts.length > 0 && (
        <>
          <h3>Shared page values</h3>
          <p>Change a value here to update every use on this page.</p>
          {section.facts.map((item, i) => (
            <label key={item.id ?? i} className={styles.pageField}>
              {item.label}
              <input
                value={String(item.value ?? '')}
                maxLength={500}
                onChange={(e) =>
                  onFieldChange(
                    String(section.id),
                    'facts',
                    (section.facts as BlockRecord[]).map((row, j) =>
                      j === i ? { ...row, value: e.target.value } : row,
                    ),
                  )
                }
              />
            </label>
          ))}
        </>
      )}
      {controls.length > 0 && <h3>Section controls</h3>}
      {controls.map((control) => {
        let resolved: ResolvedControl
        try {
          resolved = resolveSectionControl(section, control, schemas)
        } catch {
          return (
            <p key={control.label} className={styles.emptyState}>
              {control.label} is unavailable in this section.
            </p>
          )
        }
        if (resolved.kind === 'style') {
          const { target, value } = resolved
          return (
            <label key={control.label} className={styles.pageField}>
              {control.label}
              <input
                key={value ?? ''}
                defaultValue={value ?? ''}
                maxLength={120}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
                onBlur={(event) => {
                  const next = event.currentTarget.value.trim()
                  if (next && next !== value) onStyleChange(target, next)
                  event.currentTarget.value = value ?? ''
                }}
              />
            </label>
          )
        }
        const { block, field, schema, projectedRows } = resolved
        if (block.id == null) return null
        const id = String(block.id)
        return (
          <LiveEmailFields
            key={control.label}
            schema={{ ...schema, fields: [{ ...field, label: control.label }] }}
            value={block}
            lexicalBlockSchemas={lexicalBlockSchemas}
            hideRootArrayActions={projectedRows}
            onChange={(next) => onFieldChange(id, field.name, next[field.name])}
            onArrayAction={(action) => onArrayAction(id, action)}
          />
        )
      })}
      {groups.length > 0 && (
        <>
          <h3>Section content</h3>
          {groups.length > 4 && (
            <label className={styles.pageField}>
              Find a field
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by text or field"
              />
            </label>
          )}
          {groups
            .filter((g) =>
              [g.label, ...g.schema.fields.map((f) => f.label)]
                .join(' ')
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
            )
            .map(({ block, schema, label }) => (
              <details
                onToggle={(event) => {
                  const open = event.currentTarget.open
                  setExpanded((prev) => {
                    const next = new Set(prev)
                    if (open) next.add(String(block.id))
                    else next.delete(String(block.id))
                    return next
                  })
                }}
                key={String(block.id)}
                style={{ borderTop: '1px solid #94a3b855', paddingBlock: 8 }}
              >
                <summary style={{ cursor: 'pointer', overflowWrap: 'anywhere', fontWeight: 600 }}>
                  {label}
                </summary>
                {expanded.has(String(block.id)) && (
                  <LiveEmailFields
                    schema={schema}
                    value={block}
                    lexicalBlockSchemas={lexicalBlockSchemas}
                    onChange={(next) => {
                      for (const f of schema.fields)
                        if (next[f.name] !== block[f.name])
                          onFieldChange(String(block.id), f.name, next[f.name])
                    }}
                    onArrayAction={(action) => onArrayAction(String(block.id), action)}
                  />
                )}
              </details>
            ))}
        </>
      )}
    </section>
  )
}
