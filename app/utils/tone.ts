import type { Tone } from '#shared/types/sopee'

const INK: Partial<Record<Tone, string>> = { neutral: 'var(--ink-2)', accent: 'var(--accent-ink)', idle: 'var(--ink-3)' }
/** The ink a tone draws in: a pill's text and icon, or an icon on its own */
export const toneInk = (tone: Tone) => INK[tone] ?? `var(--${tone})`
