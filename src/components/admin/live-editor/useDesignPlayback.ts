import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { findUnsteadyCanvasElement } from './useUnsteadyDrag'

type Part = {
  element: HTMLElement
  key: string
  signature: string
  label: string
  shell: boolean
  top: number
  left: number
  depth: number
  section: number
}
type Step = { part: Part; animation: Animation; label: string }
const block = '[data-unsteady-block]'
const group = '[data-design-drop-length]'
const cards = '[data-density][data-accent] > button'
const motionOff = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Read the actual responsive grid rather than assuming markup order equals visual order.
function parts(root: HTMLElement) {
  const sections = new Map<Element, number>()
  const result: Part[] = []
  for (const element of root.querySelectorAll<HTMLElement>([block, group, cards].join(','))) {
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const card = element.matches(cards)
    const shell = element.matches(group) || !!element.querySelector(block)
    const wrapper = element.parentElement
    let section: HTMLElement = element
    let depth = 0
    for (let node = wrapper; node && node !== root; node = node.parentElement) {
      if (node.matches(block)) section = node
      if (node.matches(block + ',' + group)) depth++
    }
    if (!sections.has(section)) sections.set(section, sections.size)
    const key = card
      ? element.closest<HTMLElement>(block)?.dataset.unsteadyBlock +
        ':card:' +
        Array.from(wrapper!.children).indexOf(element)
      : (element.dataset.unsteadyBlock ?? element.dataset.unsteadyZone)
    if (!key) continue
    const label =
      (card && 'choice card') ||
      wrapper?.dataset.designName ||
      element.dataset.designGroup ||
      element.getAttribute('aria-label')?.split(': ')[0] ||
      (depth <= 1 ? 'section' : 'container')
    // Ignore selection handles, focus and other transient editor chrome.
    const content = shell
      ? ''
      : Array.from(element.children)
          .filter((child) => !child.hasAttribute('data-design-chat-chrome'))
          .map((child) => child.outerHTML)
          .join('')
    const signature = JSON.stringify([
      element.getAttribute('style'),
      wrapper?.getAttribute('style'),
      wrapper?.dataset.designDropIndex,
      element.dataset.designDropIndex,
      card && [wrapper?.dataset.density, wrapper?.dataset.shape, wrapper?.dataset.accent],
      element.dataset.unsteadyBlock && wrapper?.dataset.unsteadyZone,
      content,
    ])
    result.push({
      element,
      key,
      signature,
      label,
      shell,
      depth,
      section: sections.get(section)!,
      top: rect.top,
      left: rect.left,
    })
  }
  return result
}

function visualOrder(a: Part, b: Part) {
  return (
    a.section - b.section ||
    Number(b.shell) - Number(a.shell) ||
    (a.shell ? a.depth - b.depth : 0) ||
    Math.round(a.top) - Math.round(b.top) ||
    a.left - b.left
  )
}

function follow(element: HTMLElement) {
  const win = element.ownerDocument.defaultView
  if (!win) return
  const rect = element.getBoundingClientRect()
  if (
    rect.top >= 10 &&
    rect.top + Math.min(rect.height, win.innerHeight - 48) <= win.innerHeight - 8
  )
    return
  win.scrollTo({
    top: Math.max(0, win.scrollY + rect.top - 28),
    behavior: motionOff() ? 'instant' : 'smooth',
  })
}

// Only Web Animations are queued. The document and history already contain the full edit.
class CanvasPlayer {
  enabled = true
  private previous?: Map<string, string>
  private queue: Step[] = []
  private running = new Set<Animation>()
  private timer?: number
  private interval = 420
  private inspected?: HTMLElement
  private controller?: AbortController
  constructor(
    private root: () => HTMLElement | null,
    private status: (message: string) => void,
  ) {}

  private watch(element: HTMLElement) {
    if (this.controller) return
    this.controller = new AbortController()
    const doc = element.ownerDocument
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
      doc.addEventListener(event, this.skip, {
        capture: true,
        passive: true,
        signal: this.controller.signal,
      })
  }

  skip = () => {
    window.clearTimeout(this.timer)
    this.timer = undefined
    this.controller?.abort()
    this.controller = undefined
    this.inspected = undefined
    this.previous = undefined
    for (const animation of this.running) animation.cancel()
    this.running.clear()
    this.queue = []
    this.status('')
  }

  private track(animation: Animation) {
    this.running.add(animation)
    animation.onfinish = () => this.running.delete(animation)
    return animation
  }

  inspect = (id: unknown) => {
    if (!this.enabled || this.timer !== undefined || id == null) return
    const el = this.root()?.querySelector<HTMLElement>(
      '[data-unsteady-block="' + CSS.escape(String(id)) + '"]',
    )
    if (!el || this.inspected === el || !el.getClientRects().length) return
    this.inspected = el
    this.watch(el)
    follow(el)
    if (!motionOff() && el.animate)
      this.track(
        el.animate(
          [
            { outline: '2px solid #438af9', outlineOffset: '3px' },
            { outline: '2px solid transparent', outlineOffset: '0px' },
          ],
          { duration: 1200 },
        ),
      )
  }

  before = () => {
    const root = this.root()
    if (this.enabled && root) this.previous = new Map(parts(root).map((p) => [p.key, p.signature]))
  }

  after = () => {
    const before = this.previous
    this.previous = undefined
    const root = this.root()
    if (!before || !root || !this.enabled || !root.animate) {
      this.skip()
      return
    }
    const changes = parts(root)
      .filter((p) => before.get(p.key) !== p.signature)
      .sort(visualOrder)
    if (!changes.length) return
    if (motionOff()) {
      this.skip()
      follow(changes[0]!.element)
      return
    }
    this.watch(root)
    // Superseded steps must never hide a more recent version of a field.
    const replaced = new Set(changes.map((p) => p.key))
    this.queue = this.queue.filter((step) => {
      if (step.part.element.isConnected && !replaced.has(step.part.key)) return true
      step.animation.cancel()
      this.running.delete(step.animation)
      return false
    })
    for (const part of changes) {
      const added = !before.has(part.key)
      const start = added || !part.shell ? 0 : 1
      const animation = this.track(
        part.element.animate(
          [
            {
              opacity: start,
              outline: '2px solid transparent',
              translate: '0 ' + (part.shell ? 0 : 6) + 'px',
            },
            { opacity: 1, outline: '2px solid #438af9', translate: '0 0', offset: 0.55 },
            { opacity: 1, outline: '2px solid transparent', translate: '0 0' },
          ],
          { duration: changes.length === 1 ? 320 : 480, easing: 'ease-out' },
        ),
      )
      animation.pause()
      animation.currentTime = 0
      this.queue.push({ part, animation, label: (added ? 'Building ' : 'Updating ') + part.label })
    }
    // Bound the total stagger per burst, even for a large page or rapid edits.
    this.interval = Math.min(420, 5000 / this.queue.length)
    if (this.timer === undefined) this.next()
  }

  private next = () => {
    const step = this.queue.shift()
    if (!step) {
      this.timer = undefined
      this.status('')
      return
    }
    if (step.part.element.isConnected) {
      // Nested shells can span several screens. Let their contents guide the scroll.
      if (!step.part.shell || step.part.depth === 0 || !this.queue.length) follow(step.part.element)
      this.status(step.label)
      step.animation.play()
    }
    const delay = this.queue.length
      ? this.interval
      : Number(step.animation.effect?.getTiming().duration || 480)
    this.timer = window.setTimeout(this.next, delay)
  }
}

export function useDesignPlayback(
  scroller: RefObject<HTMLElement | null>,
  revision: number,
  enabled: boolean,
) {
  const [following, setFollowing] = useState(true)
  const [message, setMessage] = useState('')
  const ref = useRef<CanvasPlayer | null>(null)
  if (!ref.current)
    ref.current = new CanvasPlayer(
      () => findUnsteadyCanvasElement(scroller.current, '[data-unsteady-frame-root]'),
      setMessage,
    )
  const player = ref.current
  useLayoutEffect(() => {
    player.enabled = enabled && following
    if (!player.enabled) player.skip()
    return () => {
      player.enabled = false
      player.skip()
    }
  }, [player, enabled, following])
  useLayoutEffect(() => {
    player.after()
  }, [player, revision])
  return { player, message, following, setFollowing }
}
