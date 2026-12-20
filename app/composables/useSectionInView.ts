/** Which of a page's sections is being read as it scrolls inside the layout's <main>, and `go` to scroll to one */
export function useSectionInView(ids: () => string[]) {
  const inView = ref<string | null>(null)
  // A picked section stays the one shown until the reader scrolls: a short last section can't reach the top
  let pinned = false
  const main = () => document.getElementById('main')

  function spy() {
    const m = main()
    const list = ids()
    if (pinned || !m || !list.length) return
    const line = m.getBoundingClientRect().top + 96
    let at = list[0]!
    for (const id of list) {
      const el = document.getElementById(id)
      if (el && el.getBoundingClientRect().top <= line) at = id
    }
    if (m.scrollTop > 0 && m.scrollTop + m.clientHeight >= m.scrollHeight - 2) at = list.at(-1)!
    inView.value = at
  }

  function go(id: string) {
    const el = document.getElementById(id)
    if (!el) return
    pinned = true
    inView.value = id
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  let frame = 0
  const onScroll = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(spy)
  }
  const unpin = () => {
    if (!pinned) return
    pinned = false
    spy()
  }
  const READER = ['wheel', 'touchstart', 'pointerdown'] as const
  onMounted(() => {
    const m = main()
    m?.addEventListener('scroll', onScroll, { passive: true })
    for (const type of READER) m?.addEventListener(type, unpin, { passive: true })
    window.addEventListener('keydown', unpin)
  })
  onBeforeUnmount(() => {
    const m = main()
    m?.removeEventListener('scroll', onScroll)
    for (const type of READER) m?.removeEventListener(type, unpin)
    window.removeEventListener('keydown', unpin)
    cancelAnimationFrame(frame)
  })
  watch(() => ids().join(), () => nextTick(spy), { flush: 'post', immediate: true })

  return { inView: readonly(inView), go }
}
