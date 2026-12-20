<script setup lang="ts">
import { PhGraduationCap } from '@phosphor-icons/vue'
import { Award, Eye, Settings2 } from 'lucide-vue-next'
import { dueState, type TrainingPage } from '#shared/training'
import { isUuid } from '#shared/utils/ids'

definePageMeta({ crumbs: ({ params, training }) => [{ label: 'Training', to: '/training' }, { label: training(String(params.id)) ?? 'Training' }] })

/** Taking a training: what to read, in order, and when it's due. Building and running it is under Manage. */
const route = useRoute()
const sopee = useSopee()
const training = useTraining()
const { calendarDay, shortDate, today } = useFormat()
const id = computed(() => String(route.params.id))

const page = ref<TrainingPage | null>(null)
const missing = ref(false)
const loadError = ref<string | null>(null)
async function load() {
  if (!sopee.orgId.value) return
  if (!isUuid(id.value)) {
    missing.value = true
    return
  }
  const r = await training.loadPage(id.value)
  loadError.value = r.error
  if (r.error) return
  page.value = r.page
  missing.value = !r.page
}
watch(() => [id.value, sopee.orgId.value], load, { immediate: true })
useHead({ title: () => `${page.value?.title ?? 'Training'} · Sopee` })

const manage = computed(() => !!page.value && sopee.canEdit.value && canManageDocument({ owner: page.value.owner }, sopee.me.value))
const mine = computed(() => (page.value?.status === 'published' ? page.value.mine : null))
const preview = computed(() => manage.value && !mine.value && route.query.preview === '1')
// Whoever manages it but isn't taking it goes to where it's managed
watch([page, manage, preview], () => {
  if (page.value && manage.value && !mine.value && !preview.value) navigateTo(`/training/${page.value.id}/manage`, { replace: true })
})

const myDue = computed(() => {
  const m = mine.value
  if (!m) return null
  if (m.status === 'completed') return { text: m.completedAt ? `Completed ${shortDate(m.completedAt)}` : 'Completed', tone: 'text-ink-3' }
  if (!m.dueOn) return { text: 'No due date', tone: 'text-ink-4' }
  const state = dueState(m, today())
  return { text: `${state === 'overdue' ? 'Was due' : 'Due'} ${calendarDay(m.dueOn)}`, tone: state === 'overdue' ? 'text-bad' : state === 'due_soon' ? 'text-warn' : 'text-ink-3' }
})
/** Their certificate once they've finished, offered at the top too */
const latest = computed(() => (mine.value?.status === 'completed' ? page.value?.myCertificate ?? null : null))
const { notify } = useToast()
const downloading = ref(false)
async function downloadLatest() {
  downloading.value = true
  const r = await training.downloadCertificate(latest.value!.id)
  downloading.value = false
  if (r.error) notify(r.error)
}
const stepsDone = computed(() => (page.value?.steps ?? []).filter((s) => s.document.status === 'published').map((s) => !!s.doneAt))
</script>

<template>
  <div class="flex min-h-full min-w-0 flex-col">
    <UiPageHeader>
      <template v-if="page && (manage || latest)" #actions>
        <UiButton v-if="latest" :disabled="downloading" @click="downloadLatest"><Award aria-hidden="true" /> {{ downloading ? 'Downloading…' : 'Download certificate' }}</UiButton>
        <UiButton v-if="manage" :to="`/training/${page.id}/manage`"><Settings2 aria-hidden="true" /> Manage</UiButton>
      </template>
    </UiPageHeader>

    <p v-if="loadError" role="alert" class="mx-5 my-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
      {{ loadError }} <UiButton size="sm" @click="load">Try again</UiButton>
    </p>
    <UiEmpty v-else-if="missing || (page && !mine && !manage)" title="That training isn’t assigned to you" body="It may have been deleted or archived, or it isn’t assigned to you.">
      <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
      <UiButton to="/training">Go to Training</UiButton>
    </UiEmpty>
    <UiSkeleton v-else-if="!page || (!mine && !preview)" shape="table" :columns="3" label="Loading the training…" />

    <div v-else class="mx-auto grid w-full max-w-[1120px] gap-6 px-5 py-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div class="flex min-w-0 flex-col gap-5">
        <p v-if="preview" class="flex flex-wrap items-center gap-2.5 rounded-lg bg-accent-soft p-3 text-[12.5px]/5 text-ink-2 ring-[0.5px] ring-accent-line" role="note">
          <Eye class="size-4 shrink-0 text-accent-ink" aria-hidden="true" />
          <span class="min-w-0 flex-1"><strong class="font-medium text-ink-1">This is what people assigned it see.</strong> It isn’t assigned to you, so reading here doesn’t count.</span>
          <UiButton size="sm" :to="`/training/${page.id}/manage`">Back to managing</UiButton>
        </p>
        <header class="flex min-w-0 flex-col gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <UiStatusPill :status="mine ? mine.status : 'not_started'" />
            <span v-if="myDue" class="text-[13px]" :class="myDue.tone">{{ myDue.text }}</span>
            <span v-if="mine && !mine.required" class="text-[13px] text-ink-4">· Optional</span>
          </div>
          <h1 class="text-[22px]/8 font-medium tracking-[-0.015em] text-ink-1">{{ page.title }}</h1>
          <p v-if="page.description" class="max-w-prose text-[13.5px]/6 text-pretty whitespace-pre-line text-ink-3">{{ page.description }}</p>
        </header>

        <UiStepBar v-if="stepsDone.length" :done="stepsDone" :label="`Progress through ${page.title}`" />

        <section aria-labelledby="training-docs" class="flex flex-col gap-1.5">
          <UiSectionLabel><span id="training-docs">Documents<template v-if="page.inOrder"> · in order</template></span></UiSectionLabel>
          <TrainingSteps :page="page" :manage="false" :preview="preview" />
        </section>
      </div>

      <aside class="flex min-w-0 flex-col gap-4">
        <UiCard>
          <UiCardHeader title="Details" />
          <dl class="flex flex-col gap-3 px-4 py-3.5 text-[13px]">
            <div v-if="mine" class="flex flex-col gap-0.5">
              <dt class="text-[12px] text-ink-4">Assigned to you</dt>
              <dd class="text-ink-1">{{ shortDate(mine.assignedAt) }}</dd>
            </div>
            <div v-if="page.myCertificate || (page.certificate && mine && mine.status !== 'completed')" class="flex flex-col gap-1">
              <dt class="text-[12px] text-ink-4">Certificate</dt>
              <dd v-if="page.myCertificate"><TrainingCertificateRow :certificate="page.myCertificate" :title="page.title" /></dd>
              <dd v-else class="text-[12px]/4 text-ink-4">You get one when you finish it.</dd>
            </div>
            <div class="flex flex-col gap-0.5">
              <dt class="text-[12px] text-ink-4">Owner</dt>
              <dd class="text-ink-1">{{ page.owner?.name ?? 'No owner' }}</dd>
            </div>
          </dl>
        </UiCard>
      </aside>
    </div>
  </div>
</template>
