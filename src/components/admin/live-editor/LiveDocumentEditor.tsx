'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { ArrowLeft, Check, ChevronDown, ChevronRight, ChevronUp, Copy, ExternalLink, GripHorizontal, Layers, LayoutTemplate, LocateFixed, Monitor, Moon, Move, PanelLeft, Plus, Redo2, Search, Settings2, Smartphone, Sparkles, Sun, Trash2, Undo2, X } from 'lucide-react'
import type { PuckBlockSchema } from '@/lib/puck/types'
import { applyTextAction, captureTextAddress, type FieldAddress, type TextAction } from '@/lib/live-editor/textFields'
import { applyUnsteadyTextAction } from '@/lib/live-editor/text'
import { getPlainTextFromLexical } from '@/lib/live-editor/lexical'
import { buildPageSection, collectSectionSchemas, editDesignStyles, PAGE_SECTION, PAGE_SECTION_STARTERS, reorderDesignNode } from '@/lib/live-editor/pageSections'
import type { DesignNode } from '@/components/blocks/composable-section/DesignedSection'
import { usePageSectionLibrary } from './usePageSectionLibrary'
import { cloneUnsteadyRow, createUnsteadyBlock } from '@/lib/live-editor/catalog'
import { getEditorPaletteGroups } from './emailBlockPalette'
import { duplicateBlock, editOwnedArray, ensureDocumentIds, findBlock, findBlockSchema, getBlock, getSlot, getSlots, insertBlock, isBoundDesignField, moveBlock, removeBlock, ROOT_SLOT, updateBlock, type BlockRecord, type PageDocument, type SlotAddress } from '@/lib/live-editor/document'
import { getFormSettingsSchema, liveEditorVariants, type LiveEditorKind } from './editorVariants'
import { LiveEmailBlockRenderer } from './LiveEmailBlockRenderer'
import { LiveEmailInlineText } from './LiveEmailInlineText'
import { LiveEmailFields } from './LiveEmailFields'
import {readPageFacts,withFacts} from '@/components/blocks/composable-section/pageFacts'
import {reviewLayout} from './layoutReview'
import { designDiagnostics } from './previewNavigation'
import { LiveSectionControls } from './LiveSectionControls'
import { designSlotId, findUnsteadyCanvasElement, useUnsteadyDrag, type DesignPosition, type DragItem, type DropTarget } from './useUnsteadyDrag'
import { useUnsteadyHistory } from './useUnsteadyHistory'
import { useUnsteadyAgentTools, type UnsteadyAgentBinding } from './useUnsteadyAgentTools'
import { LivePageDesignChat } from './LivePageDesignChat'
import { usePageDesignChat } from './usePageDesignChat'
import { captureDesignCanvas } from './designChatCanvas'
import { stageSitePreview } from './designChatSiteCapture'
import { useLiveEmailMedia } from './useLiveEmailMedia'
import { LiveEmailViewport } from './LiveEmailViewport'
import { readUnsteadyPreview, scrollUnsteadyPreview } from './previewNavigation'
import { LiveEmailPanelResize } from './LiveEmailPanelResize'
import { LiveEmailResourceContext, liveEmailOptionsURL } from './LiveEmailResourceContext'
import { LiveEmailMoveMenu } from './LiveEmailMoveMenu'
import styles from './live-editor.module.css'

type LiveDocumentEditorProps = {
  initialPage: PageDocument
  schemas: PuckBlockSchema[]
  apiURL: string
  kind?: LiveEditorKind
  advancedURL?: string
  onCreatePost?: () => Promise<string>
  tenantName?: string
  onSave: (document: PageDocument) => Promise<void | ((snapshot: PageDocument) => PageDocument)>
  onPreview?: (document: PageDocument) => void | Promise<void>
  previewURL: string | null
  backToPayloadURL?: string
  nextStage?: { label: string; url: string }
  focusBlock?: string
  focusField?: string
}

function textLabel(block: Record<string, unknown>, schema?: PuckBlockSchema) {
  const detail = [block.heading, block.title, block.blockName, block.label, typeof block.text === 'string' ? block.text : '', getPlainTextFromLexical(block.text), getPlainTextFromLexical(block.richText)].find(value => typeof value === 'string' && value.trim())
  return typeof detail === 'string' ? detail.length > 72 ? `${detail.slice(0, 69)}…` : detail : schema?.label || String(block.blockType || 'Block')
}

function designGroupLabel(node: DesignNode, fields: BlockRecord[]): string | undefined {
  if (node.field) {
    const heading = fields.find(field => field.blockName === node.field && field.blockType === 'sectionHeading')
    return heading && (typeof heading.text === 'string' && heading.text.trim() ? heading.text : textLabel(heading))
  }
  for (const child of node.children ?? []) {
    const label = designGroupLabel(child, fields)
    if (label) return label
  }
}

export function LiveDocumentEditor({ initialPage, schemas, onSave, onPreview, previewURL, backToPayloadURL, nextStage, apiURL, kind = 'email', advancedURL, onCreatePost, tenantName, focusBlock, focusField }: LiveDocumentEditorProps) {
  const variant = liveEditorVariants[kind]
  const { storageLabel } = variant
  const lexicalBlockSchemas = useMemo<PuckBlockSchema[]>(() => [], [])
  const [initialized] = useState(() => ensureDocumentIds(initialPage, { schemas }))
  const history = useUnsteadyHistory(initialized)
  const { commit, reconcile, undo, redo, getCurrent } = history
  const page = history.value
  const serialized = useMemo(() => JSON.stringify(page), [page])
  const [selected, setSelected] = useState<string | null>(() => focusBlock && findBlock(initialized, focusBlock, { schemas }) ? focusBlock : null)
  const [activeText, setActiveText] = useState<string | null>(null)
  const [panel, setPanel] = useState<'blocks' | 'rows' | 'layers' | 'fields' | 'page' | 'design'>(() => selected ? 'fields' : 'blocks')
  const [panelOpen, setPanelOpen] = useState(() => Boolean(selected) || !window.matchMedia('(max-width: 650px)').matches)
  const [query, setQuery] = useState('')
  const [library, setLibrary] = useState(kind === 'page' ? 'Sections' : 'All')
  const pageLibrary = usePageSectionLibrary(kind === 'page' ? apiURL : undefined)
  const [sectionName, setSectionName] = useState('')
  const [savingSection, setSavingSection] = useState(false)
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [width, setWidth] = useState<'desktop' | 'mobile'>('desktop')
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(() => JSON.stringify(page))
  const savedDocument = useRef(saved)
  const [saving, setSaving] = useState(false)
  const [creatingPost, setCreatingPost] = useState(false)
  const [copied, setCopied] = useState(false)
  const savingRef = useRef(false)
  const [moveMenu, setMoveMenu] = useState<string | null>(null)
  const [insertTarget, setInsertTarget] = useState<SlotAddress>(ROOT_SLOT)
  const scroller = useRef<HTMLDivElement>(null)
  const workspace = useRef<HTMLDivElement>(null)
  const { slots, dropCache } = useMemo(() => ({ slots: getSlots(page, { schemas }), dropCache: new Map<string, boolean>() }), [page, schemas])
  const facts=useMemo(()=>readPageFacts(page.layout),[page.layout])
  const resolveMedia = useLiveEmailMedia(apiURL, slots, schemas)
  const currentBlock = selected ? findBlock(page, selected, { schemas }) : undefined
  const currentSchema = findBlockSchema(currentBlock?.blockType, schemas)
  const currentSlot = selected ? slots.find(slot => slot.items.some(item => String(item.id) === selected)) : undefined
  const currentSlotOwner = currentSlot && currentSlot.ownerId !== ROOT_SLOT.ownerId
    ? findBlock(page, currentSlot.ownerId, { schemas })
    : undefined
  const designedFieldLabel = currentSlotOwner?.design != null && typeof currentBlock?.blockName === 'string' ? currentBlock.blockName : undefined
  const inspectorSchema = kind === 'form' && currentSchema ? {
    ...currentSchema,
    fields: currentSchema.fields.filter(field => field.type !== 'blocks' && (field.name !== 'width' || currentSlot?.path === 'layout')),
  } : currentSchema?.slug === PAGE_SECTION ? {
    ...currentSchema, fields: currentSchema.fields.filter(field => !['design', 'inspector'].includes(field.name)),
  } : currentSchema
  const dirty = serialized !== saved
  const gridSchema = schemas.find(schema => schema.slug === 'emailGrid')
  const rowLayouts = gridSchema?.fields.find(field => field.name === 'layout')?.options || []

  useEffect(() => {
    if (!focusBlock || !focusField) return
    const inspector = workspace.current?.querySelector('[data-live-editor-inspector]')
    const field = Array.from(inspector?.querySelectorAll<HTMLElement>('[data-live-editor-field-path]') || [])
      .find(element => element.dataset.liveEditorFieldPath === focusField)
    if (!field) return
    for (let parent: HTMLElement | null = field; parent && parent !== inspector; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true
    }
    field.scrollIntoView({ block: 'nearest' })
    field.querySelector<HTMLElement>('input, textarea, select, [contenteditable], button')?.focus({ preventScroll: true })
  }, [focusBlock, focusField])

  const announce = useCallback((message: string) => { setError(''); setAnnouncement(message) }, [])
  useEffect(() => {
    if (!announcement) return
    const timeout = window.setTimeout(() => setAnnouncement(''), 4000)
    return () => window.clearTimeout(timeout)
  }, [announcement])
  const attempt = useCallback((operation: () => void) => {
    try { operation(); setError('') } catch (reason) { setError(reason instanceof Error ? reason.message : 'That change could not be completed.') }
  }, [])
  const selectBlock = useCallback((id: string, openFields = true) => {
    setSelected(id); setActiveText(null); setMoveMenu(null)
    if (openFields) { setPanel('fields'); setPanelOpen(true) }
  }, [])
  const move = useCallback((id: string, target: DropTarget) => {
    const slot = getSlots(getCurrent().document, { schemas }).find(item => item.id === target.slotId)
    if (!slot) throw new Error('The destination changed. Choose it again.')
    const before = slot.items[target.index]?.id
    const result = moveBlock(getCurrent().document, id, slot.address, before == null ? null : before, { schemas })
    commit(result.document)
    setSelected(String(result.selectedId || id)); setActiveText(null); setMoveMenu(null)
    announce(`Moved to ${slot.label}.`)
  }, [schemas, commit, announce, getCurrent])
  const moveDesign = (item: Extract<DragItem, { kind: 'design' }>, to: number) => {
    const current = getCurrent()
    if (item.revision !== current.revision) throw new Error('The design changed. Start the move again.')
    const result = reorderDesignNode(current.document, item.sectionId, item.path.slice(0, -1), item.path.at(-1)!, to, schemas)
    if (result.document === current.document) return
    commit(result.document)
    setActiveText(null)
    setMoveMenu(null)
    setSelected(item.fieldId ?? item.sectionId)
    announce(`Moved ${item.label}. Undo restores the previous order.`)
  }
  const handleDesignKey = (event: ReactKeyboardEvent<HTMLButtonElement>, item: Extract<DragItem, { kind: 'design' }>) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    const from = item.path.at(-1)!
    const to = from + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1)
    if (to >= 0 && to < item.siblingCount) attempt(() => { measure(); moveDesign(item, to) })
  }
  const add = useCallback((type: string, address: SlotAddress, index?: number, layout?: string) => {
    const schema = findBlockSchema(type, schemas)
    if (!schema) return
    const slot = getSlot(getCurrent().document, address, { schemas })
    const before = index === undefined ? null : slot.items[index]?.id ?? null
    const block = createUnsteadyBlock(schema)
    if (layout) block.layout = layout
    const result = insertBlock(getCurrent().document, address, block, before, { schemas })
    commit(result.document)
    setSelected(String(result.selectedId)); setActiveText(null)
    announce(`Added ${schema.label}.`)
  }, [schemas, commit, announce, getCurrent])
  const addSection = (section: BlockRecord, label: string) => attempt(() => {
    const schema = findBlockSchema(PAGE_SECTION, schemas)
    if (!schema) throw new Error('Sections are unavailable on this page.')
    measure()
    const copy = cloneUnsteadyRow(schema.fields, section)
    const result = insertBlock(getCurrent().document, ROOT_SLOT, copy, null, { schemas })
    commit(result.document)
    selectBlock(String(result.selectedId))
    announce(`Added ${label}.`)
  })

  const canDrop = useCallback((item: DragItem, target: DropTarget) => {
    if (item.kind === 'design') return item.revision === getCurrent().revision && target.slotId === designSlotId(item.sectionId, item.path.slice(0, -1))
    const cacheKey = JSON.stringify([item, target])
    if (dropCache.has(cacheKey)) return dropCache.get(cacheKey)!
    const slot = slots.find(candidate => candidate.id === target.slotId)
    if (!slot || slot.active === false) return false
    const type = item.kind === 'palette' ? item.type : String(findBlock(getCurrent().document, item.id, { schemas })?.blockType || '')
    if ((type === 'emailGrid' || type === 'postGrid') && slot.address.ownerId !== ROOT_SLOT.ownerId) return false
    if (slot.allowedSlugs && !slot.allowedSlugs.includes(type)) return false
    if (slot.capacity != null && slot.items.length >= slot.capacity &&
      !(item.kind === 'block' && slot.items.some(block => String(block.id) === item.id))) return false
    if (item.kind === 'block') {
      try { moveBlock(getCurrent().document, item.id, slot.address, slot.items[target.index]?.id ?? null, { schemas }); dropCache.set(cacheKey, true); return true } catch { dropCache.set(cacheKey, false); return false }
    }
    return true
  }, [schemas, slots, dropCache, getCurrent])
  const { drag, start, measure, skipClick } = useUnsteadyDrag({
    canDrop, onDrop: (item, target) => attempt(() => {
      if (item.kind === 'design') moveDesign(item, target.index > item.path.at(-1)! ? target.index - 1 : target.index)
      else if (item.kind === 'block') move(item.id, target)
      else {
        const slot = slots.find(candidate => candidate.id === target.slotId)
        if (slot) add(item.type, slot.address, target.index, item.layout)
      }
    }), onCancel: () => announce('Move cancelled.'), scroller, revision: history.revision,
  })

  const agentBinding: UnsteadyAgentBinding = {
    ...(kind === 'page' ? {
      review: (viewport,signal,reference)=>reviewLayout(scroller.current,apiURL,agentBinding,viewport,signal,reference),
      diagnostics:()=>designDiagnostics(scroller.current),
      resource: async (name,args,signal)=>{
        if(name==='live_editor_upload_image'){
          const {dataURL,alt}=args as {dataURL:string;alt:string}
          if(typeof dataURL!=='string'||dataURL.length>14000000||typeof alt!=='string'||!alt.trim()||alt.length>500)throw new Error('Use a small image and descriptive alt text.')
          const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(dataURL)
          if(!match)throw new Error('Expected a PNG, JPEG or WebP data URL.')
          const bytes=Uint8Array.from(atob(match[2]!),c=>c.charCodeAt(0))
          const form=new FormData()
          form.set('file',new Blob([bytes],{type:'image/'+match[1]}),'design-'+crypto.randomUUID()+'.'+match[1])
          form.set('alt',alt.trim())
          const response=await fetch(apiURL+'/media',{method:'POST',body:form,signal})
          const result=await response.json()
          if(!response.ok||!result.resource?.id)throw new Error(result.error||'Upload failed.')
          return {mediaId:result.resource.id}
        }
        const res=await fetch(apiURL+'/resources',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,args}),signal})
        const data=await res.json()
        if(!res.ok) throw new Error(data.error||'Could not access the site library.')
        if(name==='live_editor_edit_form')window.dispatchEvent(new Event('live-form-updated'))
        return data
      },
      sections: { save: pageLibrary.save },
      stageSitePreview: (state, signal) => stageSitePreview(apiURL, state, signal),
      searchMedia: async (mediaKind, query) => {
        const params = new URLSearchParams({ collection: 'media', kind: mediaKind, query })
        const response = await fetch(liveEmailOptionsURL(apiURL, params), { credentials: 'same-origin' })
        if (!response.ok) throw new Error('Unable to read this site’s media library.')
        const { options } = await response.json() as { options: Array<{
          value: string; label: string; resource: { filename?: string; mimeType?: string; width?: number; height?: number }
        }> }
        return { items: options.slice(0, 20).map(({ value, label, resource }) => ({
          id: value, label, filename: resource.filename, mimeType: resource.mimeType,
          width: resource.width, height: resource.height,
        })) }
      },
    } : {}),
    getState: () => ({ ...getCurrent(), schemas }),
    commit: result => {
      setActiveText(null); measure(); commit(result.document)
      setSelected(result.selectedId == null ? null : String(result.selectedId))
      announce('Draft updated. Undo restores the previous version.')
    },
    undo: () => { setActiveText(null); measure(); undo() },
    redo: () => { setActiveText(null); measure(); redo() },
    preview: { read: () => readUnsteadyPreview(scroller.current), scroll: target => scrollUnsteadyPreview(scroller.current, target) },
  }
  const agentTools = useUnsteadyAgentTools(agentBinding)
  const designChat = usePageDesignChat({
    apiURL, enabled: kind === 'page' && panel === 'design' && panelOpen, binding: agentBinding, selectedId: selected,
    showEdit: async (id, signal) => {
      if (!id) return
      await new Promise<void>(resolve => {
        const fallback = setTimeout(resolve, 180)
        requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(fallback); resolve() }))
      })
      if (signal.aborted) return
      const block = findUnsteadyCanvasElement(scroller.current, `[data-unsteady-block="${CSS.escape(id)}"]`)
      if (!block) return
      try { scrollUnsteadyPreview(scroller.current, { blockId: id }) } catch { /* Still highlight a visible block. */ }
      const border = 'inset 0 0 0 3px #8b5cf6'
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      block.animate(reducedMotion ? [{ boxShadow: border }, { boxShadow: border }] : [
        { boxShadow: 'inset 0 0 0 0 transparent' },
        { boxShadow: border, offset: 0.25 }, { boxShadow: border, offset: 0.8 },
        { boxShadow: 'inset 0 0 0 0 transparent' },
      ], { duration: 410, easing: 'ease-out' })
      const section = block.closest('[data-unsteady-block-type="composableSection"]') ?? block
      return { label: block.getAttribute('aria-label')?.split(': ').at(-1), heading: section.querySelector('h1,h2,h3,h4')?.textContent?.trim().slice(0,180) }
    },
    capture: (input, signal) => captureDesignCanvas({ container: scroller.current, input, setWidth, readRevision: () => getCurrent().revision, signal }),
  })

  const save = useCallback(async () => {
    if (savingRef.current) return false
    savingRef.current = true
    setSaving(true); setError('')
    const snapshot = getCurrent().document
    try {
      const normalize = await onSave(snapshot)
      if (normalize) reconcile(normalize)
      savedDocument.current = JSON.stringify(normalize ? normalize(snapshot) : snapshot)
      setSaved(savedDocument.current)
      announce(`${kind === 'form' ? 'Form' : storageLabel} saved.`)
      return true
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save. Your changes remain here.'); return false }
    finally { savingRef.current = false; setSaving(false) }
  }, [onSave, announce, kind, storageLabel, getCurrent, reconcile])
  const saveForNavigation = async () => {
    const revision = getCurrent().revision
    if (!await save()) return false
    if (getCurrent().revision !== revision) { setError('The document changed while it was saving. Save once more before continuing.'); return false }
    return true
  }

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') { setActiveText(null); setMoveMenu(null); return }
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.key.toLowerCase() === 's') { event.preventDefault(); void save() }
      const target = event.target as HTMLElement
      if (target.closest('input,textarea,[contenteditable="true"]')) return
      if (['z', 'y'].includes(event.key.toLowerCase())) {
        event.preventDefault(); setActiveText(null); measure()
        if (event.shiftKey || event.key.toLowerCase() === 'y') redo(); else undo()
      }
    }
    document.addEventListener('keydown', keyboard)
    return () => document.removeEventListener('keydown', keyboard)
  }, [save, undo, redo, measure])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { if (JSON.stringify(getCurrent().document) !== savedDocument.current) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, getCurrent])
  useEffect(() => {
    if (selected && !findBlock(page, selected, { schemas })) { setSelected(null); setActiveText(null) }
  }, [page, selected, schemas])

  const updateText = (id: string, address: FieldAddress, storage: 'plain' | 'companion' | 'native', action: TextAction) => attempt(() => {
    const block = getBlock(getCurrent().document, id, { schemas })
    if (!block) return
    const updated = storage === 'plain' ? applyTextAction(block, address, 'companion', action) : applyUnsteadyTextAction(block, address, storage, action)
    const result = updateBlock(getCurrent().document, id, updated, { schemas })
    history.commit(result.document, `${id}:${JSON.stringify(address)}`)
  })
  const chooseInsertion = (address: SlotAddress) => {
    if (kind === 'page') setLibrary(address.ownerId === ROOT_SLOT.ownerId ? 'Sections' : 'Elements')
    if (kind !== 'page') setLibrary('All')
    setInsertTarget(address)
    setQuery('')
    setPanel('blocks')
    setPanelOpen(true)
    setActiveText(null)
  }
  const renderSlot = (address: SlotAddress, grid = false): ReactNode => {
    const slot = slots.find(item => String(item.ownerId) === String(address.ownerId) && item.path === address.path)
    if (!slot) return null
    const targeted = drag?.target?.slotId === slot.id
    return <div className={styles.zone} data-unsteady-zone={slot.id} data-unsteady-grid={grid || undefined} role="group" aria-label={slot.label} data-root={address.path === 'layout' || undefined} data-drop-active={targeted || undefined} key={slot.id}>
      {address.path !== 'layout' && <div className={styles.zoneCaption} data-design-chat-chrome>{slot.label}</div>}
      {kind === 'post' && address.path === 'layout' && !slot.items.length &&
        <p className={styles.emptyState}>This post uses its rich-text body while the layout is empty. Add a Post Body block to include it in a custom layout.</p>}
      {slot.items.map((block, index) => <div key={String(block.id)} data-unsteady-drop-item>
        {targeted && drag.target?.index === index && <div className={styles.dropIndicator}>Drop here</div>}
        {renderBlock(block)}
      </div>)}
      {targeted && drag.target?.index === slot.items.length && <div className={styles.dropIndicator}>Drop here</div>}
      {(slot.capacity == null || slot.items.length < slot.capacity) && <button type="button" data-design-chat-chrome className={styles.addToZone} onClick={event => { event.stopPropagation(); chooseInsertion(slot.address) }} aria-label={`Add to ${slot.label}`}><Plus size={14} />{slot.items.length ? 'Add' : address.path === 'layout' ? kind === 'form' ? 'Add your first field' : `Add your first ${kind} block` : kind === 'form' ? 'Add or drop a field' : `Add or drop a ${kind} block`}</button>}
    </div>
  }
  const renderBlock = (block: Record<string, unknown>, designPosition?: DesignPosition): ReactNode => {
    const id = String(block.id)
    const schema = findBlockSchema(block.blockType, schemas)
    const label = textLabel(block, schema)
    const source = slots.find(slot => slot.items.some(item => String(item.id) === id))
    const sourceIndex = source?.items.findIndex(item => String(item.id) === id) ?? -1
    const designItem = designPosition && { kind: 'design' as const, ...designPosition, label, revision: history.revision, fieldId: id }
    return <article className={styles.block} data-unsteady-block={id} data-unsteady-block-type={String(block.blockType)} data-testid={`block-${id}`} aria-label={`${schema?.label || block.blockType}: ${label}`} tabIndex={0} data-selected={selected === id || undefined} data-drag-source={(drag?.item.kind === 'block' && drag.item.id === id || drag?.item.kind === 'design' && drag.item.fieldId === id) || undefined}
      onKeyDown={event => { if (event.target === event.currentTarget && event.key === 'Enter') { event.preventDefault(); selectBlock(id) } }}
      onPointerDown={event => {
        if (event.button !== 0 || (event.target as Element).closest('button, [role="dialog"]')) return
        event.stopPropagation()
        selectBlock(id, panel !== 'design')
      }}>
      <div className={styles.blockTools} data-design-chat-chrome onClick={event => event.stopPropagation()}>
        {designItem ? designItem.siblingCount > 1 && <button type="button" className={styles.moveHandle} aria-label={`Move ${label}`} aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" title="Drag or use arrow keys to reorder within this container"
          onPointerDown={event => start(event, designItem)} onKeyDown={event => handleDesignKey(event, designItem)}><Move size={14} /><span>{schema?.label}</span></button>
        : <button type="button" className={styles.moveHandle} aria-label={`Move ${label}`} title="Drag to move; use arrow keys to reorder" onPointerDown={event => start(event, { kind: 'block', id, label })}
          aria-expanded={moveMenu === id} aria-controls={moveMenu === id ? `move-menu-${id}` : undefined} aria-haspopup="dialog" data-unsteady-move={id}
          onClick={() => { if (!skipClick()) { setActiveText(null); setSelected(id); setMoveMenu(moveMenu === id ? null : id) } }}
          onKeyDown={event => {
            const horizontal = event.currentTarget.closest('[data-unsteady-zone]')?.hasAttribute('data-unsteady-grid')
            if (!source || !['ArrowUp', 'ArrowDown', ...(horizontal ? ['ArrowLeft', 'ArrowRight'] : [])].includes(event.key)) return
            event.preventDefault(); measure()
            const index = ['ArrowUp', 'ArrowLeft'].includes(event.key) ? Math.max(0, sourceIndex - 1) : Math.min(source.items.length, sourceIndex + 2)
            attempt(() => move(id, { slotId: source.id, index }))
          }}><Move size={14} /><span>{schema?.label || block.blockType as string}</span></button>}
        <button type="button" aria-label={`Edit ${label}`} title="Edit block" onClick={() => selectBlock(id)}><Settings2 size={14} /></button>
        <button type="button" aria-label={`Duplicate ${label}`} title="Duplicate" disabled={source?.capacity != null && source.items.length >= source.capacity} onClick={() => attempt(() => {
          measure(); const result = duplicateBlock(getCurrent().document, id, { schemas }); history.commit(result.document); setSelected(String(result.selectedId)); announce('Block duplicated.')
        })}><Copy size={14} /></button>
        <button type="button" aria-label={`Remove ${label}`} title="Remove" onClick={() => attempt(() => {
          measure(); const result = removeBlock(getCurrent().document, id, { schemas }); history.commit(result.document); setSelected(result.selectedId == null ? null : String(result.selectedId)); setActiveText(null); announce('Block removed. Undo restores it.')
        })}><Trash2 size={14} /></button>
      </div>
      {moveMenu === id && <LiveEmailMoveMenu id={id} label={label} onClose={() => setMoveMenu(null)}>
        {slots.filter(slot => canDrop({ kind: 'block', id, label }, { slotId: slot.id, index: slot.items.length })).map(slot => <button key={slot.id} type="button" onClick={() => attempt(() => { measure(); move(id, { slotId: slot.id, index: slot.items.length }) })}><Move size={13} />{slot.label}</button>)}
      </LiveEmailMoveMenu>}
      <LiveEmailBlockRenderer block={kind==='page'&&block.blockType!==PAGE_SECTION?withFacts(block,facts):block} schemas={schemas} kind={kind} insideRow={source?.path !== ROOT_SLOT.path} resolveMedia={resolveMedia} postContent={page.content}
        renderDesignField={(field, _, path, siblingCount) => renderBlock(field, path && { sectionId: id, path, siblingCount: siblingCount ?? 1 })}
        designNodeControls={(node, path, siblingCount) => {
          const index = path.at(-1)
          const slotId = designSlotId(id, path)
          const parentId = designSlotId(id, path.slice(0, -1))
          const target = drag?.target?.slotId === parentId ? drag.target.index : null
          const item = !node.field && index !== undefined && siblingCount > 1 ? {
            kind: 'design' as const, sectionId: id, path, siblingCount, revision: history.revision,
            label: designGroupLabel(node, block.children as BlockRecord[]) ?? `Group ${index + 1}`,
          } : null
          return {
            attributes: {
              'data-unsteady-zone': node.children && slotId,
              'data-unsteady-grid': Boolean(node.style?.gridTemplateColumns || (node.style?.display === 'flex' && (!node.style.flexDirection || node.style.flexDirection === 'row'))) || undefined,
              'data-design-drop-length': node.children?.length,
              'data-unsteady-drop-item': index !== undefined || undefined,
              'data-design-drop-index': index,
              'data-design-drop': index === undefined ? undefined : target === index ? 'before' : index === siblingCount - 1 && target === siblingCount ? 'after' : undefined,
              'data-design-group': item ? item.label : undefined,
            },
            handle: item && <button type="button" className={`${styles.moveHandle} ${styles.designGroupHandle}`} data-design-chat-chrome aria-label={`Move group: ${item.label}`} aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" title="Drag or use arrow keys to reorder this group"
              onPointerDown={event => start(event, item)} onKeyDown={event => handleDesignKey(event, item)}><GripHorizontal size={16} /></button>,
          }
        }}
        renderSlot={(ownerId, slotName) => renderSlot({ ownerId, path: slotName },
          kind === 'page' && (block.blockType === 'sectionGrid' || block.blockType === 'sectionColumns') && block.variant !== 'stacked')}
        renderText={(owner, field, path, storage, fieldLabel) => {
          const address = captureTextAddress(block, path)
          const key = `${id}:${JSON.stringify(address)}`
          const sourceBlock=currentSlotOwner&&String(currentBlock?.id)===id?currentBlock:source?.items.find(item=>String(item.id)===id)
          const raw=sourceBlock?.[field]
          const bound=kind==='page'&&raw!==undefined&&JSON.stringify(raw).includes('{{')
          return <LiveEmailInlineText key={key} owner={bound&&activeText===key&&sourceBlock?sourceBlock:owner} field={field} path={path} blockType={String(block.blockType)} label={fieldLabel || field} storage={storage}
            active={activeText === key} onActivate={() => { setActiveText(key); setSelected(id); setMoveMenu(null) }}
            onAction={action => updateText(id, address, storage, action)} toolbarTarget={toolbarTarget} lexicalBlockSchemas={lexicalBlockSchemas} />
        }} />
    </article>
  }

  const selectedSlot = useMemo(() => {
    try { return getSlot(page, insertTarget, { schemas }) } catch { return undefined }
  }, [page, insertTarget, schemas])
  const isLegacyRow = kind === 'post' && selectedSlot?.allowedSlugs?.some(slug => slug.startsWith('post')) && selectedSlot.address.ownerId !== ROOT_SLOT.ownerId
  const pageGroups = kind === 'page' ? [
    { label: 'Sections', tab: 'Sections', blocks: schemas.filter(schema => schema.slug === PAGE_SECTION).map(schema => ({ schema, label: 'Blank section', Icon: LayoutTemplate })) },
    { label: 'Elements', tab: 'Elements', blocks: collectSectionSchemas(schemas).filter(schema => schema.slug !== PAGE_SECTION).map(schema => ({ schema, label: schema.label, Icon: Plus })) },
    { label: 'Existing blocks', tab: 'Existing blocks', blocks: schemas.filter(schema => schema.slug !== PAGE_SECTION).map(schema => ({ schema, label: schema.label, Icon: LayoutTemplate })) },
  ] : []
  const groups = kind === 'page' ? pageGroups : getEditorPaletteGroups(schemas.filter(schema => !schema.slug.startsWith('post') || schema.slug === 'postBody' ||
    (isLegacyRow && selectedSlot?.allowedSlugs?.includes(schema.slug))), kind)
  const search = query.trim().toLowerCase()
  const visibleGroups = groups
    .filter(group => search || library === 'All' || group.tab === library)
    .map(group => ({ ...group, blocks: group.blocks.filter(({ schema, label }) =>
      `${label} ${schema.label} ${schema.slug} ${group.label}`.toLowerCase().includes(search) && (kind !== 'page' || group.tab !== 'Elements' || selectedSlot?.allowedSlugs?.includes(schema.slug)),
    ) }))
    .filter(group => group.blocks.length)

  return <LiveEmailResourceContext.Provider value={{ apiURL }}><div className={styles.editor} data-unsteady-theme={theme} data-theme={theme} data-live-editor-site-tools={agentTools.status}>
    <header className={styles.header}>
      <div className={styles.identity}>
        {backToPayloadURL && <a className={styles.payloadBack} href={backToPayloadURL}><ArrowLeft size={16} aria-hidden="true" />Back to Payload</a>}
        <button type="button" aria-expanded={panelOpen} aria-controls={panelOpen ? 'unsteady-builder-panel' : undefined} onClick={() => setPanelOpen(open => !open)}><PanelLeft size={18} />{panelOpen ? 'Done' : 'Tools'}</button>
        <div className={styles.campaignIdentity}>
          <strong>{String(page.title || `Untitled ${kind}`)}</strong>
          {tenantName && <span>{tenantName}</span>}
          <span>{storageLabel}</span>
        </div>
      </div>
      <div className={styles.headerActions}>
        <button type="button" aria-label="Undo" disabled={!history.canUndo} onClick={() => { setActiveText(null); measure(); history.undo() }}><Undo2 size={17} /></button>
        <button type="button" aria-label="Redo" disabled={!history.canRedo} onClick={() => { setActiveText(null); measure(); history.redo() }}><Redo2 size={17} /></button>
        <div className={styles.previewSizes} role="group" aria-label="Preview size">
          <button type="button" aria-pressed={width === 'desktop'} aria-label="Desktop preview" title="Desktop preview" onClick={() => setWidth('desktop')}><Monitor size={16} /></button>
          <button type="button" aria-pressed={width === 'mobile'} aria-label="Mobile preview" title="Mobile preview" onClick={() => setWidth('mobile')}><Smartphone size={16} /></button>
        </div>
        <span className={styles.saveState}>{saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}</span>
        <button type="button" aria-label={`Use ${theme === 'light' ? 'dark' : 'light'} editor`} onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}</button>
        {previewURL && <><a href={previewURL || undefined} aria-disabled={!previewURL || saving} target="_blank" rel="noreferrer" aria-label="Open preview in a new tab" title="Open preview in a new tab" onClick={event => {
          event.preventDefault()
          if (!previewURL || saving) return
          // Open immediately inside the gesture so an asynchronous preview can use this tab.
          const preview = window.open('about:blank', '_blank')
          if (preview) preview.opener = null
          if (kind === 'page') {
            if (!preview) { setError('Allow pop-ups to open the website preview.'); return }
            void stageSitePreview(apiURL, agentBinding.getState()).then(({ url }) => {
              preview.location.href = url
            }).catch(reason => {
              preview.close()
              setError(reason instanceof Error ? reason.message : 'Unable to prepare the website preview.')
            })
            return
          }
          void (async () => {
            if (!await saveForNavigation()) { preview?.close(); return }
            try { await onPreview?.(getCurrent().document); if (preview) preview.location.href = previewURL; else window.location.assign(previewURL) }
            catch (reason) { preview?.close(); setError(reason instanceof Error ? reason.message : 'Unable to prepare the preview.') }
          })()
        }}><ExternalLink size={17} /><span>Preview</span></a>
        <button type="button" disabled={!previewURL} aria-label={copied ? 'Preview link copied' : 'Copy preview link'} title={kind === 'page' ? 'Copy saved draft preview link' : 'Copy preview link'} onClick={() => {
          if (!previewURL) return
          void navigator.clipboard.writeText(new URL(previewURL, window.location.href).href).then(() => {
            setCopied(true); announce('Preview link copied.'); window.setTimeout(() => setCopied(false), 2000)
          }).catch(() => setError('Unable to copy the preview link.'))
        }}>{copied ? <Check size={17} /> : <Copy size={17} />}</button></>}
        {advancedURL && <a href={advancedURL}>Advanced</a>}
        {onCreatePost && <button type="button" disabled={saving || creatingPost} onClick={async () => {
          setCreatingPost(true)
          setError('')
          try {
            if (dirty && !await saveForNavigation()) return
            window.location.assign(await onCreatePost())
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Unable to create a post draft.')
          } finally {
            setCreatingPost(false)
          }
        }}>{creatingPost ? 'Opening post…' : 'Create post'}</button>}
        {nextStage && <button type="button" disabled={saving} onClick={() => { void saveForNavigation().then(success => { if (success) window.location.assign(nextStage.url) }) }}>{nextStage.label}<ChevronRight size={15} /></button>}
        <button className={styles.primaryButton} type="button" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : variant.saveLabel}</button>
      </div>
    </header>
    <div className={styles.textToolbarDock} ref={setToolbarTarget} data-unsteady-text-toolbar-host />
    <div className={styles.workspace} ref={workspace} data-panel-open={panelOpen}>
      <nav className={styles.panelTabs} aria-label="Builder tools">
        {([
          ['blocks', Plus, 'Add'],
          ['design', Sparkles, 'Design'],
          ['rows', LayoutTemplate, 'Rows'],
          ['layers', Layers, 'Outline'],
          ['fields', Settings2, 'Edit'],
          ['page', Settings2, 'Settings'],
        ] as const).filter(([key]) => (key !== 'rows' || rowLayouts.length > 0) && (key !== 'design' || kind === 'page')).map(([key, Icon, label]) => (
          <button key={key} type="button" aria-pressed={panelOpen && panel === key}
            onClick={() => { setPanel(key); setActiveText(null); setPanelOpen(true) }}>
            <Icon size={16} aria-hidden />{label}
          </button>
        ))}
      </nav>
      {panelOpen && <aside className={styles.sidebar} id="unsteady-builder-panel" aria-label="Builder panel">
        <div className={styles.panelContent} data-design-chat={panel === 'design' || undefined}>
          {panel === 'design' && <LivePageDesignChat chat={designChat} />}
          {panel === 'blocks' && <>
            <div className={styles.panelTitle}><h2>Add to your {kind}</h2></div>
            <label className={styles.search}><Search size={16} /><input aria-label="Search blocks" placeholder="Search blocks…" value={query} onChange={event => setQuery(event.target.value)} /></label>
            <div className={styles.libraryTabs}>{Array.from(new Set([...(kind === 'page' ? [] : ['All']), ...groups.map(group => group.tab)])).map(name => <button type="button" key={name} aria-pressed={library === name} onClick={() => { setLibrary(name); setQuery(''); if (kind === 'page' && name !== 'Elements') setInsertTarget(ROOT_SLOT) }}>{name}</button>)}</div>
            <label className={styles.destination}>Adding to<select aria-label="New block destination" value={selectedSlot?.id || ''} onChange={event => { const slot = slots.find(item => item.id === event.target.value); if (slot) { setInsertTarget(slot.address); if (kind === 'page') setLibrary(slot.ownerId === ROOT_SLOT.ownerId ? 'Sections' : 'Elements') } }}>{!selectedSlot && <option value="" disabled>Destination removed — choose another</option>}{slots.map(slot => <option key={slot.id} value={slot.id} disabled={slot.active === false}>{slot.label}</option>)}</select></label>
            {kind === 'page' && (library === 'Sections' || search) && <section className={styles.blockGroup} aria-label="Section templates">
              <h3>Section templates</h3>
              <div className={styles.blockGrid}>
                {PAGE_SECTION_STARTERS.filter(item => item.name.toLowerCase().includes(search)).map(item =>
                  <button type="button" className={styles.paletteItem} key={item.name} onClick={() => attempt(() => addSection(buildPageSection(item.recipe, schemas), item.name))}><LayoutTemplate size={22} aria-hidden />{item.name}</button>)}
                {pageLibrary.sections.filter(item => item.name.toLowerCase().includes(search)).map(item =>
                  <button type="button" className={styles.paletteItem} key={item.id} onClick={() => addSection(item.section, item.name)}><LayoutTemplate size={22} aria-hidden />{item.name}</button>)}
              </div>
              {pageLibrary.error && <p role="status">{pageLibrary.error}</p>}
            </section>}
            {visibleGroups.map(group => <section key={group.label} aria-label={group.label} className={styles.blockGroup}><h3>{group.label}</h3><div className={styles.blockGrid}>{group.blocks.map(({ schema, label, Icon }) => <button className={styles.paletteItem} type="button" key={schema.slug} aria-label={`Add ${label}`} title={`Click to add ${schema.label}, or drag it onto the ${kind}`}
              onPointerDown={event => start(event, { kind: 'palette', type: schema.slug, label: schema.label })}
              onClick={() => { if (skipClick()) return; attempt(() => {
                if (!selectedSlot) throw new Error('The selected destination was removed. Choose another destination.')
                if (selectedSlot.allowedSlugs && !selectedSlot.allowedSlugs.includes(schema.slug)) throw new Error(`${schema.label} cannot go in ${selectedSlot.label}. Choose the main layout as the destination.`)
                measure(); add(schema.slug, selectedSlot.address)
              }) }}><Icon size={25} aria-hidden /><span>{label}</span></button>)}</div></section>)}
            {!visibleGroups.length && kind === 'page' && library === 'Elements' && <p className={styles.emptyState}>Choose a section or container as the destination.</p>}
            {!visibleGroups.length && kind !== 'page' && <p className={styles.emptyState}>No blocks match “{query}”.</p>}
          </>}
          {panel === 'rows' && <>
            <h2>Add a row</h2>
            <p>Drag a row into the {kind} or click to add it at the end.</p>
            <div className={styles.blockGrid}>
              {rowLayouts.map(option => typeof option.value === 'string' && <button className={styles.paletteItem} key={option.value} type="button"
                onPointerDown={event => start(event, { kind: 'palette', type: 'emailGrid', layout: String(option.value), label: option.label || String(option.value) })}
                onClick={() => {
                  if (skipClick()) return
                  attempt(() => { measure(); add('emailGrid', ROOT_SLOT, undefined, String(option.value)) })
                }}>
                <LayoutTemplate size={22} aria-hidden />{option.label || option.value}
              </button>)}
            </div>
          </>}
          {panel === 'fields' && currentBlock && currentSchema && inspectorSchema ? <>
            <button type="button" className={styles.backButton} onClick={() => setPanel('blocks')}><ArrowLeft size={15} />Block library</button>
            <div className={styles.panelTitle}><div><h2>{designedFieldLabel || currentSchema.label}</h2>
              {currentSchema.slug === 'postBody'
                ? <p>Uses the rich text from the post’s Editor tab.</p>
                : <p>{kind === 'form' || currentSchema.slug.startsWith('post') ? 'Edit the block fields here.' : 'Edit text on the canvas or adjust details here.'}</p>}
            </div></div>
            {currentSchema.slug === PAGE_SECTION && <LiveSectionControls key={selected} section={currentBlock} schemas={schemas} lexicalBlockSchemas={lexicalBlockSchemas}
              onFieldChange={(blockId, name, value) => attempt(() => {
                history.commit(updateBlock(getCurrent().document, blockId, { [name]: value }, { schemas }).document)
              })}
              onArrayAction={(blockId, action) => attempt(() => {
                setActiveText(null); measure()
                history.commit(editOwnedArray(getCurrent().document, blockId, action.path, action, { schemas }).document)
              })}
              onStyleChange={(target, value) => attempt(() => {
                measure()
                history.commit(editDesignStyles(getCurrent().document, selected!, [{
                  target: target.layout, style: { [target.property]: value }, ...(target.viewport ? { viewport: target.viewport } : {}),
                }], schemas).document)
              })} />}
            {currentSchema.slug === PAGE_SECTION && <form className={styles.destination} onSubmit={event => {
              event.preventDefault()
              if (savingSection || !sectionName.trim()) return
              setSavingSection(true)
              void pageLibrary.save(sectionName.trim(), currentBlock).then(template => {
                setSectionName(''); announce(`Saved ${template.name} to Sections.`)
              }).catch(reason => setError(reason.message)).finally(() => setSavingSection(false))
            }}>
              <label>Reusable section name<input value={sectionName} onChange={event => setSectionName(event.target.value)} maxLength={100} required /></label>
              <button type="submit" disabled={savingSection || !sectionName.trim() || !Array.isArray(currentBlock.children) || !currentBlock.children.length}>{savingSection ? 'Saving section…' : 'Save as Section'}</button>
            </form>}
            {(() => {
              const fields=<LiveEmailFields key={selected!} schema={inspectorSchema} value={currentBlock} lexicalBlockSchemas={lexicalBlockSchemas}
              onChange={next => attempt(() => history.commit(updateBlock(getCurrent().document, selected!, next, { schemas }).document))}
              onArrayAction={action => attempt(() => { setActiveText(null); measure(); history.commit(editOwnedArray(getCurrent().document, selected!, action.path, action, { schemas }).document) })} />
              return currentSchema.slug===PAGE_SECTION?<details><summary>Advanced section settings</summary>{fields}</details>:fields
            })()}
          </> : panel === 'fields' && <p className={styles.emptyState}>Select a block in the {kind}.</p>}
          {panel === 'layers' && <>
            <div className={styles.panelTitle}><h2>{variant.label} structure</h2></div>
            {slots.filter(slot => slot.active !== false && (slot.items.length || slot.path === 'layout')).map(slot => (
              <section className={styles.layerGroup} key={slot.id}>
                <h3>{slot.label}</h3>
                {slot.items.map((block, index) => {
                  const id = String(block.id)
                  const label = textLabel(block, findBlockSchema(block.blockType, schemas))
                  const bound = kind === 'page' && isBoundDesignField(findBlock(page, slot.ownerId, { schemas }), block)
                  return <div className={styles.layerRow} key={id}>
                    <button type="button" aria-pressed={id === selected}
                      onClick={() => attempt(() => { selectBlock(id); scrollUnsteadyPreview(scroller.current, { blockId: id }) })}>
                      <ChevronRight size={14} aria-hidden /><span>{label}</span>
                    </button>
                    {!bound && <><button type="button" aria-label={'Move ' + label + ' up'} disabled={index === 0}
                      onClick={() => attempt(() => move(id, { slotId: slot.id, index: index - 1 }))}><ChevronUp size={14} aria-hidden /></button>
                    <button type="button" aria-label={'Move ' + label + ' down'} disabled={index === slot.items.length - 1}
                      onClick={() => attempt(() => move(id, { slotId: slot.id, index: index + 2 }))}><ChevronDown size={14} aria-hidden /></button></>}
                  </div>
                })}
              </section>
            ))}
          </>}
          {panel === 'page' && <><div className={styles.panelTitle}><h2>{variant.settingsTitle}</h2></div>
            {variant.settings.map(([field, label]) => <label className={styles.pageField} key={field}>{label}<input type={field === 'replyTo' ? 'email' : 'text'} value={String(page[field] || '')} onChange={event => history.commit({ ...getCurrent().document, [field]: event.target.value }, `settings:${field}`)} /></label>)}
            {kind === 'form' && <LiveEmailFields schema={getFormSettingsSchema(page.confirmationType === 'redirect')} value={page}
              lexicalBlockSchemas={lexicalBlockSchemas} onChange={next => history.commit(next)} />}
            {kind === 'email' && <p>The sender and footer use this site’s email defaults. Leave reply-to blank to use the site default.</p>}
          </>}

        </div>
      </aside>}
      {panelOpen && <LiveEmailPanelResize workspaceRef={workspace} />}
      <main className={styles.stage}>
        <nav className={styles.canvasNavigation} aria-label="Canvas navigation">
          <button type="button" aria-label="Scroll preview up" title="Scroll preview up" onClick={() => attempt(() => { scrollUnsteadyPreview(scroller.current, { direction: 'up' }) })}><ChevronUp size={16} /></button>
          <button type="button" aria-label="Show selected block in preview" title="Show selected block in preview" disabled={!selected} onClick={() => attempt(() => { if (selected) scrollUnsteadyPreview(scroller.current, { blockId: selected }) })}><LocateFixed size={16} /></button>
          <button type="button" aria-label="Scroll preview down" title="Scroll preview down" onClick={() => attempt(() => { scrollUnsteadyPreview(scroller.current, { direction: 'down' }) })}><ChevronDown size={16} /></button>
        </nav>
        <div className={styles.canvasScroller} ref={scroller} onPointerDown={event => {
          if (event.button === 0 && !(event.target as Element).closest('button, [role="dialog"]')) {
            setActiveText(null)
            setMoveMenu(null)
          }
        }}>
          <LiveEmailViewport kind={kind} mobile={width === 'mobile'} theme={theme}>
          <div className={styles.canvas} data-viewport={width} data-kind={kind} style={{ background: '#fff', color: '#111827', fontFamily: 'Arial, sans-serif' }}
            onSubmitCapture={event => event.preventDefault()} onClickCapture={event => {
              if ((event.target as HTMLElement).closest('a')) event.preventDefault()
            }}>
            {kind === 'form' && <h1 className={styles.formTitle}>{String(page.title || 'Untitled form')}</h1>}
            {renderSlot(ROOT_SLOT)}
            {kind === 'form' && <span className={styles.formSubmit} aria-hidden>{String(page.submitButtonLabel || 'Submit')}</span>}
          </div>
          </LiveEmailViewport>
        </div>
        <div className={styles.statusBar} data-visible={Boolean(error || announcement)}><span role={error ? 'alert' : 'status'} aria-live="polite">{error || announcement}</span></div>
      </main>
    </div>
    {drag && <div className={styles.dragGhost} style={{ left: drag.x + 16, top: drag.y + 16 }} aria-hidden="true"><GripHorizontal size={18} /><strong>{drag.item.label}</strong><small>{drag.target ? 'Release to place' : 'Move over a drop zone'}</small></div>}
    <pre hidden data-live-editor-document data-unsteady-document data-revision={history.revision}>{serialized}</pre>
  </div></LiveEmailResourceContext.Provider>
}
