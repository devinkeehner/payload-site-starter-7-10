import type { UnsteadyAgentBinding } from '@/lib/live-editor/siteTools'
import { captureDesignSite } from './designChatSiteCapture'
import { designDiagnostics } from './previewNavigation'
import { getLiveEmailCanvasMount } from './LiveEmailViewport'

type Metric = { id: string; width: number; height: number; overflow: boolean }
export function compareFields(editor: Metric[], site: Metric[]) {
  const byId = new Map(site.map((field) => [field.id, field]))
  return editor.flatMap((field) => {
    const other = byId.get(field.id)
    if (!other) return []
    const ratio = (field.height + 1) / (other.height + 1)
    if (
      field.width > 0 &&
      other.width > 0 &&
      !field.overflow &&
      !other.overflow &&
      ratio < 2 &&
      ratio > 0.5
    )
      return []
    return [
      {
        id: field.id,
        editor: [field.width, field.height],
        site: [other.width, other.height],
        overflow: field.overflow || other.overflow,
      },
    ]
  })
}
export async function reviewLayout(
  container: HTMLElement | null,
  apiURL: string,
  binding: UnsteadyAgentBinding,
  viewport: string,
  signal: AbortSignal,
  reference?: string,
) {
  const canvas = designDiagnostics(container)
  const { info, screenshot } = await captureDesignSite({
    apiURL,
    binding,
    signal,
    call: { id: '', name: 'layout', arguments: { viewport } },
  })
  const site = info as { fields?: Metric[]; viewport: { width: number }; overflow: boolean }
  const issues = compareFields(
    canvas.blocks.flatMap((b) => (b.id ? [{ ...b, id: b.id }] : [])),
    site.fields || [],
  )
  const frame = container?.querySelector<HTMLIFrameElement>('iframe[data-unsteady-viewport]')
  const mount = frame && getLiveEmailCanvasMount(frame)
  const fixes = issues
    .flatMap((issue) => {
      const el = mount?.querySelector<HTMLElement>(
        '[data-unsteady-block="' + CSS.escape(issue.id) + '"]',
      )
      const owner = el?.parentElement?.closest<HTMLElement>(
        '[data-unsteady-block-type="composableSection"]',
      )
      const field = el?.parentElement?.dataset.designName
      if (!field || !owner || issue.editor[0] !== 0 || !issue.site[0]) return []
      return [
        {
          type: 'edit_design_styles',
          blockId: owner.dataset.unsteadyBlock,
          edits: [
            { target: { field }, style: { width: '100%', minWidth: '0px', maxWidth: '100%' } },
          ],
        },
      ]
    })
    .slice(0, 24)
  let visual
  if (reference) {
    const response = await fetch(apiURL + '/resources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'live_editor_compare_reference',
        args: { url: reference, viewport, screenshot },
      }),
      signal,
    })
    visual = response.ok
      ? await response.json()
      : { error: 'Reference unavailable. Check capture configuration.' }
  }
  return {
    canvasWidth: canvas.width,
    siteWidth: site.viewport.width,
    siteOverflow: site.overflow,
    measured: site.fields?.length || 0,
    issues: issues.slice(0, 60),
    fixes,
    visual,
  }
}
