export interface Crumb {
  label: string
  to?: string
}

export interface CrumbContext {
  params: Record<string, string | string[]>
  sopee: ReturnType<typeof useSopee>
  /** A training's title, once its page has read it */
  training: (id: string) => string | undefined
}

/**
 * Pages declare crumbs in `definePageMeta({ crumbs })`, never by writing shared state during
 * render. The header renders before the page on the server, so state a page sets in setup
 * would be missing from the server HTML and the trail would mismatch on hydration.
 */
export type CrumbSpec = Crumb[] | ((ctx: CrumbContext) => Crumb[])

declare module '#app' {
  interface PageMeta {
    crumbs?: CrumbSpec
  }
}

export function useCrumbs() {
  const route = useRoute()
  const sopee = useSopee()
  const trainingTitles = useTrainingTitles()
  const training = (id: string) => trainingTitles.value[id]
  return computed<Crumb[]>(() => {
    const spec = route.meta.crumbs
    if (!spec) return []
    return typeof spec === 'function' ? spec({ params: route.params, sopee, training }) : spec
  })
}
