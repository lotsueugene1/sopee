export type Appearance = 'light' | 'dark' | 'system'
export type ThemeId = 'default' | 'nord' | 'dracula' | 'gruvbox' | 'catppuccin' | 'rose-pine' | 'solarized' | 'high-contrast'

export interface ThemeOption {
  id: ThemeId
  name: string
  /** a theme built for one appearance forces it */
  forces?: 'light' | 'dark'
  swatch: [string, string, string]
}

export const THEMES: ThemeOption[] = [
  { id: 'default', name: 'Sopee', swatch: ['#ffffff', '#151515', '#3361ff'] },
  { id: 'nord', name: 'Nord', forces: 'dark', swatch: ['#2e3440', '#eceff4', '#88c0d0'] },
  { id: 'dracula', name: 'Dracula', forces: 'dark', swatch: ['#282a36', '#f8f8f2', '#bd93f9'] },
  { id: 'gruvbox', name: 'Gruvbox', forces: 'dark', swatch: ['#282828', '#ebdbb2', '#fabd2f'] },
  { id: 'catppuccin', name: 'Catppuccin', forces: 'dark', swatch: ['#1e1e2e', '#cdd6f4', '#b4befe'] },
  { id: 'rose-pine', name: 'Rosé Pine', forces: 'dark', swatch: ['#191724', '#e0def4', '#c4a7e7'] },
  { id: 'solarized', name: 'Solarized', forces: 'light', swatch: ['#fdf6e3', '#073642', '#268bd2'] },
  { id: 'high-contrast', name: 'High contrast', forces: 'dark', swatch: ['#000000', '#ffffff', '#ffd60a'] },
]

export const KEY = 'sopee:appearance'
export const THEME_KEY = 'sopee:theme'

/**
 * The pages with the sign-in look (layout 'auth'). Whoever is on them can't reach the Light/Dark
 * setting, so they follow the computer's setting and the plain Sopee colours. The layout switches
 * this on and off as people move between pages; this list is only for the first paint, and a unit
 * test checks it names exactly the pages that use the layout.
 */
export const SIGN_IN_PATHS = /^\/(?:login|forgot-password|reset-password|unsubscribe|onboarding|verify(?:\/[^/]+)?|invite\/[^/]+)\/?$/

/** Light or dark, and which colour theme, from the saved choices and the computer's setting */
export function resolveLook(o: { appearance: Appearance; theme: ThemeId; systemDark: boolean; followSystem: boolean }): { dark: boolean; theme: ThemeId } {
  if (o.followSystem) return { dark: o.systemDark, theme: 'default' }
  const forces = THEMES.find((t) => t.id === o.theme)?.forces
  return { dark: forces ? forces === 'dark' : o.appearance === 'dark' || (o.appearance === 'system' && o.systemDark), theme: o.theme }
}

/** Runs before first paint (see nuxt.config head script) so there is no flash. */
export const THEME_BOOT_SCRIPT = `(function(){try{var a=localStorage.getItem('${KEY}')||'system';var t=localStorage.getItem('${THEME_KEY}')||'default';if(/${SIGN_IN_PATHS.source}/.test(location.pathname)){a='system';t='default'}var forced={nord:1,dracula:1,gruvbox:1,catppuccin:1,'rose-pine':1,'high-contrast':1};var dark=t in forced?true:t==='solarized'?false:a==='dark'||(a==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var h=document.documentElement;h.classList.toggle('dark',dark);if(t!=='default')h.dataset.theme=t;}catch(e){}})()`
