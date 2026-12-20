<script setup lang="ts">
import { PhArchive } from '@phosphor-icons/vue'
import { PHI_MIN_RETENTION_YEARS, REVIEW_INTERVALS, intervalLabel, retentionYears } from '#shared/library'

/** How long archived documents are kept, and the review interval new documents start with. */
const sopee = useSopee()
const { org, isAdmin } = sopee
const { notify } = useToast()

const years = ref(org.value.documentRetentionYears)
const months = ref(org.value.defaultReviewMonths)
watch(org, (o) => {
  years.value = o.documentRetentionYears
  months.value = o.defaultReviewMonths
})
const dirty = computed(() => years.value !== org.value.documentRetentionYears || months.value !== org.value.defaultReviewMonths)
const effective = computed(() => retentionYears(years.value, org.value.handlesPhi))
const YEAR_CHOICES = [1, 2, 3, 5, 6, 7, 10, 15, 20, 25, 30]
const yearChoices = computed(() => [...new Set([...YEAR_CHOICES, org.value.documentRetentionYears])].sort((a, b) => a - b))
const monthChoices = computed(() => [...new Set([...REVIEW_INTERVALS, org.value.defaultReviewMonths])].sort((a, b) => a - b))
const yearOptions = computed(() => yearChoices.value.map((y) => ({ value: String(y), label: `${y} ${y === 1 ? 'year' : 'years'}` })))
const monthOptions = computed(() => monthChoices.value.map((m) => ({ value: String(m), label: intervalLabel(m).toLowerCase() })))

const saving = ref(false)
async function save() {
  if (!dirty.value) return
  saving.value = true
  const patch: { document_retention_years?: number; default_review_months?: number } = {}
  if (years.value !== org.value.documentRetentionYears) patch.document_retention_years = years.value
  if (months.value !== org.value.defaultReviewMonths) patch.default_review_months = months.value
  const r = await sopee.updateOrganization(patch)
  saving.value = false
  notify(r.error ?? 'Document control saved')
}
const LABEL = 'text-[13px]/5 font-medium tracking-[-0.005em] text-ink-1'
const HINT = 'text-[12.5px]/[18px] tracking-[-0.005em] text-ink-3'
</script>

<template>
  <UiTray :icon="PhArchive" title="Document control" meta="Applies to the Library">
    <form id="doccontrol-form" @submit.prevent="save">
      <div class="sp-card-row flex flex-col gap-2">
        <span :class="LABEL" aria-hidden="true">Keep archived documents for</span>
        <UiPicker
          :model-value="[String(years)]" :options="yearOptions" single variant="field" class="max-w-[200px]" label="Keep archived documents for"
          :readonly="!isAdmin" describedby="dc-years-hint" @update:model-value="(v) => (years = Number(v[0]))"
        />
        <p id="dc-years-hint" :class="HINT">
          Counted from the day a document is archived. Every version, signature and review is kept until then, and nobody can delete it sooner.
          <template v-if="org.handlesPhi && years < PHI_MIN_RETENTION_YEARS">
            <strong class="font-medium text-warn">This workspace handles health information, so documents are kept for at least {{ PHI_MIN_RETENTION_YEARS }} years</strong> (HIPAA, 45 CFR 164.316): {{ effective }} years apply.
          </template>
          <template v-else-if="org.handlesPhi">HIPAA asks for at least {{ PHI_MIN_RETENTION_YEARS }} years for policies and procedures.</template>
          Changing it applies to documents archived from now on.
        </p>
      </div>
      <div class="sp-card-row flex flex-col gap-2">
        <span :class="LABEL" aria-hidden="true">New documents are reviewed</span>
        <UiPicker
          :model-value="[String(months)]" :options="monthOptions" single variant="field" class="max-w-[200px]" label="New documents are reviewed"
          :readonly="!isAdmin" describedby="dc-months-hint" @update:model-value="(v) => (months = Number(v[0]))"
        />
        <p id="dc-months-hint" :class="HINT">Each document’s owner confirms it’s still current on this schedule. It can be set per document; this is where new ones start.</p>
      </div>
    </form>
    <div v-if="isAdmin" class="sp-card-foot flex items-center justify-end gap-2">
      <span v-if="dirty" class="mr-auto text-[12.5px] text-ink-4">Unsaved changes</span>
      <UiButton variant="primary" type="submit" form="doccontrol-form" :disabled="!dirty || saving">{{ saving ? 'Saving…' : 'Save' }}</UiButton>
    </div>
  </UiTray>
</template>
