import type { VizTokens } from '~/composables/useVizTokens'

/** Tooltip body built with textContent, never innerHTML: labels are data. */
export function tooltipBody(t: VizTokens, heading: string, rows: { color: string; label: string; value: string }[]): HTMLElement {
  const root = document.createElement('div')
  root.style.cssText = `font-family:${t.font};min-width:140px`
  const h = document.createElement('div')
  h.textContent = heading
  h.style.cssText = `font-size:11px;color:${t.ink4};margin-bottom:6px`
  root.appendChild(h)
  for (const r of rows) {
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;align-items:center;gap:8px;line-height:20px'
    const key = document.createElement('span')
    key.style.cssText = `width:10px;height:2px;border-radius:2px;background:${r.color};flex-shrink:0`
    const value = document.createElement('strong')
    value.textContent = r.value
    value.style.cssText = `font-size:13px;font-weight:600;color:${t.ink1};font-variant-numeric:tabular-nums`
    const name = document.createElement('span')
    name.textContent = r.label
    name.style.cssText = `font-size:12px;color:${t.ink3}`
    row.append(key, value, name)
    root.appendChild(row)
  }
  return root
}

/** Shared chrome: hairline solid grid, recessive axes, text in ink tokens */
export function baseChrome(t: VizTokens) {
  return {
    animationDuration: 300,
    textStyle: { fontFamily: t.font, color: t.ink3 },
    tooltip: {
      backgroundColor: t.surface,
      borderColor: t.grid,
      borderWidth: 1,
      padding: [8, 10],
      extraCssText: 'box-shadow: 0 8px 24px rgb(0 0 0 / 0.14); border-radius: 8px;',
    },
    axisLine: { lineStyle: { color: t.axis, width: 1 } },
    splitLine: { lineStyle: { color: t.grid, width: 1, type: 'solid' as const } },
    axisLabel: { color: t.ink4, fontSize: 11, fontFamily: t.font },
  }
}

export interface ColumnSeries {
  label: string
  color: string
  values: number[]
}

export function columnChart(t: VizTokens, o: {
  labels: string[]
  series: ColumnSeries[]
  stacked?: boolean
  heading: (i: number) => string
  format?: (v: number) => string
  axis?: (v: number) => string
  /** Whole numbers on the value axis unless false, e.g. for money */
  whole?: boolean
  left?: number
}) {
  const c = baseChrome(t)
  const format = o.format ?? String
  return {
    ...c,
    grid: { left: o.left ?? 32, right: 12, top: 16, bottom: 28 },
    tooltip: {
      ...c.tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: t.grid, opacity: 0.6 } },
      formatter: (params: { dataIndex: number }[]) => {
        const i = params[0]!.dataIndex
        return tooltipBody(t, o.heading(i), o.series.map((s) => ({ color: s.color, label: s.label, value: format(s.values[i]!) })))
      },
    },
    xAxis: { type: 'category', data: o.labels, axisLine: c.axisLine, axisTick: { show: false }, axisLabel: c.axisLabel },
    yAxis: {
      type: 'value',
      ...(o.whole === false ? {} : { minInterval: 1 }),
      axisLabel: o.axis ? { ...c.axisLabel, formatter: o.axis } : c.axisLabel,
      splitLine: c.splitLine,
      axisLine: { show: false },
    },
    series: o.series.map((s, si) => ({
      name: s.label,
      type: 'bar',
      // Side by side, the bars of one category touch, and their borders make the gap between them
      ...(o.stacked ? { stack: 'total' } : { barGap: '0%' }),
      barMaxWidth: 24,
      emphasis: { focus: 'none', itemStyle: { opacity: 0.85 } },
      itemStyle: { color: s.color, borderColor: t.surface, borderWidth: 1 },
      data: s.values.map((v, i) => {
        const rounded = o.stacked ? o.series.map((x) => x.values[i]!).findLastIndex((x) => x > 0) === si : true
        // Nothing is drawn for a 0: its border alone would cut a gap in the baseline
        return { value: v, itemStyle: { borderRadius: rounded ? [4, 4, 0, 0] : 0, ...(v === 0 ? { borderWidth: 0 } : {}) } }
      }),
    })),
  }
}
