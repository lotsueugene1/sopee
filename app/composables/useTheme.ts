import { KEY, THEME_KEY, THEMES, resolveLook } from '~/config/theme'
import type { Appearance, ThemeId } from '~/config/theme'

export type { Appearance, ThemeId, ThemeOption } from '~/config/theme'
export { THEMES } from '~/config/theme'

export function useTheme() {
  const appearance = useState<Appearance>('appearance', () => 'system')
  const theme = useState<ThemeId>('theme', () => 'default')
  // on while a page with the sign-in look is showing (see SIGN_IN_PATHS)
  const systemOnly = useState<boolean>('theme-system-only', () => false)

  const apply = () => {
    if (import.meta.server) return
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
    const look = resolveLook({ appearance: appearance.value, theme: theme.value, systemDark, followSystem: systemOnly.value })
    const html = document.documentElement
    html.classList.toggle('dark', look.dark)
    if (look.theme === 'default') delete html.dataset.theme
    else html.dataset.theme = look.theme
  }

  /** Follow only the computer's setting, ignoring the saved choices, until switched off again */
  const followSystem = (on: boolean) => {
    systemOnly.value = on
    apply()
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

  return { appearance, theme, setAppearance, setTheme, hydrate, followSystem, forced: computed(() => THEMES.find((t) => t.id === theme.value)?.forces) }
}
