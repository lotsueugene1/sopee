/**
 * Drag-to-reorder for a list, started from a handle (native HTML drag and drop). The handle also
 * moves its item with the arrow keys, for keyboards and screen readers. `scope` keeps nested lists
 * apart, so dragging a step doesn't move the rule around it.
 */
export function useDragSort(scope: string, move: (from: number, to: number) => void) {
  const type = `application/x-sopee-${scope}`
  const armed = ref<number | null>(null)
  const dragging = ref<number | null>(null)
  const over = ref<number | null>(null)
  const ours = (e: DragEvent) => dragging.value !== null && !!e.dataTransfer?.types.includes(type)
  function end() {
    dragging.value = null
    over.value = null
    armed.value = null
  }
  /** Bind on each list item. */
  function item(i: number) {
    return {
      draggable: armed.value === i,
      onDragstart: (e: DragEvent) => {
        if (armed.value !== i) return
        e.stopPropagation()
        dragging.value = i
        e.dataTransfer?.setData(type, String(i))
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      },
      onDragover: (e: DragEvent) => {
        if (!ours(e)) return
        e.preventDefault()
        e.stopPropagation()
        over.value = i
      },
      onDrop: (e: DragEvent) => {
        if (!ours(e)) return
        e.preventDefault()
        e.stopPropagation()
        if (dragging.value !== i) move(dragging.value!, i)
        end()
      },
      onDragend: (e: DragEvent) => {
        e.stopPropagation()
        end()
      },
    }
  }
  /** Bind on the item's handle. */
  function handle(i: number, count: number) {
    return {
      onPointerdown: () => (armed.value = i),
      onPointerup: () => dragging.value === null && (armed.value = null),
      onKeydown: (e: KeyboardEvent) => {
        if (e.key === 'ArrowUp' && i > 0) {
          e.preventDefault()
          move(i, i - 1)
        } else if (e.key === 'ArrowDown' && i < count - 1) {
          e.preventDefault()
          move(i, i + 1)
        }
      },
    }
  }
  return { item, handle, dragging, over }
}
