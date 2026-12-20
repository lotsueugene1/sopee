<script setup lang="ts">
import { Check, ChevronDown, ChevronLeft, Ellipsis, Plus, UserRound, X } from 'lucide-vue-next'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'

/*
 * The one way to choose from a list, everywhere: type to find an option, and where the list allows
 * it, create one or rename one without leaving the picker (an option renamed here is renamed
 * wherever it's used, by whoever owns the list).
 *
 * Triggers: `chips` (chosen values as chips and an Add button), `field` (a form field), `cell`
 * (a compact field for table cells, like the compact selects beside it) and `filter` (a list
 * filter's chip, "Source: Slack, Teams", with a button that removes it; see UiFilters).
 * With `custom`, anything typed can be added as a value (words to look for, job titles).
 * With a `#create` slot, a typed name that matches nothing can be created there (the slot is the
 * form; it calls `done` with the new option's value).
 * With `rename`, each option has an edit button that renames it in place.
 * With `remote`, the page finds the options for what's typed (v-model:query) and the picker shows them as they come.
 */
export interface PickerOption {
  value: string
  label: string
  hint?: string
  initials?: string
  icon?: 'owner'
  /** Labels a chosen value without offering it in the list */
  hidden?: boolean
  /** False when `rename` can't rename this one */
  canRename?: boolean
  /** How many things have it (filters) */
  count?: number
  /** Shown, but can't be chosen */
  disabled?: boolean
}

const model = defineModel<string[]>({ required: true })
const {
  options = [], custom = false, single = false, readonly = false, addLabel = 'Add', placeholder = 'Search', emptyLabel = 'Nothing chosen',
  invalid = false, variant = 'chips', noneLabel, label, noMatchLabel = 'No matches', rename, renameHint, remote = false, describedby,
} = defineProps<{
  options?: PickerOption[]
  custom?: boolean
  single?: boolean
  readonly?: boolean
  addLabel?: string
  placeholder?: string
  emptyLabel?: string
  invalid?: boolean
  variant?: 'chips' | 'field' | 'cell' | 'filter' | 'property'
  /** Single choice: a first row that clears it ("No team") */
  noneLabel?: string
  /** What the field or cell is, for screen readers ("Team for Linda Park") */
  label?: string
  /** Shown when what's typed matches nothing and can't be added */
  noMatchLabel?: string
  /** Renames an option; resolves to an error to show, or null */
  rename?: (value: string, name: string) => Promise<string | null>
  /** A line under the rename field saying what renaming does */
  renameHint?: string
  /** The options are found by the page for what's typed (v-model:query), so the picker doesn't filter them again */
  remote?: boolean
  /** Id of the hint under the field, read with it */
  describedby?: string
}>()
const emit = defineEmits<{ clear: [] }>()
const slots = defineSlots<{ create?: (p: { typed: string; done: (value: string) => void; back: () => void }) => unknown; value?: () => unknown }>()

const open = defineModel<boolean>('open', { default: false })
const query = defineModel<string>('query', { default: '' })
const view = ref<'list' | 'create' | 'edit'>('list')
const searchInput = useTemplateRef<HTMLInputElement>('searchInput')
const editInput = useTemplateRef<HTMLInputElement>('editInput')
function back() {
  view.value = 'list'
  nextTick(() => searchInput.value?.focus())
}
const editing = reactive({ value: '', name: '', error: '', busy: false })
const creating = ref('')
watch(open, (o) => {
  if (o) return
  query.value = ''
  view.value = 'list'
})

const byValue = computed(() => new Map(options.map((o) => [o.value, o])))
const chosen = computed(() => model.value.map((v) => byValue.value.get(v) ?? { value: v, label: v }))
const shown = computed(() => {
  const q = query.value.trim().toLowerCase()
  return options.filter((o) => !o.hidden && (remote || !q || o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q)))
})
const typed = computed(() => query.value.trim().replace(/\s+/g, ' '))
// A short list needs no search box (unless typing is how you add to it)
const searchable = computed(() => remote || custom || !!slots.create || options.filter((o) => !o.hidden).length > 7)
const exists = computed(() => options.some((o) => o.label.toLowerCase() === typed.value.toLowerCase()) || model.value.some((v) => v.toLowerCase() === typed.value.toLowerCase()))
const canAddTyped = computed(() => custom && !!typed.value && !exists.value)
const canCreate = computed(() => !!slots.create && !!typed.value && !exists.value && !readonly)

function choose(value: string) {
  if (single) {
    model.value = value ? [value] : []
    open.value = false
    return
  }
  model.value = model.value.includes(value) ? model.value.filter((v) => v !== value) : [...model.value, value]
}
function addTyped() {
  const parts = query.value.split(',').map((s) => s.trim()).filter(Boolean)
  const next = [...model.value]
  for (const p of parts) {
    const existing = options.find((o) => o.label.toLowerCase() === p.toLowerCase())?.value ?? p
    if (!next.some((v) => v.toLowerCase() === existing.toLowerCase())) next.push(existing)
  }
  model.value = next
  query.value = ''
}
function startCreate() {
  creating.value = typed.value
  view.value = 'create'
}
function created(value: string) {
  query.value = ''
  view.value = 'list'
  if (single) {
    model.value = [value]
    open.value = false
  } else if (!model.value.includes(value)) model.value = [...model.value, value]
}
// Enter takes what's typed as a value where anything can be added; otherwise it picks the option
// typed (or the only one left), and creates one only when nothing on the list matches
function onEnter() {
  if (canAddTyped.value || (custom && query.value.includes(','))) return addTyped()
  const pick = shown.value.find((o) => o.label.toLowerCase() === typed.value.toLowerCase()) ?? (shown.value.length === 1 ? shown.value[0] : undefined)
  if (pick) {
    choose(pick.value)
    query.value = ''
  } else if (canCreate.value && !shown.value.length) startCreate()
}
const remove = (value: string) => (model.value = model.value.filter((v) => v !== value))

function startEdit(o: PickerOption) {
  Object.assign(editing, { value: o.value, name: o.label, error: '', busy: false })
  view.value = 'edit'
  nextTick(() => editInput.value?.select())
}
async function saveEdit() {
  const name = editing.name.trim().replace(/\s+/g, ' ')
  const current = byValue.value.get(editing.value)?.label
  if (!name) return (editing.error = 'Give it a name.')
  if (name === current) return back()
  editing.busy = true
  const error = await rename!(editing.value, name)
  editing.busy = false
  if (error) return (editing.error = error)
  back()
}

const summary = computed(() => chosen.value.map((c) => c.label).join(', '))
const short = computed(() => (chosen.value.length > 2 ? `${chosen.value.slice(0, 2).map((c) => c.label).join(', ')} +${chosen.value.length - 2}` : summary.value))
function clearFilter() {
  model.value = []
  open.value = false
  emit('clear')
}
const TRIGGER: Record<'field' | 'cell' | 'filter' | 'property', string> = {
  field: 'sp-field flex items-center gap-2 text-left',
  cell: 'sp-cell',
  filter: '',
  property: 'sp-property',
}
const ROW = 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-ink-1 outline-none hover:bg-surface-hover focus-visible:bg-surface-hover'
</script>

<template>
  <div class="flex min-w-0 flex-wrap items-center gap-1.5" :class="(variant === 'field' || variant === 'cell') && 'w-full'">
    <template v-if="variant === 'chips'">
      <span
        v-for="c in chosen" :key="c.value"
        class="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-surface-chip pr-1 pl-1 text-[12.5px] text-ink-1 ring-[0.5px] ring-line-card"
        :class="!c.initials && !c.icon && 'pl-2.5'"
      >
        <UiAvatar v-if="c.initials" :initials="c.initials" :size="20" />
        <span v-else-if="c.icon === 'owner'" class="grid size-5 place-items-center rounded-full bg-accent-soft text-accent-ink"><UserRound class="size-3" aria-hidden="true" /></span>
        <span class="truncate" :class="readonly && 'pr-1.5'">{{ c.label }}</span>
        <button v-if="!readonly && !single" type="button" class="grid size-5 place-items-center rounded-full text-ink-4 hover:bg-surface-hover hover:text-ink-1" :aria-label="`Remove ${c.label}`" @click="remove(c.value)">
          <X class="size-3" aria-hidden="true" />
        </button>
      </span>
      <span v-if="!chosen.length && readonly" class="text-[12.5px] text-ink-4">{{ emptyLabel }}</span>
    </template>
    <span v-else-if="readonly" class="min-w-0 truncate text-[13px]" :class="chosen.length ? 'text-ink-2' : 'text-ink-4'"><span v-if="label" class="sr-only">{{ label }}: </span>{{ summary || emptyLabel }}</span>

    <PopoverRoot v-if="!readonly" v-model:open="open">
      <PopoverTrigger
        v-if="variant === 'chips'"
        class="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-medium text-ink-3 ring-[0.5px] ring-line-field hover:bg-surface-hover hover:text-ink-1"
        :class="invalid && !chosen.length && 'text-bad! ring-bad!'"
      >
        <Plus v-if="!single || !chosen.length" class="size-3.5" aria-hidden="true" />{{ single && chosen.length ? 'Change' : addLabel }}
      </PopoverTrigger>
      <span v-else-if="variant === 'filter'" class="inline-flex h-7 max-w-full items-center rounded-full bg-surface-chip text-[12.5px] ring-[0.5px] ring-line-card has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-accent/40">
        <PopoverTrigger class="flex h-full min-w-0 items-center gap-1 rounded-l-full pr-1 pl-2.5 outline-none hover:bg-surface-hover data-[state=open]:bg-surface-hover" :aria-label="`${label}: ${summary || 'any'}. Change`">
          <span class="shrink-0 text-ink-3">{{ label }}:</span>
          <span class="min-w-0 max-w-[220px] truncate font-medium text-ink-1">{{ short || 'Any' }}</span>
          <ChevronDown class="size-3 shrink-0 text-ink-4" aria-hidden="true" />
        </PopoverTrigger>
        <button type="button" class="mr-0.5 grid size-6 shrink-0 place-items-center rounded-full text-ink-4 outline-none hover:bg-surface-hover hover:text-ink-1" :aria-label="`Remove the ${label} filter`" @click="clearFilter">
          <X class="size-3" aria-hidden="true" />
        </button>
      </span>
      <PopoverTrigger v-else :class="[TRIGGER[variant], invalid && !chosen.length && 'border-bad!']" :aria-label="label ? `${label}: ${summary || emptyLabel}. Change` : undefined" :aria-describedby="describedby">
        <slot v-if="variant === 'property'" name="value">
          <UiAvatar v-if="chosen[0]?.initials" :initials="chosen[0].initials" :size="20" />
          <span class="min-w-0 truncate" :class="!chosen.length && 'text-ink-4'">{{ summary || emptyLabel }}</span>
        </slot>
        <template v-else>
          <span v-if="(variant === 'cell' || variant === 'field') && slots.value" class="flex min-w-0 flex-1 items-center gap-2"><slot name="value" /></span>
          <span v-else class="min-w-0 flex-1 truncate" :class="!chosen.length && 'text-ink-4'">{{ summary || emptyLabel }}</span>
          <ChevronDown :class="variant === 'cell' ? 'size-3.5' : 'size-4'" class="shrink-0 text-ink-4" aria-hidden="true" />
        </template>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent align="start" :side-offset="6" class="z-50 w-72 rounded-card bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
          <!-- Rename one option, in place -->
          <form v-if="view === 'edit'" class="flex flex-col gap-2 p-1" @submit.prevent="saveEdit">
            <div class="flex items-center gap-1">
              <UiButton type="button" size="sm" variant="ghost" icon aria-label="Back to the list" @click="back"><ChevronLeft aria-hidden="true" /></UiButton>
              <input ref="editInput" v-model="editing.name" class="sp-field h-8" maxlength="80" aria-label="New name" @keydown.esc.prevent.stop="back">
            </div>
            <p v-if="renameHint" class="px-1 text-[11.5px]/4 text-ink-4">{{ renameHint }}</p>
            <p v-if="editing.error" class="px-1 text-[12px] text-bad" role="alert">{{ editing.error }}</p>
            <div class="flex justify-end">
              <UiButton size="sm" variant="primary" type="submit" :disabled="editing.busy">{{ editing.busy ? 'Saving…' : 'Rename' }}</UiButton>
            </div>
          </form>

          <!-- Create one that needs more than a name -->
          <div v-else-if="view === 'create' && slots.create" class="p-1">
            <slot name="create" :typed="creating" :done="created" :back="back" />
          </div>

          <template v-else>
            <input
              v-if="searchable" ref="searchInput" v-model="query" class="sp-field mb-1 h-8" :placeholder="placeholder" :aria-label="placeholder"
              @keydown.enter.prevent="onEnter"
            >
            <ul class="max-h-64 overflow-y-auto" role="listbox" :aria-multiselectable="!single">
              <li v-if="noneLabel && single && !typed" role="option" :aria-selected="!model.length">
                <button type="button" :class="ROW" @click="choose('')">
                  <span class="min-w-0 flex-1 truncate text-ink-3">{{ noneLabel }}</span>
                  <Check v-if="!model.length" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                </button>
              </li>
              <li v-for="o in shown" :key="o.value" role="option" :aria-selected="model.includes(o.value)" :aria-disabled="o.disabled || undefined" class="group/option relative">
                <button
                  type="button" :disabled="o.disabled" :class="[ROW, rename && o.canRename !== false && 'pr-9', o.count === 0 && !model.includes(o.value) && 'text-ink-4!', o.disabled && 'cursor-not-allowed text-ink-4! hover:bg-transparent']"
                  @click="choose(o.value)"
                >
                  <UiAvatar v-if="o.initials" :initials="o.initials" :size="22" />
                  <span v-else-if="o.icon === 'owner'" class="grid size-5.5 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink"><UserRound class="size-3" aria-hidden="true" /></span>
                  <span class="min-w-0 flex-1">
                    <span class="block truncate">{{ o.label }}</span>
                    <span v-if="o.hint" class="block truncate text-[11.5px] text-ink-4">{{ o.hint }}</span>
                  </span>
                  <span v-if="o.count !== undefined" class="shrink-0 font-mono text-[11.5px] text-ink-4 tabular-nums">{{ o.count }}</span>
                  <Check v-if="model.includes(o.value)" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                  <span v-else-if="o.count !== undefined" class="size-3.5 shrink-0" aria-hidden="true" />
                </button>
                <button
                  v-if="rename && o.canRename !== false" type="button" :aria-label="`Rename ${o.label}`" @click="startEdit(o)"
                  class="absolute top-1/2 right-1 grid size-6 -translate-y-1/2 place-items-center rounded text-ink-4 opacity-0 transition-opacity group-hover/option:opacity-100 hover:bg-surface-raised hover:text-ink-1 focus-visible:opacity-100 pointer-coarse:opacity-100"
                >
                  <Ellipsis class="size-3.5" aria-hidden="true" />
                </button>
              </li>
              <li v-if="canAddTyped">
                <button type="button" :class="ROW" @click="addTyped">
                  <Plus class="size-3.5 text-ink-4" aria-hidden="true" /> Add “{{ typed }}”
                </button>
              </li>
              <li v-if="canCreate">
                <button type="button" :class="ROW" @click="startCreate">
                  <Plus class="size-3.5 shrink-0 text-ink-4" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate">Create “{{ typed }}”</span>
                </button>
              </li>
              <li v-if="!shown.length && !canAddTyped && !canCreate" class="px-2 py-2 text-[12.5px] text-ink-4">
                {{ custom ? 'Type, then press Enter. Separate several with commas.' : noMatchLabel }}
              </li>
            </ul>
          </template>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </div>
</template>
