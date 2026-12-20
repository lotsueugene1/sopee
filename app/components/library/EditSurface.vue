<script setup lang="ts">
import { X } from 'lucide-vue-next'

/*
 * The document editor as it sits on the document's page. The section someone chose to change is
 * highlighted in blue while they edit; they can still edit anywhere else.
 */
const { markdown } = defineProps<{ markdown: string }>()
/** The highlighted section, by its place in the document (the lead text, if any, is 0) */
const scope = defineModel<number | null>('scope', { default: null })
const emit = defineEmits<{ change: [markdown: string] }>()

const wrap = useTemplateRef<HTMLElement>('wrap')
type Box = { top: number; left: number; width: number; height: number }
const box = ref<Box | null>(null)

const isHeading = (n: Element) => /^H[123]$/.test(n.tagName)
/** The editor's blocks for section i: its heading, through to the block before the next heading */
function blocksOf(i: number): { pm: Element; from: Element; to: Element } | null {
  const pm = wrap.value?.querySelector('.ProseMirror')
  if (!pm) return null
  const kids = [...pm.children]
  const lead = outline(markdown)[0]?.level === 0
  const heads = kids.flatMap((n, k) => (isHeading(n) ? [k] : []))
  const start = lead && i === 0 ? 0 : heads[i - (lead ? 1 : 0)]
  if (start === undefined || !kids[start]) return null
  let end = start
  // An empty last line belongs to nobody
  for (let k = start + 1; k < kids.length && !isHeading(kids[k]!) && !(k === kids.length - 1 && !kids[k]!.textContent?.trim()); k++) end = k
  return { pm, from: kids[start]!, to: kids[end]! }
}

function place() {
  const b = scope.value == null ? null : blocksOf(scope.value)
  const w = wrap.value
  if (!b || !w) return void (box.value = null)
  const wr = w.getBoundingClientRect(), pr = b.pm.getBoundingClientRect(), a = b.from.getBoundingClientRect(), z = b.to.getBoundingClientRect()
  box.value = { top: a.top - wr.top - 14, left: pr.left - wr.left - 18, width: pr.width + 36, height: z.bottom - a.top + 28 }
}
watch(scope, () => nextTick(place))
watch(() => markdown, () => nextTick(place))

/** Scrolls to the highlighted section and puts the cursor at the end of it, or at the start of the document */
function reveal(tries = 20) {
  const pm = wrap.value?.querySelector<HTMLElement>('.ProseMirror')
  if (!pm) return void (tries > 0 && requestAnimationFrame(() => reveal(tries - 1)))
  place()
  const b = scope.value == null ? null : blocksOf(scope.value)
  if (b) {
    ;(b.from as HTMLElement).style.scrollMarginTop = '140px'
    b.from.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  pm.focus({ preventScroll: true })
  const target = b ? b.to : pm.firstElementChild
  if (!target) return
  const r = document.createRange()
  r.selectNodeContents(target)
  r.collapse(!b)
  getSelection()?.removeAllRanges()
  getSelection()?.addRange(r)
}

onMounted(() => {
  const ro = new ResizeObserver(() => place())
  if (wrap.value) ro.observe(wrap.value)
  onBeforeUnmount(() => ro.disconnect())
  reveal()
})
defineExpose({ reveal })
</script>

<template>
  <div ref="wrap" class="relative isolate">
    <div
      v-if="box" class="pointer-events-none absolute -z-10 rounded-xl bg-accent-soft ring-[0.5px] ring-accent-line transition-[top,height] duration-150"
      :style="{ top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` }" aria-hidden="true"
    />
    <div
      v-if="box" class="absolute z-20 flex -translate-y-1/2 items-center gap-1 rounded-full bg-surface-card py-0.5 pr-1 pl-2.5 text-[11.5px] font-medium text-accent-ink shadow-sm ring-[0.5px] ring-accent-line"
      :style="{ top: `${box.top}px`, right: `${(wrap?.clientWidth ?? 0) - box.left - box.width + 12}px` }"
    >
      Changing this section
      <button
        type="button" class="grid size-5 place-items-center rounded-full text-accent-ink/70 hover:bg-accent-soft hover:text-accent-ink"
        title="Edit the whole document instead" aria-label="Edit the whole document instead" @click="scope = null"
      ><X class="size-3" aria-hidden="true" /></button>
    </div>
    <!-- No z-index of its own, so its pinned toolbar stays above the chip when scrolling -->
    <LibraryEditor :markdown="markdown" @change="emit('change', $event)" />
  </div>
</template>
