'use client'
import { useEffect, useRef } from 'react'
export function Reveal() {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const root = ref.current?.parentElement
    const win = root?.ownerDocument.defaultView
    if (
      !root ||
      !win?.IntersectionObserver ||
      win.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const animations = new Map<Element, Animation>()
    const observer = new win.IntersectionObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement
        if (!entry.isIntersecting) {
          animations.get(el)?.cancel()
          animations.delete(el)
          continue
        }
        if (!el.dataset.repeat) observer.unobserve(el)
        const effect = el.dataset.reveal
        const start =
          effect === 'zoom'
            ? { scale: '.94' }
            : effect === 'slide'
              ? { translate: '-24px 0' }
              : effect === 'fadeUp'
                ? { translate: '0 20px' }
                : {}
        const ms = (key: string) => parseFloat(el.style.getPropertyValue('--reveal-' + key)) || 0
        animations.set(
          el,
          el.animate([{ opacity: 0, ...start }, {}], {
            duration: ms('duration'),
            delay: ms('delay'),
            fill: 'backwards',
            easing: 'ease-out',
          }),
        )
      }
    })
    root.querySelectorAll('[data-reveal]').forEach((el) => observer.observe(el))
    if (root.hasAttribute('data-reveal')) observer.observe(root)
    return () => {
      observer.disconnect()
      animations.forEach((a) => a.cancel())
    }
  }, [])
  return <span hidden ref={ref} />
}
