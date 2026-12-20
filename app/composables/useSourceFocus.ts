import type { InjectionKey } from 'vue'

/** On a decision's page, a change can highlight the source messages it rests on */
export interface SourceFocus {
  /** Each source message's number in the list, from 1 */
  numbers: ComputedRef<Map<string, number>>
  /** The change whose sources are highlighted */
  on: Ref<string | null>
  lit: Ref<Set<string>>
  toggle: (change: string, messageIds: string[]) => void
}
const SOURCE_FOCUS: InjectionKey<SourceFocus> = Symbol('source-focus')
export const SOURCE_LIST_ID = 'source-messages'
export const sourceElementId = (messageId: string) => `source-${messageId}`

/** `listed`: the source messages' ids, in the order the list shows them */
export function provideSourceFocus(listed: () => string[]) {
  const numbers = computed(() => new Map(listed().map((id, i) => [id, i + 1])))
  const on = ref<string | null>(null)
  const lit = ref(new Set<string>())
  function toggle(change: string, messageIds: string[]) {
    if (on.value === change) {
      on.value = null
      lit.value = new Set()
      return
    }
    on.value = change
    lit.value = new Set(messageIds)
    const first = listed().find((id) => lit.value.has(id))
    if (!first) return
    nextTick(() => {
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      document.getElementById(sourceElementId(first))?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
    })
  }
  const focus: SourceFocus = { numbers, on, lit, toggle }
  provide(SOURCE_FOCUS, focus)
  return focus
}

export const useSourceFocus = () => inject(SOURCE_FOCUS, null)
