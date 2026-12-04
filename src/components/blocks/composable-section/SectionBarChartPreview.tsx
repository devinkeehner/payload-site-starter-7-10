import { formatChartValue, readChartBars } from './chartData'
import styles from './section.module.css'

export function SectionBarChartPreview({ block }: { block: Record<string, unknown> }) {
  const bars = readChartBars(block.bars)
  if (!bars.length) return <p>Add labeled values to preview the chart.</p>
  const max = Math.max(1, ...bars.map(bar => bar.value))
  const horizontal = block.orientation === 'horizontal'
  return <figure className={styles.barChart}>
    <figcaption>
      {typeof block.title === 'string' && block.title && <h3>{block.title}</h3>}
      {typeof block.description === 'string' && <p>{block.description}</p>}
    </figcaption>
    <ul className={styles.chartPreview} data-horizontal={horizontal || undefined} aria-label="Chart values">
      {bars.map(bar => <li key={bar.key}>
        <span className={styles.barTrack}>
          <span className={styles.barFill} style={{
            backgroundColor: bar.color.fill,
            [horizontal ? 'width' : 'height']: `${bar.value / max * 100}%`,
          }} />
        </span>
        <span>{bar.label}</span>
        <strong>{formatChartValue(bar.value, block.format)}<span className="sr-only"> ({bar.color.label})</span></strong>
      </li>)}
    </ul>
  </figure>
}
