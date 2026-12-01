import type { RunItem } from '@openai/agents'

export function publicWebURL(value: string) {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url
  } catch { return null }
}

export function citeWebAnswer(answer: string, items: RunItem[]) {
  const urls: string[] = []
  const insertions = new Map<number, Set<number>>()
  for (const item of items) {
    if (item.type !== 'message_output_item') continue
    for (const part of item.rawItem.content) {
      if (part.type !== 'output_text' || !Array.isArray(part.providerData?.annotations)) continue
      const offset = answer.lastIndexOf(part.text)
      if (offset < 0) continue
      for (const note of part.providerData.annotations) {
        if (note?.type !== 'url_citation' || typeof note.url !== 'string' || !Number.isInteger(note.end_index) ||
            note.end_index < 1 || note.end_index > part.text.length) continue
        const url = publicWebURL(note.url)?.href.replace(/[()]/g, encodeURIComponent)
        if (!url) continue
        let index = urls.indexOf(url)
        if (index === -1) {
          if (urls.length >= 12) continue
          index = urls.push(url) - 1
        }
        const end = offset + note.end_index
        const at = insertions.get(end) ?? new Set<number>()
        at.add(index)
        insertions.set(end, at)
      }
    }
  }
  for (const [end, indices] of [...insertions].sort(([a], [b]) => b - a)) {
    const links = [...indices].map(index => `[${index + 1}](${urls[index]})`).join(' ')
    answer = answer.slice(0, end) + ' ' + links + answer.slice(end)
  }
  return { answer, urls }
}
