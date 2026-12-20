<script setup lang="ts">
import { PhArchive } from '@phosphor-icons/vue'
import { PHI_MIN_RETENTION_YEARS, REVIEW_INTERVALS, intervalLabel, retentionYears } from '#shared/library'
import { REMINDER_DAYS, reminderEvery } from '#shared/notifications'

/**
 * How long archived documents are kept, the review interval new documents start with, and how often
 * Sopee reminds people of what's still waiting on them.
 */
const sopee = useSopee()
const { org, isAdmin } = sopee
const { notify } = useToast()

const years = ref(org.value.documentRetentionYears)
const months = ref(org.value.defaultReviewMonths)
const remind = ref(org.value.reminderDays)
watch(org, (o) => {
  years.value = o.documentRetentionYears
  months.value = o.defaultReviewMonths
  remind.value = o.reminderDays
})
const dirty = computed(() => years.value !== org.value.documentRetentionYears || months.value !== org.value.defaultReviewMonths || remind.value !== org.value.reminderDays)
const effective = computed(() => retentionYears(years.value, org.value.handlesPhi))
const YEAR_CHOICES = [1, 2, 3, 5, 6, 7, 10, 15, 20, 25, 30]
const yearChoices = computed(() => [...new Set([...YEAR_CHOICES, org.value.documentRetentionYears])].sort((a, b) => a - b))
const monthChoices = computed(() => [...new Set([...REVIEW_INTERVALS, org.value.defaultReviewMonths])].sort((a, b) => a - b))
const yearOptions = computed(() => yearChoices.value.map((y) => ({ value: String(y), label: `${y} ${y === 1 ? 'year' : 'years'}` })))
const monthOptions = computed(() => monthChoices.value.map((m) => ({ value: String(m), label: intervalLabel(m).toLowerCase() })))
const remindOptions = REMINDER_DAYS.map((d) => ({ value: String(d), label: reminderEvery(d).replace(/^./, (c) => c.toUpperCase()) }))

const saving = ref(false)
async function save() {
  if (!dirty.value) return
  saving.value = true
  const patch: { document_retention_years?: number; default_review_months?: number; reminder_days?: number } = {}
  if (years.value !== org.value.documentRetentionYears) patch.document_retention_years = years.value
  if (months.value !== org.value.defaultReviewMonths) patch.default_review_months = months.value
  if (remind.value !== org.value.reminderDays) patch.reminder_days = remind.value
  const r = await sopee.updateOrganization(patch)
  saving.value = false
  notify(r.error ?? 'Document control saved')
}

// Reminds people now instead of on the next weekday morning, counting the same days
const reminding = ref(false)
async function remindNow() {
  reminding.value = true
  const r = await sopee.sendReminders()
  reminding.value = false
  if (r.error) return notify(r.error)
  const n = r.data?.reminded ?? 0
  notify(n ? `Reminded people of ${n} ${n === 1 ? 'thing' : 'things'} still waiting on them` : `Nothing is due a reminder yet: everyone was told within the last ${org.value.reminderDays === 1 ? 'day' : `${org.value.reminderDays} days`}`)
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
      <div class="sp-card-row flex flex-col gap-2">
        <span :class="LABEL" aria-hidden="true">Remind people of what’s waiting on them</span>
        <div class="flex flex-wrap items-center gap-2">
          <div class="w-[200px] shrink-0">
            <UiPicker
              :model-value="[String(remind)]" :options="remindOptions" single variant="field" label="Remind people of what’s waiting on them"
              :readonly="!isAdmin" describedby="dc-remind-hint" @update:model-value="(v) => (remind = Number(v[0]))"
            />
          </div>
          <UiButton
            v-if="isAdmin && org.reminderDays && !dirty" type="button" :disabled="reminding"
            title="Remind people now instead of on the next weekday morning" @click="remindNow"
          >{{ reminding ? 'Sending…' : 'Send reminders now' }}</UiButton>
        </div>
        <p id="dc-remind-hint" :class="HINT">
          <template v-if="remind">
            An approver whose turn it is, anyone yet to confirm reading a document, and the owner of a document overdue for review hear again {{ reminderEvery(remind) }} under the bell until it’s done,
            on weekday mornings from 9:00 in the workspace’s time zone ({{ org.timeZone.replaceAll('_', ' ') }}).
          </template>
          <template v-else>Nobody is reminded. People are still told once, when something needs them.</template>
        </p>
      </div>
    </form>
    <div v-if="isAdmin" class="sp-card-foot flex items-center justify-end gap-2">
      <span v-if="dirty" class="mr-auto text-[12.5px] text-ink-4">Unsaved changes</span>
      <UiButton variant="primary" type="submit" form="doccontrol-form" :disabled="!dirty || saving">{{ saving ? 'Saving…' : 'Save' }}</UiButton>
    </div>
  </UiTray>
</template>
