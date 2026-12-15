'use client'
import { useContext, useMemo, useState } from 'react'
import { sectionYouTubeEmbed } from './media'
import styles from './experience.module.css'

import { type Row, State, key, empty, usePublish } from './ExperienceState'
import { Panel, Meter, Toggle, Range, DataTable } from './Primitives'
import { SectionIcon } from './SectionIcon'
const columnCount = (n?: string) => n && /^[1-6]$/.test(n) ? n : undefined
export type Data = {
  columns?: string
  tablet?: string
  mobile?: string
  cardDensity?: string
  cardAccent?: string
  cardShape?: string
  title?: string
  items?: Row[]
  limit?: string
  mode?: string
  action?: string
  channel?: string
  format?: string
  url?: string
  unit?: string
  detail?: string
  value?: string
  min?: string
  max?: string
  step?: string
  suffix?: string
  placement?: string
}
const num = (s?: string, fallback = 0) =>
  s?.trim() && Number.isFinite(Number(s)) ? Number(s) : fallback
const display = (n: number, dollars = false) =>
  n.toLocaleString('en-US', {
    maximumFractionDigits: 2,
    ...(dollars ? { style: 'currency', currency: 'USD', minimumFractionDigits: 0 } : {}),
  })
const href = (s?: string) =>
  s && /^(https?:\/\/|#|\/(?!\/)|mailto:|tel:)/i.test(s) && !/[\x00-\x20\\]/.test(s) ? s : undefined
export function toggleChoice(selected: Row[], row: Row, single: boolean) {
  if (selected.some((r) => key(r) === key(row))) return selected.filter((r) => key(r) !== key(row))
  return [...(single ? [] : selected.filter((r) => !row.group || row.group !== r.group)), row]
}
function Choices({ b, rows }: { b: Data; rows: Row[] }) {
  const [picked, set] = useState<string[]>([]),
    [filter, filterBy] = useState(''),
    [review, show] = useState(false)
  const limit = num(b.limit),
    money = b.format !== 'number'
  const result = useMemo(() => {
    const selected = rows.filter((r) => picked.includes(key(r)))
    return {
      selected,
      limit,
      money,
      review,
      total: selected.reduce((sum, r) => sum + Math.round(num(r.value) * 100), 0) / 100,
    }
  }, [rows, picked, limit, money, review])
  usePublish(b.channel, result)
  const { total, selected } = result,
    over = limit > 0 && total > limit
  const categories = Array.from(new Set(rows.flatMap((r) => (r.category ? [r.category] : []))))
  const list =
    review || filter === ':selected'
      ? selected
      : rows.filter((r) => !filter || r.category === filter)
  return (
    <section className={styles.stack}>
      <h3>{b.title}</h3>
      <div role="status">
        <strong>{display(total, money)}</strong>{' '}
        {limit > 0 && (
          <>
            of {display(limit, money)}{' '}
            <Meter percent={Math.max(0, Math.min(100, (total / limit) * 100))} />
            {display(Math.abs(limit - total), money)} {over ? 'over budget' : 'remaining'}
          </>
        )}
      </div>
      {!review && (
        <Toggle
          labels={['All', ...categories, 'Selected (' + selected.length + ')']}
          index={['', ...categories, ':selected'].indexOf(filter)}
          set={(i) => filterBy(['', ...categories, ':selected'][i] || '')}
        />
      )}
      <div className={styles.cards} data-columns={columnCount(b.columns)} data-tablet={columnCount(b.tablet)} data-mobile={columnCount(b.mobile)} style={{
        '--wg-columns': columnCount(b.columns),
        '--wg-tablet': columnCount(b.tablet),
        '--wg-mobile': columnCount(b.mobile),
      } as React.CSSProperties} data-density={b.cardDensity} data-accent={b.cardAccent} data-shape={b.cardShape}>
        {list.map((r) => (
          <button
            type="button"
            key={key(r)}
            disabled={review}
            aria-pressed={picked.includes(key(r))}
            onClick={() => set(toggleChoice(selected, r, b.mode === 'single').map(key))}
          >
            {r.picture ? <img width={48} height={48} alt="" src={r.picture} /> : r.icon && <SectionIcon symbol={r.icon} size="32" />}
            <b>
              {picked.includes(key(r)) ? '✓ ' : ''}
              {r.label}
            </b>
            <strong>{display(num(r.value), money)}</strong>
            <span>{r.detail}</span>
          </button>
        ))}
      </div>
      {!list.length && <p>No choices selected.</p>}
      <div className={styles.row}>
        <button
          type="button"
          disabled={!review && (!selected.length || over)}
          onClick={() => show(!review)}
        >
          {review ? 'Edit choices' : b.action || 'Review choices'}
        </button>
        {review && href(b.url) && <a href={href(b.url)}>Continue</a>}
      </div>
    </section>
  )
}
function Slider({ b }: { b: Data }) {
  const min = num(b.min),
    max = Math.max(min, num(b.max, 100))
  const [n, set] = useState(num(b.value, min)),
    total = Math.max(min, Math.min(max, n))
  usePublish(
    b.channel,
    useMemo(() => ({ ...empty, total, limit: max }), [total, max]),
  )
  return (
    <label>
      {b.title}{' '}
      <output>
        {display(total)}
        {b.suffix}
      </output>
      <Range
        title={b.title}
        min={min}
        max={max}
        step={Math.max(0.0001, num(b.step, 1))}
        value={total}
        set={set}
      />
    </label>
  )
}
function Playlist({ b, rows }: { b: Data; rows: Row[] }) {
  const [index, set] = useState(0)
  const videos = rows.flatMap((r) => {
    const src = sectionYouTubeEmbed(r.youtubeUrl)
    return src ? [{ ...r, src }] : []
  })
  const current = videos[index] ?? videos[0]
  if (!current) return null
  return (
    <div className={styles.stack}>
      <iframe title={current.label} src={current.src} loading="lazy" allowFullScreen />
      <b>{current.label}</b>
      <p>{current.detail}</p>
      <h3>{b.title}</h3>
      <div className={styles.film}>
        {videos.map((v, i) => (
          <button type="button" key={i} aria-pressed={v === current} onClick={() => set(i)}>
            <img
              loading="lazy"
              src={'https://img.youtube.com/vi/' + v.src.split('/').pop() + '/mqdefault.jpg'}
              alt=""
            />
            {v.label}
          </button>
        ))}
      </div>
    </div>
  )
}
function Comparison({ rows, b }: { rows: Row[]; b: Data }) {
  const [table, set] = useState(false)
  const categories = Array.from(new Set(rows.map((r) => r.category || 'Amount')))
  const groups = Array.from(new Set(rows.map((r) => r.label)))
  const max = Math.max(1, ...rows.map((r) => Math.abs(num(r.value))))
  const color = (r?: Row) => (r?.color && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#173767')
  return (
    <div className={styles.stack}>
      <h3>
        {b.title} {b.unit}
      </h3>
      <div className={styles.row}>
        {['Chart', 'Table'].map((t, i) => (
          <button key={t} type="button" aria-pressed={table === !!i} onClick={() => set(!!i)}>
            {t}
          </button>
        ))}
      </div>
      {table ? (
        <div className={styles.scroll}>
          <DataTable>
            <caption>
              {b.title} {b.unit}
            </caption>
            <thead>
              <tr>
                <th>Category</th>
                {groups.map((g) => (
                  <th key={g}>{g}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {categories.map((c) => (
                <tr key={c}>
                  <th scope="row">{c}</th>
                  {groups.map((g) => (
                    <td key={g}>
                      {rows.find((r) => (r.category || 'Amount') === c && r.label === g)?.value ??
                        '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </DataTable>
        </div>
      ) : (
        <>
          <div className={styles.row}>
            {categories.map((c) => (
              <span key={c}>
                <b style={{ color: color(rows.find((r) => (r.category || 'Amount') === c)) }}>● </b>
                {c}
              </span>
            ))}
          </div>
          <div className={styles.cards}>
            {groups.map((g) => (
              <div key={g}>
                <b>{g}</b>
                {rows
                  .filter((r) => r.label === g)
                  .map((r, i) => (
                    <div key={i} title={r.category + ' ' + r.value}>
                      {r.category} <b>{r.value}</b>
                      <div
                        style={{
                          height: 16,
                          background: color(r),
                          width: (Math.abs(num(r.value)) / max) * 100 + '%',
                        }}
                      />
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
const noRows: Row[] = []
export function Experience({ block }: { block: Record<string, unknown> }) {
  const b = block as Data,
    rows = b.items ?? noRows
  const value = useContext(State)?.values.get(b.channel || '') ?? empty
  const item = (r: Row, i: number) => (
    <div key={i}>
      {href(r.url) ? <a href={href(r.url)}>{r.label}</a> : <b>{r.label}</b>}
      <p>{r.detail}</p>
    </div>
  )
  switch (block.blockType) {
    case 'sectionChoices':
      return <Choices b={b} rows={rows} />
    case 'sectionSlider':
      return <Slider b={b} />
    case 'sectionSelection':
      return (
        <div aria-live="polite">
          {b.title}{' '}
          {b.mode === 'list'
            ? value.selected.map(item)
            : b.mode === 'count'
              ? value.selected.length
              : display(
                  b.mode === 'balance' ? value.limit - value.total : value.total,
                  value.money,
                )}
        </div>
      )
    case 'sectionPlaylist':
      return <Playlist b={b} rows={rows} />
    case 'sectionComparison':
      return <Comparison b={b} rows={rows} />
    case 'sectionNavigation': {
      const dest = (r: Row, i: number) => (
        <a key={i} href={href(r.url) || '#' + (r.anchor || '').replace(/^#/, '')}>
          {r.label}
        </a>
      )
      const menu = (
        <div className={styles.row}>
          {Array.from(new Set(rows.map((r) => r.category || ''))).map((c) =>
            c ? (
              <details key={c}>
                <summary>{c}</summary>
                <div>{rows.filter((r) => r.category === c).map(dest)}</div>
              </details>
            ) : (
              rows.filter((r) => !r.category).map(dest)
            ),
          )}
        </div>
      )
      return (
        <nav
          className={styles.nav}
          data-placement={b.placement || 'sticky'}
          aria-label={b.title || 'Section navigation'}
        >
          {menu}
          <details>
            <summary>{b.title || 'Menu'}</summary>
            {menu}
          </details>
        </nav>
      )
    }
  }
  return <Panel b={b} rows={rows} item={item} />
}
