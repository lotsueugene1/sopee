/** The wide sidebar's collapsed state, shared so the search panel can start at its edge */
export function useSidebarCollapsed() {
  return useState('sp-sidebar-collapsed', () => false)
}
