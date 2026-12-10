import { KEY, THEME_KEY, THEMES } from '~/config/theme'
import type { Appearance, ThemeId } from '~/config/theme'

export type { Appearance, ThemeId, ThemeOption } from '~/config/theme'
export { THEMES } from '~/config/theme'

export function useTheme() {
  const appearance = useState<Appearance>('appearance', () => 'system')
  const theme = useState<ThemeId>('theme', () => 'default')

  const apply = () => {
    if (import.meta.server) return
    const option = THEMES.find((t) => t.id === theme.value)
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const dark = option?.forces ? option.forces === 'dark' : appearance.value === 'dark' || (appearance.value === 'system' && systemDark)
    const html = document.documentElement
    html.classList.toggle('dark', dark)
    if (theme.value === 'default') delete html.dataset.theme
    else html.dataset.theme = theme.value
  }

  const setAppearance = (value: Appearance) => {
    appearance.value = value
    localStorage.setItem(KEY, value)
    apply()
  }

  const setTheme = (value: ThemeId) => {
    theme.value = value
    localStorage.setItem(THEME_KEY, value)
    apply()
  }

  const hydrate = () => {
    appearance.value = (localStorage.getItem(KEY) as Appearance) || 'system'
    theme.value = (localStorage.getItem(THEME_KEY) as ThemeId) || 'default'
    apply()
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply)
  }

  return { appearance, theme, setAppearance, setTheme, hydrate, forced: computed(() => THEMES.find((t) => t.id === theme.value)?.forces) }
}
