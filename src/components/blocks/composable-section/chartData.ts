export const chartBarColors = {
  blue: { label: 'Blue', fill: '#345aa8' },
  navy: { label: 'Navy', fill: '#000042' },
  red: { label: 'Red', fill: '#a71e22' },
}

export function resolveChartBarColor(color: unknown, legacyHighlight: unknown): keyof typeof chartBarColors {
  if (typeof color === 'string' && Object.hasOwn(chartBarColors, color)) return color as keyof typeof chartBarColors
  return legacyHighlight === true ? 'red' : 'blue'
}

export function readChartBars(value: unknown) {
  if (!Array.isArray(value)) return []
  return value.flatMap((row, index) => {
    if (!row || typeof row.label !== 'string' || !row.label.trim() ||
        typeof row.value !== 'number' || !Number.isFinite(row.value) || row.value < 0) return []
    const color = chartBarColors[resolveChartBarColor(row.color, row.highlight)]
    return [{ key: String(row.id ?? index), label: row.label, value: row.value, color }]
  })
}

export function formatChartValue(value: number, format: unknown, compact = false) {
  return new Intl.NumberFormat('en-US', {
    ...(format === 'dollars' ? { style: 'currency', currency: 'USD', minimumFractionDigits: 0 } : {}),
    maximumFractionDigits: compact ? 1 : 2,
    ...(compact ? { notation: 'compact' } : {}),
  }).format(value)
}
