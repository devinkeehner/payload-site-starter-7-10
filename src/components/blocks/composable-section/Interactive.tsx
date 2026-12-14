'use client'
import { useEffect, useState, useRef } from 'react'
import { calculate } from './arithmetic'
import styles from './section.module.css'
type Row = Record<string, string>
type Photo = { url: string; alt: string }
const color = (s: unknown, fallback: string) =>
  typeof s === 'string' && /^#[a-f\d]{6}$/i.test(s) ? s : fallback
const link = (s: string) =>
  typeof s === 'string' &&
  /^(https?:\/\/|\/(?!\/)|#|mailto:|tel:)/i.test(s) &&
  !/[\x00-\x20\\]/.test(s)
    ? s
    : undefined
const format = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
function AnimatedNumber({ target }: { target: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [value, set] = useState(target)
  useEffect(() => {
    const el = ref.current,
      win = el?.ownerDocument.defaultView
    set(target)
    if (
      !el ||
      !win?.IntersectionObserver ||
      win.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    let frame = 0
    const observer = new win.IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return
      observer.disconnect()
      const start = win.performance.now()
      function tick(t: number) {
        const f = Math.min(1, Math.max(0, (t - start) / 900))
        set(target * (1 - (1 - f) ** 3))
        if (f < 1) frame = win!.requestAnimationFrame(tick)
      }
      frame = win.requestAnimationFrame(tick)
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      win.cancelAnimationFrame(frame)
    }
  }, [target])
  return <span ref={ref}>{format(value)}</span>
}
function Countdown({ deadline, complete }: { deadline: string; complete: string }) {
  const [now, set] = useState<number>()
  const end = Date.parse(deadline)
  useEffect(() => {
    if (!Number.isFinite(end)) return
    set(Date.now())
    const timer = setInterval(() => {
      set(Date.now())
      if (Date.now() >= end) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [end])
  if (!Number.isFinite(end) || !/(Z|[+-]\d\d:\d\d)$/i.test(deadline))
    return <span>Enter a date with a time zone</span>
  if (!now) return <time dateTime={deadline}>{deadline}</time>
  const n = Math.ceil((end - now) / 1000)
  return (
    <strong role="timer">
      {n <= 0
        ? complete || 'Event started'
        : Math.floor(n / 86400) +
          'd ' +
          (Math.floor(n / 3600) % 24) +
          'h ' +
          (Math.floor(n / 60) % 60) +
          'm ' +
          (n % 60) +
          's'}
    </strong>
  )
}

export function Interactive({
  block,
  photos,
}: {
  block: Record<string, unknown>
  photos: Photo[]
}) {
  const [index, setIndex] = useState(0),
    [split, setSplit] = useState(50),
    [filter, setFilter] = useState(''),
    [values, setValues] = useState<Record<string, string>>({})
  const dialog = useRef<HTMLDialogElement>(null)
  const rows: Row[] = Array.isArray(block.items)
    ? block.items.filter((r) => r && typeof r === 'object')
    : []
  const str = (k: string) => (typeof block[k] === 'string' ? (block[k] as string) : '')
  const current = rows[index],
    title = str('title'),
    photo = photos[index % photos.length]
  const info = (row: Row) => (
    <>
      <p>{row.detail}</p>
      {link(row.url!) && <a href={link(row.url!)}>More about {row.label}</a>}
    </>
  )
  const buttons = rows.map((r, i) => (
    <button key={i} type="button" aria-pressed={index === i} onClick={() => setIndex(i)}>
      {r.label}
    </button>
  ))
  switch (block.blockType) {
    case 'sectionAccordion':
      return (
        <>
          {rows.map((r, i) => (
            <details key={i}>
              <summary>{r.label}</summary>
              {info(r)}
            </details>
          ))}
        </>
      )
    case 'sectionQuestion':
      return (
        <fieldset>
          <legend>{title}</legend>
          {buttons}
          <div aria-live="polite">{current && info(current)}</div>
        </fieldset>
      )
    case 'sectionTimeline':
      return (
        <ol>
          {rows.map((r, i) => (
            <li key={i}>
              <details open={i === 0}>
                <summary>
                  {r.date} · {r.label}
                </summary>
                {info(r)}
              </details>
            </li>
          ))}
        </ol>
      )
    case 'sectionFilter':
      return (
        <>
          <button type="button" aria-pressed={!filter} onClick={() => setFilter('')}>
            All
          </button>
          {Array.from(new Set(rows.map((r) => r.category).filter(Boolean))).map((c) => (
            <button key={c} type="button" aria-pressed={filter === c} onClick={() => setFilter(c!)}>
              {c}
            </button>
          ))}
          <div className={styles.results}>
            {rows
              .filter((r) => !filter || r.category === filter)
              .map((r, i) => (
                <article key={i}>
                  <h3>{r.label}</h3>
                  {info(r)}
                </article>
              ))}
          </div>
        </>
      )
    case 'sectionNavigation':
      return (
        <nav aria-label="Section navigation">
          {rows.map((r, i) => (
            <a href={'#' + String(r.anchor || '').replace(/^#/, '')} key={i}>
              {r.label}
            </a>
          ))}
        </nav>
      )
    case 'sectionCountdown':
      return (
        <div>
          {title}
          <Countdown deadline={str('deadline')} complete={str('complete')} />
        </div>
      )
    case 'sectionCounter':
      return (
        <div>
          <strong>
            {str('prefix')}
            <AnimatedNumber
              target={Number.isFinite(Number(str('value'))) ? Number(str('value')) : 0}
            />
            {str('suffix')}
          </strong>
          {title}
        </div>
      )
    case 'sectionGauge': {
      const pct = Math.max(
        0,
        Math.min(100, Number.isFinite(Number(str('value'))) ? Number(str('value')) : 0),
      )
      return (
        <figure>
          <svg viewBox="0 0 120 120" width="160" role="img" aria-label={title + ' ' + pct + '%'}>
            <circle cx="60" cy="60" r="50" stroke="#e2e8f0" fill="none" strokeWidth="10" />
            <circle
              cx="60"
              cy="60"
              r="50"
              fill="none"
              stroke={color(block.accent, '#345aa8')}
              strokeWidth="10"
              pathLength="100"
              strokeDasharray={pct + ' 100'}
              transform="rotate(-90 60 60)"
            />
            <text x="60" y="67" fontSize="20" textAnchor="middle" fill="currentColor">
              {pct}%
            </text>
          </svg>
          <figcaption>{title}</figcaption>
        </figure>
      )
    }
    case 'sectionCalculator': {
      const vars = new Map(
        rows.map((r) => [r.variable || '', Number(values[r.variable!] ?? r.value)]),
      )
      const result =
        vars.size !== rows.length || vars.has('') ? null : calculate(str('formula'), vars)
      return (
        <fieldset>
          <legend>{title}</legend>
          {rows.map((r, i) => (
            <label key={i}>
              {r.label}
              <input
                type="number"
                step="any"
                value={values[r.variable!] ?? r.value ?? ''}
                onChange={(e) => setValues({ ...values, [r.variable!]: e.target.value })}
              />
            </label>
          ))}
          <output>
            {result === null
              ? 'Check the formula and inputs'
              : (block.format === 'dollars' ? '$' : '') +
                format(result) +
                (block.format === 'percent' ? '%' : '')}
          </output>
        </fieldset>
      )
    }
    case 'sectionVector':
      return (
        <svg viewBox="0 0 1000 600" role="img" aria-label={title}>
          {rows.map((r, i) => (
            <g key={i}>
              <title>{r.label}</title>
              {r.path &&
                r.path.length <= 4000 &&
                /^[MmLlHhVvCcSsQqTtAaZz0-9., +\-]+$/.test(r.path) && (
                  <path d={r.path} fill={color(r.fill, 'none')} stroke={color(r.stroke, 'none')} />
                )}
              {r.caption && (
                <text x={Number(r.x) || 0} y={Number(r.y) || 0} fontSize="28" fill="currentColor">
                  {r.caption}
                </text>
              )}
            </g>
          ))}
        </svg>
      )
    case 'sectionMap':
      return (
        <figure>
          {/* Generalized outline from https://github.com/PublicaMundi/MappingAPI/blob/master/data/geojson/us-states.json */}
          <svg viewBox="0 0 630 470" aria-label={title || 'Connecticut'}>
            <polygon
              points="224,24 600,31 600,38 600,274 582,311 556,305 424,335 268,327 201,381 129,399 43,445 22,399 96,355 74,322 94,20 224,24"
              fill="#e2e8f0"
              stroke="#334155"
            />
            {rows.map((r, i) => {
              const x = (Number(r.longitude) + 73.8) * 300,
                y = (42.1 - Number(r.latitude)) * 400
              return x > 0 && x < 630 && y > 0 && y < 470 ? (
                <circle
                  key={i}
                  cx={x}
                  cy={y}
                  r={i === index ? 14 : 10}
                  fill={i === index ? '#a71e22' : '#000042'}
                  role="button"
                  tabIndex={0}
                  aria-label={r.label}
                  onClick={() => setIndex(i)}
                  onKeyDown={(e) => {
                    if (['Enter', ' '].includes(e.key)) {
                      e.preventDefault()
                      setIndex(i)
                    }
                  }}
                />
              ) : null
            })}
          </svg>
          <figcaption>{title}</figcaption>
          {buttons}
          <div aria-live="polite">{current && info(current)}</div>
        </figure>
      )
    case 'sectionCompare':
      return photos.length === 2 ? (
        <figure>
          <div style={{ position: 'relative' }}>
            <img src={photos[0]!.url} alt={photos[0]!.alt} style={{ width: '100%' }} />
            <img
              src={photos[1]!.url}
              alt={photos[1]!.alt}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                clipPath: 'inset(0 0 0 ' + split + '%)',
              }}
            />
          </div>
          <label>
            {str('first') || 'Before'} / {str('second') || 'After'}
            <input
              type="range"
              min={0}
              max={100}
              value={split}
              onChange={(e) => setSplit(+e.target.value)}
            />
          </label>
        </figure>
      ) : (
        <span>Choose both images</span>
      )
    case 'sectionCarousel':
      return photo ? (
        <figure>
          <button
            type="button"
            onClick={() => dialog.current?.showModal()}
            aria-label="Enlarge image"
          >
            <img src={photo.url} alt={photo.alt} />
          </button>
          <figcaption>
            {title} · {(index % photos.length) + 1} / {photos.length}
          </figcaption>
          <button
            type="button"
            onClick={() => setIndex((index + photos.length - 1) % photos.length)}
          >
            Previous
          </button>
          <button type="button" onClick={() => setIndex((index + 1) % photos.length)}>
            Next
          </button>
          <dialog ref={dialog} aria-label={title || 'Image viewer'}>
            <button type="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
            <img src={photo.url} alt={photo.alt} />
          </dialog>
        </figure>
      ) : null
    default:
      return null
  }
}
