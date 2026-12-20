<script setup lang="ts">
import { PhFiles, PhGearSix, PhGraduationCap, PhUsers } from '@phosphor-icons/vue'
import { Archive, ArchiveRestore, Ellipsis, Eye, Send, Trash2, UserPlus, X } from 'lucide-vue-next'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger, TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { DESCRIPTION_MAX, MAX_DUE_DAYS, TITLE_MAX, audienceLabel, dueDaysText, type TrainingPage } from '#shared/training'
import { isUuid } from '#shared/utils/ids'

definePageMeta({ crumbs: ({ params, training }) => [{ label: 'Training', to: '/training?tab=all' }, { label: training(String(params.id)) ?? 'Training' }] })

/** Building and running a training: its documents, who has it, and how it's set up. Taking it is on its own page. */
const route = useRoute()
const sopee = useSopee()
const training = useTraining()
const { notify } = useToast()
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

/** Its owner, or a workspace owner or admin; changed only while not archived */
const manage = computed(() => !!page.value && sopee.canEdit.value && canManageDocument({ owner: page.value.owner }, sopee.me.value))
const editable = computed(() => manage.value && page.value?.status !== 'archived')

const TABS = ['documents', 'people', 'settings'] as const
const tab = useQueryValue<(typeof TABS)[number]>('tab', 'documents', TABS)
const person = ref<string | null>(null)
watch(person, (now, was) => was && !now && load())

// One change at a time, in the order they were made; the page is read again after the last
let queue: Promise<unknown> = Promise.resolve()
let waiting = 0
let changed = false
function act(run: () => Promise<{ error: string | null }>, done: string) {
  waiting++
  const turn = queue.then(async () => {
    const r = await run()
    waiting--
    changed ||= !r.error
    notify(r.error ?? done)
    if (!waiting && changed) {
      changed = false
      await load()
      await training.loadMine(true)
    }
    return !r.error
  })
  queue = turn.catch(() => undefined)
  return turn
}
const save = (patch: Parameters<typeof training.save>[1], done = 'Saved') => act(() => training.save(id.value, patch), done)
const publish = () => act(() => training.publish(id.value), page.value?.audiences.length ? 'Published. Everyone it’s assigned to has it now' : 'Published. Assign it to people, teams or roles next')
const archive = () => act(() => training.archive(id.value), 'Archived. It’s off everyone’s list, and what they finished is kept')
const restore = () => act(() => training.restore(id.value), 'Restored')
const unassign = (audienceId: string) => act(() => training.unassign(id.value, audienceId), 'Removed')
const deleting = ref(false)
const removing = ref(false)
async function remove() {
  removing.value = true
  const r = await training.remove(id.value)
  removing.value = false
  deleting.value = false
  notify(r.error ?? 'Training deleted')
  if (!r.error) await navigateTo('/training?tab=all')
}

const assigning = ref(false)
const publishable = computed(() => !!page.value?.steps.some((s) => s.document.status === 'published'))

// Due in days: blank is no due date; saved on Enter or leaving the field
const dueDraft = ref<string | number>('')
watch(() => page.value?.dueDays, (d) => (dueDraft.value = d ? String(d) : ''), { immediate: true })
function saveDue() {
  const t = String(dueDraft.value ?? '').trim()
  const days = t ? Math.round(Number(t)) : null
  if (days !== null && (!Number.isFinite(days) || days < 1 || days > MAX_DUE_DAYS)) {
    notify(`Choose between 1 and ${MAX_DUE_DAYS} days, or leave it empty for no due date.`)
    dueDraft.value = page.value?.dueDays ? String(page.value.dueDays) : ''
    return
  }
  if (days !== page.value?.dueDays) save({ dueDays: days })
}

const descriptionDraft = ref('')
watch(() => page.value?.description, (d) => (descriptionDraft.value = d ?? ''), { immediate: true })
function saveDescription() {
  if (descriptionDraft.value.trim() !== (page.value?.description ?? '')) save({ description: descriptionDraft.value.trim() })
}

const reminding = ref(false)
const notDone = computed(() => (page.value?.people ?? []).filter((p) => p.member && p.status !== 'completed' && p.userId !== sopee.me.value?.id))
const completed = computed(() => (page.value?.people ?? []).filter((p) => p.status === 'completed').length)
</script>

<template>
  <div class="flex min-h-full min-w-0">
  <div class="flex min-w-0 flex-1 flex-col">
    <UiPageHeader>
      <template v-if="page && manage" #actions>
        <UiButton :to="`/training/${page.id}?preview=1`" title="What people assigned it see"><Eye aria-hidden="true" /> Preview as trainee</UiButton>
        <UiButton v-if="editable" @click="assigning = true"><UserPlus aria-hidden="true" /> Assign</UiButton>
        <UiButton v-if="page.status === 'draft'" variant="primary" :disabled="!publishable" :title="publishable ? undefined : 'Add a published document first'" @click="publish"><Send aria-hidden="true" /> Publish</UiButton>
        <DropdownMenuRoot>
          <DropdownMenuTrigger as-child>
            <UiButton icon aria-label="More actions"><Ellipsis aria-hidden="true" /></UiButton>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent align="end" :side-offset="4" class="z-50 w-56 rounded-[10px] bg-surface-card p-1 shadow-pop ring-[0.5px] ring-line-card">
              <DropdownMenuItem v-if="page.status === 'published'" class="sp-menu-item" @select="archive"><Archive aria-hidden="true" /> Archive</DropdownMenuItem>
              <DropdownMenuItem v-if="page.status === 'archived'" class="sp-menu-item" @select="restore"><ArchiveRestore aria-hidden="true" /> Restore</DropdownMenuItem>
              <DropdownMenuItem v-if="page.status === 'draft'" class="sp-menu-item text-bad" @select="deleting = true"><Trash2 aria-hidden="true" /> Delete draft</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
      </template>
    </UiPageHeader>

    <p v-if="loadError" role="alert" class="mx-5 my-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-bad-soft px-3.5 py-2.5 text-[13px] text-bad">
      {{ loadError }} <UiButton size="sm" @click="load">Try again</UiButton>
    </p>
    <UiEmpty v-else-if="missing" title="That training no longer exists" body="It may have been deleted.">
      <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
      <UiButton to="/training?tab=all">Go to Training</UiButton>
    </UiEmpty>
    <UiSkeleton v-else-if="!page" shape="table" :columns="3" label="Loading the training…" />
    <UiEmpty v-else-if="!manage" title="Only its owner, or a workspace owner or admin, can manage this training" body="You can still open it to see what it asks people to read.">
      <template #icon><PhGraduationCap :size="20" weight="fill" /></template>
      <UiButton :to="`/training/${page.id}`">Open the training</UiButton>
    </UiEmpty>

    <TabsRoot v-else v-model="tab" class="flex flex-1 flex-col">
      <header class="flex min-w-0 flex-col gap-2 px-5 pt-5">
        <div class="flex flex-wrap items-center gap-2">
          <UiStatusPill :status="page.status" />
          <span v-if="page.status !== 'draft'" class="text-[13px] text-ink-3">{{ completed }} of {{ page.people.length }} completed</span>
        </div>
        <h1 class="text-[22px]/8 font-medium tracking-[-0.015em] text-ink-1">
          <UiInlineText v-if="editable" variant="heading" :value="page.title" label="Training title" :maxlength="TITLE_MAX" required @save="(v) => save({ title: v })" />
          <template v-else>{{ page.title }}</template>
        </h1>
      </header>
      <div class="mt-3 border-b-[0.5px] border-line px-5">
        <TabsList class="sp-tabs border-b-0" aria-label="Manage the training">
          <TabsTrigger value="documents" class="sp-tab"><PhFiles :size="15" weight="fill" aria-hidden="true" /> Documents <span class="font-mono text-[11.5px] text-ink-4">{{ page.steps.length }}</span></TabsTrigger>
          <TabsTrigger value="people" class="sp-tab"><PhUsers :size="15" weight="fill" aria-hidden="true" /> People <span v-if="page.status !== 'draft'" class="font-mono text-[11.5px] text-ink-4">{{ page.people.length }}</span></TabsTrigger>
          <TabsTrigger value="settings" class="sp-tab"><PhGearSix :size="15" weight="fill" aria-hidden="true" /> Settings</TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="documents" class="flex w-full max-w-[880px] flex-col gap-1.5 px-5 py-6">
        <UiSectionLabel><span id="training-docs">Documents<template v-if="page.inOrder"> · in order</template></span></UiSectionLabel>
        <TrainingSteps :page="page" :manage="editable" @change="(ids) => save({ documentIds: ids })" />
      </TabsContent>

      <TabsContent value="people" class="grid w-full max-w-[1120px] gap-6 px-5 py-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div class="min-w-0">
          <UiTray v-if="page.status !== 'draft'" title="People" :icon="PhUsers" :meta="`${completed} of ${page.people.length} completed`" panel-class="p-0!">
            <template v-if="page.status === 'published' && notDone.length" #actions>
              <UiButton size="sm" @click="reminding = true">Remind</UiButton>
            </template>
            <TrainingPeople :people="page.people" @open="person = $event" />
          </UiTray>
          <p v-else class="rounded-xl bg-surface-well px-4 py-6 text-center text-[13px] text-ink-4 ring-[0.5px] ring-line-soft">Once it’s published, everyone it’s assigned to shows here, with how far they’ve got.</p>
        </div>
        <aside class="flex min-w-0 flex-col gap-4">
          <UiCard>
            <UiCardHeader title="Assigned to">
              <template v-if="editable" #actions><UiButton size="sm" @click="assigning = true"><UserPlus aria-hidden="true" /> Assign</UiButton></template>
            </UiCardHeader>
            <ul v-if="page.audiences.length" class="flex flex-col py-1">
              <li v-for="a in page.audiences" :key="a.id" class="flex items-center gap-2 px-4 py-1.5 text-[13px]">
                <span class="min-w-0 flex-1 truncate text-ink-1">{{ audienceLabel(a) }}</span>
                <UiPill :tone="a.required ? 'neutral' : 'idle'">{{ a.required ? 'Required' : 'Optional' }}</UiPill>
                <UiButton v-if="editable" size="sm" variant="ghost" icon :aria-label="`Stop assigning it to ${audienceLabel(a)}`" @click="unassign(a.id)"><X aria-hidden="true" /></UiButton>
              </li>
            </ul>
            <p v-else class="px-4 py-3.5 text-[13px] text-ink-4">Nobody yet. Assign it to everyone, a role, a team or people.</p>
            <p v-if="page.status === 'draft' && page.audiences.length" class="border-t-[0.5px] border-line-card px-4 py-2.5 text-[12px]/4 text-ink-4">They’re assigned when you publish it.</p>
          </UiCard>
        </aside>
      </TabsContent>

      <TabsContent value="settings" class="flex w-full max-w-[640px] flex-col px-5 py-6">
        <UiCard>
          <dl class="flex flex-col gap-4 px-4 py-4 text-[13px]">
            <div class="flex flex-col gap-0.5">
              <dt class="text-[12px] text-ink-4">Owner</dt>
              <dd class="text-ink-1">{{ page.owner?.name ?? 'No owner' }}</dd>
            </div>
            <div class="flex flex-col gap-1">
              <dt><label for="td-due" class="text-[12px] text-ink-4">Due</label></dt>
              <dd v-if="editable" class="flex items-center gap-2">
                <input id="td-due" v-model="dueDraft" type="number" inputmode="numeric" min="1" :max="MAX_DUE_DAYS" class="sp-field h-8 w-20 text-[13px]" placeholder="None" @keydown.enter.prevent="saveDue" @blur="saveDue">
                <span class="text-ink-3">days after it’s assigned</span>
              </dd>
              <dd v-else class="text-ink-1">{{ dueDaysText(page.dueDays) }}</dd>
            </div>
            <div class="flex items-start justify-between gap-3">
              <div class="flex flex-col gap-0.5">
                <dt id="td-order" class="text-ink-1">Complete in order</dt>
                <dd class="text-[12px]/4 text-ink-4">Each document opens once the one before it is read.</dd>
              </div>
              <UiSwitch v-if="editable" :model-value="page.inOrder" aria-labelledby="td-order" class="mt-0.5" @update:model-value="(v: boolean) => save({ inOrder: v })" />
              <span v-else class="text-ink-3">{{ page.inOrder ? 'On' : 'Off' }}</span>
            </div>
            <div class="flex items-start justify-between gap-3">
              <div class="flex flex-col gap-0.5">
                <dt id="td-certificate" class="text-ink-1">Award a certificate</dt>
                <dd class="text-[12px]/4 text-ink-4">Everyone who finishes it from now on gets a certificate of completion to download.</dd>
              </div>
              <UiSwitch v-if="editable" :model-value="page.certificate" aria-labelledby="td-certificate" class="mt-0.5" @update:model-value="(v: boolean) => save({ certificate: v })" />
              <span v-else class="text-ink-3">{{ page.certificate ? 'On' : 'Off' }}</span>
            </div>
            <div v-if="page.certificate" class="flex items-start justify-between gap-3">
              <div class="flex flex-col gap-0.5">
                <dt id="td-checkable" class="text-ink-1">Anyone with the number can check it</dt>
                <dd class="text-[12px]/4 text-ink-4">Each certificate prints the address of a page that shows who it was awarded to, for what and when, to anyone who opens it.</dd>
              </div>
              <UiSwitch v-if="editable" :model-value="page.certificateCheckable" aria-labelledby="td-checkable" class="mt-0.5" @update:model-value="(v: boolean) => save({ certificateCheckable: v })" />
              <span v-else class="text-ink-3">{{ page.certificateCheckable ? 'On' : 'Off' }}</span>
            </div>
            <div class="flex flex-col gap-1">
              <dt><label for="td-description" class="text-[12px] text-ink-4">Description</label></dt>
              <dd v-if="editable">
                <textarea id="td-description" v-model="descriptionDraft" rows="3" :maxlength="DESCRIPTION_MAX" class="sp-field h-auto resize-y py-2 text-[13px]/5" placeholder="What it covers and who it’s for" @blur="saveDescription" />
              </dd>
              <dd v-else class="whitespace-pre-line text-ink-1">{{ page.description || 'None' }}</dd>
            </div>
          </dl>
        </UiCard>
      </TabsContent>
    </TabsRoot>

    <TrainingAssignDialog v-if="page && editable" v-model:open="assigning" :page="page" @assigned="load" />
    <UiConfirmDialog
      v-if="page" v-model:open="deleting" :title="`Delete ${page.title}?`" description="Nobody has been assigned it yet. This can’t be undone."
      confirm-label="Delete draft" danger :busy="removing" busy-label="Deleting…" @confirm="remove"
    />
  </div>
  <TrainingPersonPanel v-if="manage" v-model:user="person" />
  <TrainingRemindDialog v-if="page && manage" v-model:open="reminding" :training="page" :people="notDone" />
  </div>
</template>
