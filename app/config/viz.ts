/*
 * Categorical series palette: first three slots of the dataviz reference
 * palette, validated on Sopee's card surfaces (#ffffff light, #1a1a1a dark):
 * worst adjacent CVD ΔE 12.6 light / 12.8 dark, normal-vision ΔE ≥ 27.
 * Light-mode orange and aqua sit under 3:1 on white, so every chart ships
 * a legend and a table view. Assign in fixed order; never cycle.
 */
export const SERIES = {
  light: ['#257de0', '#f47230', '#00b894'],
  dark: ['#338ced', '#e76624', '#00a888'],
} as const

/** Stable series → slot mapping, so a filter never repaints the survivors */
export const SOURCE_SLOT: Record<string, number> = { slack: 0, meeting: 1, teams: 2 }
