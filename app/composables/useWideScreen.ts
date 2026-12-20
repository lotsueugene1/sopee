/** Wide enough for the sidebar to sit beside the page */
export function useWideScreen() {
  const wide = ref(false)
  onMounted(() => {
    const media = matchMedia('(min-width: 1024px)')
    const set = () => (wide.value = media.matches)
    set()
    media.addEventListener('change', set)
    onBeforeUnmount(() => media.removeEventListener('change', set))
  })
  return wide
}
