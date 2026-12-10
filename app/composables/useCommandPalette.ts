/** One command palette for the whole shell: the sidebar search, the header button and ⌘K all open it. */
export function useCommandPalette() {
  const open = useState('sp-command-palette', () => false)
  return { open, show: () => (open.value = true) }
}
