import { SERIES } from '~/config/viz'

export interface VizTokens {
  dark: boolean
  surface: string
  ink1: string
  ink3: string
  ink4: string
  grid: string
  axis: string
  series: readonly string[]
  font: string
}

/** Chart colours resolved from the live token layer; updates on theme change. */
export function useVizTokens() {
  const tokens = shallowRef<VizTokens | null>(null)

  const read = () => {
    const html = document.documentElement
    const css = getComputedStyle(html)
    const v = (name: string) => css.getPropertyValue(name).trim()
    const dark = html.classList.contains('dark')
    tokens.value = {
      dark,
      surface: v('--surface-card'),
      ink1: v('--ink-1'),
      ink3: v('--ink-3'),
      ink4: v('--ink-4'),
      grid: v('--line-soft'),
      axis: v('--line-strong'),
      series: dark ? SERIES.dark : SERIES.light,
      font: 'Geist, ui-sans-serif, system-ui, sans-serif',
    }
  }

  onMounted(() => {
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    onBeforeUnmount(() => observer.disconnect())
  })

  return tokens
}
