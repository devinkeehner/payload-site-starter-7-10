'use client'
import { useState, type ReactNode } from 'react'
import type { Data } from './Experience'
import type { Row } from './ExperienceState'
import styles from './experience.module.css'
type PanelProps = { b: Data; rows: Row[]; item: (r: Row, i: number) => ReactNode }
type RangeProps = {
  title?: string
  min: number
  max: number
  value: number
  step: number
  set: (v: number) => void
}
type ToggleProps = { labels: string[]; index: number; set: (v: number) => void }
import { useRef } from 'react'
export function DataTable({ children }: { children: ReactNode }) {
  return <table>{children}</table>
}
export function Meter({ percent }: { percent: number }) {
  return <progress aria-label="Allocated" max={100} value={percent} />
}
export function Range({ title, set, ...props }: RangeProps) {
  return (
    <input
      type="range"
      aria-label={title}
      {...props}
      onChange={(e) => set(e.currentTarget.valueAsNumber)}
    />
  )
}
export function Toggle({ labels, index, set }: ToggleProps) {
  return (
    <div className={styles.row}>
      {labels.map((label, i) => (
        <button type="button" key={i} aria-pressed={index === i} onClick={() => set(i)}>
          {label}
        </button>
      ))}
    </div>
  )
}
export function Panel({ b, rows, item }: PanelProps) {
  const [query, search] = useState(''),
    [index, set] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = rows[index] ?? rows[0]
  if (b.mode === 'carousel' || b.mode === 'toggle')
    return (
      <div className={styles.stack}>
        <h3>{b.title}</h3>
        <div className={styles.row}>
          {rows.map((r, i) => (
            <button type="button" key={i} aria-pressed={active === r} onClick={() => set(i)}>
              {r.label}
            </button>
          ))}
        </div>
        {active && item(active, index)}
        {b.mode === 'carousel' && active && (
          <button type="button" onClick={() => set((index + 1) % rows.length)}>
            Next
          </button>
        )}
      </div>
    )
  if (b.mode === 'tooltip' || b.mode === 'popover')
    return (
      <details className={styles.tip}>
        <summary>{b.title}</summary>
        <div>
          {b.detail}
          {rows.map(item)}
        </div>
      </details>
    )
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        {b.title}
      </button>
      <dialog ref={dialog} aria-label={b.title} className={styles.modal} data-mode={b.mode}>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <h3>{b.title}</h3>
        <p>{b.detail}</p>
        {b.mode === 'command' && (
          <input
            type="search"
            aria-label="Search commands"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        )}
        {rows.filter((r) => r.label.toLowerCase().includes(query.toLowerCase())).map(item)}
      </dialog>
    </>
  )
}
