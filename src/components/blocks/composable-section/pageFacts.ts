type Row = Record<string, unknown>
export function readPageFacts(layout: unknown) {
  const facts = new Map<string, string>()
  if (Array.isArray(layout))
    for (const section of layout) {
      if (section?.blockType !== 'composableSection' || !Array.isArray(section.facts)) continue
      for (const fact of section.facts) {
        if (
          typeof fact?.keyName === 'string' &&
          typeof fact.value === 'string' &&
          !facts.has(fact.keyName)
        )
          facts.set(fact.keyName, fact.value)
      }
    }
  return facts
}

// Only substitute authored text, never URLs, CSS, form IDs, expressions or HTML.
export function withFacts(block: Row, facts: Map<string, string>): Row {
  if (!facts.size) return block
  const result = { ...block }
  for (const key of [
    'text',
    'title',
    'value',
    'caption',
    'summary',
    'headline',
    'attribution',
    'date',
    'label',
    'detail',
    'complete',
    'deadline',
    'prefix',
    'suffix',
  ]) {
    const raw = block[key]
    if (typeof raw === 'string' && raw.includes('{{'))
      result[key] = raw.replace(
        /\{\{page\.([\w-]{1,64})\}\}/g,
        (full, name) => facts.get(name) ?? full,
      )
  }
  for (const key of ['children', 'items']) {
    const rows = block[key]
    if (Array.isArray(rows))
      result[key] = rows.map((row) =>
        row && typeof row === 'object' ? withFacts(row, facts) : row,
      )
  }
  if (block.blockType === 'sectionText' && block.body && typeof block.body === 'object')
    result.body = withFacts(block.body as Row, facts)
  if (block.root && typeof block.root === 'object')
    result.root = withFacts(block.root as Row, facts)
  return result
}
