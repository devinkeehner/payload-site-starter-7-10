import { Experience } from './Experience'
import { Interactive } from './Interactive'
import type { CSSProperties, ReactNode } from 'react'
import { safeSectionURL } from '@/lib/live-editor/pageSections'
import styles from './section.module.css'
import { SectionIcon } from './SectionIcon'
import { SectionBarChartPreview } from './SectionBarChartPreview'
import { sectionMediaURL, sectionYouTubeEmbed } from './media'

type Block = Record<string, unknown>
const asText = (value: unknown) => (typeof value === 'string' ? value : '')

const hex = (value: unknown, fallback?: string) =>
  typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value : fallback
function resource(value: unknown) {
  const object = value && typeof value === 'object' ? (value as Block) : {}
  return { url: sectionMediaURL(object.url), alt: asText(object.alt) }
}

export function SectionElement({
  block,
  children,
  resolveMedia = (value) => value,
  text = (name) => asText(block[name]),
  richText,
  form,
  editing = false,
}: {
  block: Block
  children?: ReactNode
  resolveMedia?: (value: unknown) => unknown
  text?: (name: string) => ReactNode
  richText?: ReactNode
  form?: ReactNode
  editing?: boolean
}) {
  if (
    [
      'sectionChoices',
      'sectionSelection',
      'sectionSlider',
      'sectionComparison',
      'sectionPanel',
      'sectionPlaylist',
      'sectionNavigation',
    ].includes(String(block.blockType))
  ) {
    const items = Array.isArray(block.items)
      ? block.items
          .filter((row) => row && typeof row === 'object')
          .map((row) => ({
            ...row,
            picture: row.image ? resource(resolveMedia(row.image)).url : undefined,
          }))
      : []
    return (
      <div className={styles.experience} data-widget={String(block.blockType)}>
        <Experience block={{ ...block, items }} />
      </div>
    )
  }
  const caption = asText(block.caption)
  const columnCount = Array.isArray(block.children)
    ? Math.max(1, Math.min(4, block.children.length))
    : 1
  const placeholder = (label: string) =>
    editing ? <span className={styles.placeholder}>{label}</span> : null
  if (
    [
      'sectionAccordion',
      'sectionTimeline',
      'sectionFilter',
      'sectionQuestion',
      'sectionCalculator',
      'sectionCounter',
      'sectionGauge',
      'sectionCountdown',
      'sectionCompare',
      'sectionCarousel',
      'sectionMap',
      'sectionVector',
    ].includes(String(block.blockType))
  ) {
    const entries =
      block.blockType === 'sectionCompare'
        ? [block.before, block.after]
        : Array.isArray(block.images)
          ? block.images
          : []
    const photos = entries.flatMap((entry) => {
      const { url, alt } = resource(resolveMedia(entry))
      return url ? [{ url, alt }] : []
    })
    return (
      <div className={styles.interactive} data-widget={String(block.blockType)}>
        <Interactive block={block} photos={photos} />
      </div>
    )
  }
  switch (block.blockType) {
    case 'sectionBarChart':
      return <SectionBarChartPreview block={block} />
    case 'sectionTabs':
      return (
        <section className={styles.stack} aria-label={asText(block.title) || 'Tabs'}>
          {children}
        </section>
      )
    case 'sectionTabPanel':
      return (
        <section className={styles.card}>
          <h3 className={styles.heading}>{text('title') || 'Tab'}</h3>
          {children}
        </section>
      )
    case 'composableSection':
      return (
        <section
          className={styles.section}
          data-designed-section={block.design != null || undefined}
          data-tone={asText(block.tone)}
        >
          {children}
        </section>
      )
    case 'sectionColumns':
    case 'sectionGrid':
      return (
        <div
          className={styles.grid}
          data-variant={asText(block.variant)}
          style={{ '--section-columns': columnCount } as CSSProperties}
        >
          {children}
        </div>
      )
    case 'sectionStack':
    case 'sectionColumn':
      return <div className={styles.stack}>{children}</div>
    case 'sectionCard':
      return <div className={styles.card}>{children}</div>
    case 'sectionHeading': {
      const Heading = block.level === 'h3' || block.level === 'h4' ? block.level : 'h2'
      return <Heading className={styles.heading}>{text('text')}</Heading>
    }
    case 'sectionText':
      return <div className={styles.copy}>{richText}</div>
    case 'sectionCallout':
      return (
        <aside className={styles.callout}>
          <strong>{text('text')}</strong>
          <div className={styles.copy}>{richText}</div>
        </aside>
      )
    case 'sectionStatistic':
      return (
        <div className={styles.stat}>
          <strong>{text('value')}</strong>
          <span>{text('text')}</span>
        </div>
      )
    case 'sectionQuote':
      return (
        <figure className={styles.quote}>
          <blockquote>{text('text')}</blockquote>
          {block.attribution ? <figcaption>{asText(block.attribution)}</figcaption> : null}
        </figure>
      )
    case 'sectionList':
      return (
        <ul className={styles.list}>
          {asText(block.text)
            .split('\n')
            .filter((line) => line.trim())
            .map((line, index) => (
              <li key={index}>{line}</li>
            ))}
        </ul>
      )
    case 'sectionImage': {
      const image = resource(resolveMedia(block.image))
      const ratio = ['16/9', '4/3', '1/1', '3/4', '21/9'].includes(asText(block.ratio))
        ? asText(block.ratio)
        : undefined
      const background = block.mode === 'background'
      if ((image.url || block.placeholder) && (background || ratio || !image.url)) {
        const overlay = asText(block.overlay)
        return (
          <figure className={styles.figure}>
            <div
              style={{
                position: 'relative',
                isolation: 'isolate',
                display: 'grid',
                placeItems: 'center',
                overflow: 'hidden',
                aspectRatio: ratio || '16/9',
                backgroundColor: hex(block.backdrop, '#e2e8f0'),
                color: hex(block.ink, background ? 'white' : '#334155'),
              }}
            >
              {image.url ? (
                <img
                  src={image.url}
                  alt={image.alt}
                  loading="lazy"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit:
                      block.fit === 'contain' || block.fit === 'fill' ? block.fit : 'cover',
                    objectPosition: [block.focusX, block.focusY]
                      .map((v) => Math.min(100, Math.max(0, Number(v || 50) || 0)) + '%')
                      .join(' '),
                    zIndex: -2,
                  }}
                />
              ) : null}
              {background && (
                <div
                  aria-hidden
                  style={{
                    position: 'absolute',
                    inset: 0,
                    zIndex: -1,
                    background: /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(overlay)
                      ? overlay
                      : '#00004299',
                  }}
                />
              )}
              {!image.url && (
                <span style={{ padding: '1em', textAlign: 'center' }}>
                  <svg
                    width="44"
                    height="34"
                    viewBox="0 0 44 34"
                    fill="none"
                    stroke="currentColor"
                    aria-hidden
                    style={{ margin: '0 auto 8px' }}
                  >
                    <rect x="1" y="1" width="42" height="32" rx="4" />
                    <circle cx="13" cy="11" r="4" />
                    <path d="M2 29L14 19L21 25L31 13L43 26" />
                  </svg>
                  {asText(block.placeholder)}
                </span>
              )}
              {background && (
                <div style={{ padding: '5%', textAlign: 'center' }}>
                  {block.headline ? (
                    <h2 style={{ color: 'inherit', fontSize: 'clamp(1.5rem,4vw,4rem)' }}>
                      {text('headline')}
                    </h2>
                  ) : null}
                  {text('summary')}
                </div>
              )}
            </div>
            {caption && <figcaption>{caption}</figcaption>}
          </figure>
        )
      }
      return image.url ? (
        <figure className={styles.figure}>
          <img src={image.url} alt={image.alt} loading="lazy" />
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      ) : (
        placeholder('Choose an image')
      )
    }
    case 'sectionGallery':
      return (
        <div className={styles.gallery}>
          {Array.isArray(block.images) && block.images.length
            ? block.images.map((entry, index) => {
                const image = resource(resolveMedia(entry))
                return image.url ? (
                  <img key={index} src={image.url} alt={image.alt} loading="lazy" />
                ) : null
              })
            : placeholder('Choose gallery images')}
        </div>
      )
    case 'sectionVideo': {
      const embed = sectionYouTubeEmbed(block.youtubeUrl)
      const video = resource(resolveMedia(block.file))
      if (!embed && !video.url) return placeholder('Choose a video or enter a YouTube URL')
      return (
        <figure className={styles.figure}>
          {embed ? (
            <iframe
              className={styles.videoEmbed}
              src={embed}
              title={caption || 'YouTube video'}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
            />
          ) : (
            <video src={video.url} controls preload="metadata" aria-label={caption || 'Video'} />
          )}
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      )
    }
    case 'sectionLink':
    case 'sectionButton':
    case 'sectionDocument': {
      const url =
        block.blockType === 'sectionDocument'
          ? resource(resolveMedia(block.file)).url
          : safeSectionURL(block.url)
      const className = block.blockType === 'sectionButton' ? styles.button : styles.link
      const label = text('text')
      if (editing) return <span className={className}>{label || 'Link label'}</span>
      return url ? (
        <a className={className} href={url}>
          {label || (block.blockType === 'sectionDocument' ? 'Open document' : url)}
        </a>
      ) : null
    }
    case 'sectionIcon':
      return (
        <span className={styles.icon}>
          <SectionIcon symbol={block.symbol} size={block.size} color={block.color} /> {text('text')}
        </span>
      )
    case 'sectionDivider':
      return <hr className={styles.divider} />
    case 'sectionForm':
      if (
        !['appearance', 'density', 'radius', 'buttonWidth'].some(
          (k) => block[k] && block[k] !== 'site',
        ) &&
        !['surface', 'accent', 'labelColor', 'buttonText', 'ink'].some((k) => hex(block[k])) &&
        (!block.arrangement || block.arrangement === 'site') &&
        (!block.submitAlign || block.submitAlign === 'site') &&
        !(Array.isArray(block.fieldStyles) && block.fieldStyles.length)
      )
        return form ? <>{form}</> : placeholder('Select a form')
      return form ? (
        <div
          className={styles.formSkin}
          data-layout={asText(block.arrangement)}
          data-align={asText(block.submitAlign)}
          data-look={asText(block.appearance)}
          style={
            {
              '--wg-form-accent': hex(block.accent),
              '--wg-form-button-ink': hex(block.buttonText),
              '--wg-form-surface': hex(block.surface),
              '--wg-form-ink': hex(block.ink),
              '--wg-form-label': hex(block.labelColor),
              '--wg-form-space':
                block.density === 'compact'
                  ? '8px'
                  : block.density === 'roomy'
                    ? '24px'
                    : undefined,
              '--wg-form-radius': ['0', '6', '12', '24'].includes(asText(block.radius))
                ? asText(block.radius) + 'px'
                : undefined,
              '--wg-form-submit-width':
                block.buttonWidth === 'full'
                  ? '100%'
                  : block.buttonWidth === 'fit'
                    ? 'fit-content'
                    : undefined,
            } as CSSProperties
          }
        >
          {form}
        </div>
      ) : (
        placeholder('Select a form')
      )
    default:
      return null
  }
}
