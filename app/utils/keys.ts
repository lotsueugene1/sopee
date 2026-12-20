// One notation for every shortcut: "Mod+Shift+Z" shows as ⌘⇧Z on a Mac and Ctrl+Shift+Z elsewhere.
// "Mod" matches the editor's own name for that key.
const MAC: Record<string, string> = { Mod: '⌘', Shift: '⇧', Alt: '⌥' }
const OTHER: Record<string, string> = { Mod: 'Ctrl' }

/** Same check the editor uses, so both agree on ⌘ */
export const onMac = () => import.meta.client && /Mac|iPhone|iPad/.test(navigator.userAgent)

export const keyCaps = (combo: string, mac = onMac()) => combo.split('+').map((k) => (mac ? MAC[k] : OTHER[k]) ?? k)

export const keys = (combo: string, mac = onMac()) => keyCaps(combo, mac).join(mac ? '' : '+')
