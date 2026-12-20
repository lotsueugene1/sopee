<script setup lang="ts">
import { PhSealCheck } from '@phosphor-icons/vue'
import { TriangleAlert } from 'lucide-vue-next'
import type { ChangeType } from '#shared/workflow'
import type { ApprovalPreview } from '~/composables/useApprovalPreview'

/*
 * What goes with an edit to its approvers, and who they'll be. Shown beside the document while it's
 * being edited; the routing preview updates as you type.
 */
const { first = false, withApprovers = false, example, problems, tried = false, error = '', unfilled = [], preview, ownerless = false } = defineProps<{
  /** The document's first version: what's changing and why are optional */
  first?: boolean
  /** Already with its approvers: the details are shown, and edits save as you type */
  withApprovers?: boolean
  /** A placeholder for "What's changing" */
  example?: string
  problems: string[]
  tried?: boolean
  error?: string
  /** Headings that still have template guidance under them */
  unfilled?: string[]
  preview: ApprovalPreview | null
  ownerless?: boolean
}>()
const title = defineModel<string>('title', { required: true })
const changeType = defineModel<ChangeType | ''>('changeType', { required: true })
const rationale = defineModel<string>('rationale', { required: true })
const effectiveOn = defineModel<string | null>('effectiveOn', { required: true })
const emit = defineEmits<{ submit: [] }>()
</script>

<template>
  <UiTray :icon="PhSealCheck" :title="withApprovers ? 'The change' : 'Send for approval'">
    <form class="flex flex-col gap-3.5 px-4 py-4" @submit.prevent="emit('submit')">
      <div>
        <label for="send-title" class="mb-1 block text-[12px] font-medium text-ink-2">What’s changing <span v-if="first" class="font-normal text-ink-4">(optional)</span></label>
        <input
          id="send-title" v-model="title" class="sp-field" maxlength="140"
          :placeholder="example ?? 'e.g. Refunds over $500 need a manager'" :aria-invalid="tried && !first && title.trim().length < 3"
        >
      </div>
      <div>
        <span class="mb-1 block text-[12px] font-medium text-ink-2" aria-hidden="true">Kind of change</span>
        <UiPicker
          :model-value="changeType ? [changeType] : []" :options="CHANGE_TYPE_OPTIONS" single variant="field" label="Kind of change"
          empty-label="Choose one" :invalid="tried && !changeType" @update:model-value="(v) => (changeType = v[0] as ChangeType)"
        />
      </div>
      <div>
        <label for="send-why" class="mb-1 block text-[12px] font-medium text-ink-2">Why <span v-if="first" class="font-normal text-ink-4">(optional)</span></label>
        <textarea
          id="send-why" v-model="rationale" rows="3" maxlength="2000" class="sp-field h-auto resize-y py-2 text-[13px]/5"
          :placeholder="first ? 'What this document is for, and who asked for it' : 'What was decided, by whom, and where'" :aria-invalid="tried && !first && !rationale.trim()"
        />
      </div>
      <SopEffectiveDate id="send-effective" v-model="effectiveOn" />
      <ul v-if="tried && problems.length" class="flex flex-col gap-1 text-[12.5px] text-bad" role="alert">
        <li v-for="p in problems" :key="p" class="flex items-start gap-1.5"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ p }}</li>
      </ul>
      <p v-else-if="unfilled.length" class="flex items-start gap-1.5 text-[12px]/5 text-warn">
        <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> Template guidance is still under {{ unfilled.slice(0, 3).map((h) => `“${h}”`).join(', ') }}{{ unfilled.length > 3 ? '…' : '' }}.
      </p>
      <p v-if="error" class="flex items-start gap-1.5 text-[12.5px] text-bad" role="alert"><TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> {{ error }}</p>
    </form>
    <div class="border-t-[0.5px] border-line-soft bg-surface-well/60 px-4 py-4">
      <p class="sp-label mb-2">Who will approve</p>
      <SopApprovalPreview :preview="preview" :effective-on="effectiveOn" :ownerless="ownerless" />
    </div>
  </UiTray>
</template>
