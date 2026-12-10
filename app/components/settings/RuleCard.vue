<script setup lang="ts">
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Copy, Ellipsis, GripVertical, Info, Pencil, Plus, Trash2, TriangleAlert, X } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import {
  CHANGE_TYPES, CONDITION_FIELDS, SOURCES, describeCondition, newId, stepName,
  type ApprovalRule, type Condition, type ConditionField,
} from '#shared/workflow'
import type { PickerOption } from '~/components/ui/Picker.vue'

/** One approval rule: when its conditions hold, its steps approve the change. */
export interface RuleNote { tone: 'bad' | 'warn' | 'info'; text: string }

const rule = defineModel<ApprovalRule>({ required: true })
const collapsed = defineModel<boolean>('collapsed', { default: false })
const { index, count, people, teams, docs, readonly = false, matched = false, notes = [], flaggedSteps = [], flaggedConditions = new Set<string>(), handle = {} } = defineProps<{
  index: number
  count: number
  people: PickerOption[]
  /** Team names in use, offered alongside the departments */
  teams: string[]
  docs: PickerOption[]
  readonly?: boolean
  matched?: boolean
  notes?: RuleNote[]
  flaggedSteps?: string[]
  flaggedConditions?: Set<string>
  /** Drag-handle bindings from the list. */
  handle?: Record<string, unknown>
}>()
const emit = defineEmits<{ move: [by: -1 | 1]; duplicate: []; remove: [] }>()

const docTitle = (id: string) => docs.find((o) => o.value === id)?.label
const nameOf = (id: string) => people.find((o) => o.value === id)?.label
const FIELD_ORDER = Object.keys(CONDITION_FIELDS) as ConditionField[]
const CONFIDENCE = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95]
const sourceOptions: PickerOption[] = Object.entries(SOURCES).map(([value, label]) => ({ value, label }))
const typeOptions: PickerOption[] = Object.entries(CHANGE_TYPES).map(([value, t]) => ({ value, label: t.label, hint: t.hint }))

function valueProps(field: ConditionField) {
  if (field === 'document') return { options: docs, addLabel: 'Add SOP', placeholder: 'Find an SOP' }
  if (field === 'source') return { options: sourceOptions, addLabel: 'Add source', placeholder: 'Find a source' }
  if (field === 'change_type') return { options: typeOptions, addLabel: 'Add type', placeholder: 'Find a type' }
  return { options: [], custom: true, addLabel: 'Add word', placeholder: 'A word or phrase' }
}
const condition = (field: ConditionField): Condition => ({ id: newId('cond'), field, values: field === 'confidence_below' ? ['0.8'] : [] })
function setField(c: Condition, field: ConditionField) {
  c.field = field
  c.values = field === 'confidence_below' ? ['0.8'] : []
}
const joiner = computed(() => (rule.value.match === 'all' ? 'AND' : 'OR'))
const toggleMatch = () => (rule.value.match = rule.value.match === 'all' ? 'any' : 'all')

const suggested = computed(() => suggestedRuleName(rule.value, docTitle))
const title = computed(() => rule.value.name.trim() || suggested.value || `Rule ${index + 1}`)
const summaryWhen = computed(() => rule.value.conditions.map((c) => describeCondition(c, docTitle)).join(` ${joiner.value} `) || 'No conditions yet')
const summaryThen = computed(() => rule.value.steps.map((s) => s.label.trim() || stepName(s.approvers, s.mode, nameOf) || 'nobody yet').join(', then ') || 'Nobody yet')
const ICON = { bad: TriangleAlert, warn: TriangleAlert, info: Info }
</script>

<template>
  <UiCard as="article" class="min-w-0 transition-shadow" :class="matched && '!shadow-[0_0_0_1.5px_var(--accent)]'" :aria-label="`Rule ${index + 1}: ${title}`">
    <header class="flex items-center gap-2 py-2.5 pr-2.5 pl-2" :class="!collapsed && 'border-b-[0.5px] border-line-soft'">
      <button
        v-if="!readonly" type="button" v-bind="handle"
        class="grid h-8 w-6 shrink-0 cursor-grab place-items-center rounded-md text-ink-5 hover:bg-surface-hover hover:text-ink-2 active:cursor-grabbing"
        :aria-label="`Reorder rule ${index + 1}: drag, or press the up and down arrow keys`"
      ><GripVertical class="size-4" aria-hidden="true" /></button>
      <span class="grid size-6 shrink-0 place-items-center rounded-md bg-surface-chip text-[12px] font-semibold text-ink-2" :class="readonly && 'ml-2'">{{ index + 1 }}</span>
      <div v-if="!readonly" class="group/name relative flex min-w-0 flex-1 items-center">
        <input
          :id="`rule-name-${rule.id}`" v-model="rule.name" maxlength="80" :placeholder="suggested || 'Name this rule, e.g. Finance changes'" :aria-label="`Rule ${index + 1} name`"
          class="peer h-8 w-full rounded-md bg-transparent pr-8 pl-1.5 text-[15px] font-semibold text-ink-1 outline-none placeholder:text-ink-3 hover:bg-surface-hover focus:bg-surface-field focus:ring-[0.5px] focus:ring-ring"
        >
        <Pencil class="pointer-events-none absolute right-2.5 size-3.5 text-ink-4 opacity-0 transition-opacity group-hover/name:opacity-100 peer-focus:!opacity-0" aria-hidden="true" />
      </div>
      <h3 v-else class="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink-1">{{ title }}</h3>
      <UiPill v-if="matched" tone="accent">Matches the test</UiPill>
      <UiButton size="sm" variant="ghost" icon :aria-expanded="!collapsed" :aria-label="collapsed ? `Expand ${title}` : `Collapse ${title}`" @click="collapsed = !collapsed">
        <component :is="collapsed ? ChevronDown : ChevronUp" aria-hidden="true" />
      </UiButton>
      <DropdownMenuRoot v-if="!readonly">
        <DropdownMenuTrigger class="sp-btn sp-btn-ghost sp-btn-sm sp-btn-icon" :aria-label="`More actions for ${title}`"><Ellipsis aria-hidden="true" /></DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-48 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
            <DropdownMenuItem :disabled="index === 0" class="sp-menu-item" @select="emit('move', -1)"><ArrowUp aria-hidden="true" /> Move up</DropdownMenuItem>
            <DropdownMenuItem :disabled="index === count - 1" class="sp-menu-item" @select="emit('move', 1)"><ArrowDown aria-hidden="true" /> Move down</DropdownMenuItem>
            <DropdownMenuItem class="sp-menu-item" @select="emit('duplicate')"><Copy aria-hidden="true" /> Duplicate</DropdownMenuItem>
            <DropdownMenuSeparator class="my-1 h-px bg-line-soft" />
            <DropdownMenuItem class="sp-menu-item !text-bad" @select="emit('remove')"><Trash2 aria-hidden="true" /> Delete rule</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </DropdownMenuRoot>
    </header>

    <!-- collapsed: the rule as one sentence -->
    <button v-if="collapsed" type="button" class="grid w-full gap-1 px-4 py-3 text-left text-[13.5px]/5 hover:bg-surface-hover sm:grid-cols-[72px_minmax(0,1fr)]" @click="collapsed = false">
      <span class="sp-label pt-0.5">When</span><span class="text-ink-2">{{ summaryWhen }}</span>
      <span class="sp-label pt-0.5">Then ask</span><span class="text-ink-2">{{ summaryThen }}</span>
    </button>

    <div v-else class="grid gap-x-4 gap-y-5 p-4 sm:grid-cols-[72px_minmax(0,1fr)]">
      <!-- When -->
      <p class="sp-label pt-2">When</p>
      <div class="min-w-0">
        <ul class="flex flex-col">
          <template v-for="(c, ci) in rule.conditions" :key="c.id">
            <li v-if="ci > 0" class="flex items-center gap-2 py-1.5 pl-1">
              <button
                v-if="!readonly" type="button"
                class="h-6 rounded-md px-2 text-[11px] font-semibold tracking-[0.06em] text-ink-2 ring-[0.5px] ring-line-field hover:bg-surface-hover hover:text-ink-1"
                :aria-label="`Conditions combine with ${joiner}. Switch to ${joiner === 'AND' ? 'OR' : 'AND'}`" @click="toggleMatch"
              >{{ joiner }}</button>
              <span v-else class="text-[11px] font-semibold tracking-[0.06em] text-ink-3">{{ joiner }}</span>
            </li>
            <li class="flex flex-wrap items-center gap-2 rounded-lg p-1 ring-[0.5px] ring-transparent" :class="flaggedConditions.has(c.id) && '!ring-bad'">
              <template v-if="!readonly">
                <label :for="`field-${c.id}`" class="sr-only">Condition</label>
                <select :id="`field-${c.id}`" :value="c.field" class="sp-field h-8 w-auto pr-8 text-[13.5px] font-medium" @change="setField(c, ($event.target as HTMLSelectElement).value as ConditionField)">
                  <option v-for="f in FIELD_ORDER" :key="f" :value="f">{{ CONDITION_FIELDS[f].label }}</option>
                </select>
              </template>
              <span v-else class="text-[13.5px] font-medium text-ink-1">{{ CONDITION_FIELDS[c.field].label }}</span>
              <span class="text-[13.5px] text-ink-4">{{ CONDITION_FIELDS[c.field].verb }}</span>
              <template v-if="c.field === 'confidence_below'">
                <template v-if="!readonly">
                  <label :for="`conf-${c.id}`" class="sr-only">Confidence</label>
                  <select :id="`conf-${c.id}`" v-model="c.values[0]" class="sp-field h-8 w-auto pr-8 text-[13.5px]">
                    <option v-for="v in CONFIDENCE" :key="v" :value="String(v)">{{ Math.round(v * 100) }}%</option>
                  </select>
                </template>
                <span v-else class="text-[13.5px] text-ink-1">{{ Math.round(Number(c.values[0]) * 100) }}%</span>
              </template>
              <TeamPicker v-else-if="c.field === 'team'" v-model="c.values" :also="teams" :readonly="readonly" :invalid="flaggedConditions.has(c.id)" class="flex-1" />
              <UiPicker v-else v-model="c.values" v-bind="valueProps(c.field)" :readonly="readonly" :invalid="flaggedConditions.has(c.id)" class="flex-1" />
              <UiButton v-if="!readonly && rule.conditions.length > 1" size="sm" variant="ghost" icon class="ml-auto" :aria-label="`Remove condition ${ci + 1}`" @click="rule.conditions.splice(ci, 1)"><X aria-hidden="true" /></UiButton>
            </li>
          </template>
        </ul>
        <p v-if="!readonly && rule.conditions.length > 1" class="mt-1.5 pl-1 text-[12.5px] text-ink-4">
          {{ joiner === 'AND' ? 'AND: every condition must be true.' : 'OR: any one condition is enough.' }} Click {{ joiner }} to switch.
        </p>
        <DropdownMenuRoot v-if="!readonly">
          <DropdownMenuTrigger class="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-ink-3 hover:bg-surface-hover hover:text-ink-1">
            <Plus class="size-4" aria-hidden="true" /> Add condition <ChevronDown class="size-3.5" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="start" :side-offset="4" class="z-50 w-56 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem v-for="f in FIELD_ORDER" :key="f" class="sp-menu-item" @select="rule.conditions.push(condition(f))">{{ CONDITION_FIELDS[f].label }}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </div>

      <!-- Then -->
      <p class="sp-label pt-3">Then ask</p>
      <div class="min-w-0">
        <p class="mb-2 text-[12.5px] text-ink-4">{{ rule.steps.length > 1 ? 'In this order. Each step starts once the one before it approves.' : 'Add another step to ask someone after them.' }}</p>
        <SettingsRuleSteps v-model="rule.steps" :scope="rule.id" :people="people" :readonly="readonly" :flagged="flaggedSteps" />
      </div>
    </div>

    <ul v-if="notes.length" class="sp-card-foot flex flex-col gap-1.5">
      <li
        v-for="(n, k) in notes" :key="k" class="flex items-start gap-2 text-[12.5px]/5"
        :class="n.tone === 'bad' ? 'text-bad' : n.tone === 'warn' ? 'text-warn' : 'text-ink-3'"
      >
        <component :is="ICON[n.tone]" class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ n.text }}
      </li>
    </ul>
  </UiCard>
</template>
