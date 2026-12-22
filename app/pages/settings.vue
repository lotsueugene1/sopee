<script setup lang="ts">
import { PhBuildings, PhEnvelopeSimple, PhShieldCheck, PhUsers } from '@phosphor-icons/vue'
import { RETENTION_CHOICES, retentionLabel } from '#shared/meetings'
import { Check, Copy, UserPlus, X } from 'lucide-vue-next'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { SETTINGS_TABS } from '~/config/nav'
import type { ApprovalPolicy } from '#shared/workflow'
import type { Member, MemberRole } from '#shared/types/sopee'
import { describeScope, describeWho, rulesChangedFor, type AuthorityRule } from '#shared/authority'
import { ACCESS_LABEL, ACCESS_ORDER } from '~/utils/workspace-map'

definePageMeta({ crumbs: [{ label: 'Settings' }] })
useHead({ title: 'Settings · Sopee' })

const route = useRoute()
// Integrations and channels moved to their own page; your own settings are under the account menu
if (route.query.tab === 'integrations' || route.query.tab === 'channels') await navigateTo('/integrations', { replace: true })
if (route.query.tab === 'appearance' || route.query.tab === 'account') await navigateTo('/account', { replace: true })

const TABS = SETTINGS_TABS.map((t) => [t.tab, t.label] as const)
const tabFrom = (q: unknown) => (TABS.some(([v]) => v === q) ? String(q) : 'organization')
const tab = ref(tabFrom(route.query.tab))
// The sidebar links to tabs too, so follow the URL as well as the tab strip
watch(() => route.query.tab, (q) => (tab.value = tabFrom(q)))
watch(tab, (t) => t !== route.query.tab && navigateTo({ query: { ...route.query, tab: t } }, { replace: true }))

const sopee = useSopee()
const { org, members, me, isAdmin, documents, policy, policyUpdatedAt, invitations, decisions, authorityRules } = sopee
const { notify } = useToast()
const { shortDate } = useFormat()

// ── organization ────────────────────────────────────────────────────────────────────────
const orgName = ref(org.value.name)
const threshold = ref(org.value.draftThreshold)
const timeZone = ref(org.value.timeZone)
watch(org, (o) => {
  orgName.value = o.name
  threshold.value = o.draftThreshold
  timeZone.value = o.timeZone
})
const orgDirty = computed(() => orgName.value.trim() !== org.value.name || threshold.value !== org.value.draftThreshold || timeZone.value !== org.value.timeZone)
// Every IANA zone the browser knows, with the workspace's current one kept even if this browser lacks it
const zones = computed(() => {
  const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
  return [...new Set(['UTC', ...all, org.value.timeZone])].sort((a, b) => (a === 'UTC' ? -1 : b === 'UTC' ? 1 : a.localeCompare(b)))
})
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone
const now = useNow()
const todayLabel = computed(() => todayIn(now.value, timeZone.value))
const savingOrg = ref(false)
async function saveOrg() {
  if (!orgName.value.trim() || !orgDirty.value) return
  savingOrg.value = true
  const r = await sopee.updateOrganization({ name: orgName.value.trim(), draft_threshold: threshold.value, time_zone: timeZone.value })
  savingOrg.value = false
  notify(r.error ?? 'Organization saved')
}

// ── meeting privacy ─────────────────────────────────────────────────────────────────────
const retention = ref<number | null>(org.value.meetingRetentionDays)
const handlesPhi = ref(org.value.handlesPhi)
watch(org, (o) => {
  retention.value = o.meetingRetentionDays
  handlesPhi.value = o.handlesPhi
})
const privacyDirty = computed(() => retention.value !== org.value.meetingRetentionDays || handlesPhi.value !== org.value.handlesPhi)
const { byId: integrationById, loadSetup } = useIntegrations()
onMounted(() => loadSetup())
const notetakerSetup = computed(() => integrationById('notetaker')?.setup ?? null)
const retentionChoices = computed(() => [...new Set([...RETENTION_CHOICES, org.value.meetingRetentionDays])])
const retentionOptions = computed(() => retentionChoices.value.map((d) => ({ value: String(d), label: retentionLabel(d) })))
const zoneOptions = computed(() => zones.value.map((z) => ({ value: z, label: z.replaceAll('_', ' ') })))
const THRESHOLD_OPTIONS = [0.5, 0.6, 0.7, 0.8, 0.9].map((t) => ({ value: String(t), label: `${Math.round(t * 100)}%` }))
const ACCESS_OPTIONS = [{ value: 'admin', label: 'Admin' }, { value: 'approver', label: 'Approver' }, { value: 'viewer', label: 'Viewer' }]
const savingPrivacy = ref(false)
async function savePrivacy() {
  if (!privacyDirty.value) return
  savingPrivacy.value = true
  const patch: { handles_phi?: boolean; meeting_retention_days?: number | null } = {}
  if (handlesPhi.value !== org.value.handlesPhi) patch.handles_phi = handlesPhi.value
  if (retention.value !== org.value.meetingRetentionDays) patch.meeting_retention_days = retention.value
  const r = await sopee.updateOrganization(patch)
  savingPrivacy.value = false
  notify(r.error ?? 'Meeting privacy saved')
}

// ── approval rules ──────────────────────────────────────────────────────────────────────
const teams = computed(() => [...new Set([
  ...members.value.map((m) => m.team),
  ...documents.value.map((d) => d.team ?? ''),
  ...decisions.value.flatMap((d) => d.impactedTeams),
  ...policy.value.rules.flatMap((r) => r.conditions.filter((c) => c.field === 'team').flatMap((c) => c.values)),
].filter(Boolean))].sort())
const ruleDocs = computed(() => documents.value.map((d) => ({ id: d.id, title: d.title, team: d.team, ownerId: d.owner?.id ?? null, version: d.version })))
const savingRules = ref(false)
async function saveRules(next: ApprovalPolicy) {
  savingRules.value = true
  const r = await sopee.savePolicy(next)
  savingRules.value = false
  notify(r.error ?? 'Approval rules saved. New changes follow them from now on')
}

// ── members ─────────────────────────────────────────────────────────────────────────────
type Access = Exclude<MemberRole, 'owner'>
const ACCESS = ACCESS_LABEL
const TAB_LABEL: Record<string, string> = Object.fromEntries(TABS)
const SECTION = 'border-t-[0.5px] border-line py-7 first:border-t-0'
const FIELD_LABEL = 'text-[13px]/5 font-medium tracking-[-0.005em] text-ink-1'
const FIELD_HINT = 'text-[12.5px]/[18px] tracking-[-0.005em] text-ink-3'
const sortedMembers = computed(() => [...members.value].sort((a, b) => ACCESS_ORDER[a.access] - ACCESS_ORDER[b.access] || a.name.localeCompare(b.name)))
// Finding people in a bigger workspace: search, and filter by team, access and title
const memberQuery = ref('')
const searchedMembers = computed(() => {
  const q = memberQuery.value.trim().toLowerCase()
  return sortedMembers.value.filter((m) => !q || `${m.name} ${m.email} ${m.role ?? ''} ${m.team}`.toLowerCase().includes(q))
})
const memberFilters = useListFilters(searchedMembers, () => [
  { key: 'team', label: 'Team', values: (m) => [m.team || 'No team'] },
  { key: 'access', label: 'Access', choices: (Object.keys(ACCESS_ORDER) as MemberRole[]).map((a) => ({ value: a, label: ACCESS_LABEL[a] })), values: (m) => [m.access] },
  { key: 'title', label: 'Job title', values: (m) => [m.role || 'No title'] },
])
const shownMembers = computed(() => memberFilters.results)
const canManage = (m: Member) => isAdmin.value && m.access !== 'owner' && m.id !== me.value?.id
const pending = computed(() => invitations.value.filter((i) => i.status === 'pending'))

async function setRole(m: Member, access: Access) {
  if (access === m.access) return
  // A viewer can't approve: the changes waiting on them go to the step's other approvers, or to an admin
  const waiting = access === 'viewer' ? waitingOnPerson(sopee.revisions.value, m.id).map((r) => r.ref) : []
  const r = await sopee.changeRole(m.id, access)
  notify(r.error ?? `${m.name} is now ${access === 'admin' ? 'an admin' : `a ${access}`}.${waiting.length ? ` ${handOnNote(waiting, 'their')}` : ''}`, waiting.length ? 8000 : undefined)
}

// Kept after the dialog closes: it closes before its confirm handler runs
const removing = ref<Member | null>(null)
const confirmRemove = ref(false)
function askRemove(m: Member) {
  removing.value = m
  confirmRemove.value = true
}
const removingWaits = computed(() => waitingOnPerson(sopee.revisions.value, removing.value?.id).map((r) => r.ref))
async function remove() {
  const m = removing.value
  if (!m) return
  const r = await sopee.removeMember(m.id)
  notify(r.error ?? `${m.name} was removed`)
}

// Title and team: owners and admins set them for anyone, themselves included. Authority rules can
// name both, so a change that alters which rules apply to someone is spelled out before it's saved.
// The cells show the saved values, so a change that's cancelled or refused simply isn't shown.
const proposed = ref<{ m: Member; title: string; team: string; starts: AuthorityRule[]; stops: AuthorityRule[] } | null>(null)
// Kept after the dialog closes: it may close before its confirm handler runs
const confirmProfile = ref(false)
const ruleLine = (r: AuthorityRule) => `${describeWho(r.who, (id) => members.value.find((x) => x.id === id)?.name)} can decide ${describeScope(r.scope)}`
function proposeProfile(m: Member, patch: { title?: string; team?: string }) {
  const current = m.role ?? ''
  const title = (patch.title ?? current).trim().replace(/\s+/g, ' ')
  const team = patch.team ?? m.team
  if (title === current && team === m.team) return
  const maker = (t: string, tm: string) => ({ userId: m.id, name: m.name, title: t, team: tm, role: m.access })
  const { starts, stops } = rulesChangedFor(authorityRules.value, maker(current, m.team), maker(title, team))
  if (!starts.length && !stops.length) return saveProfile(m, title, team)
  proposed.value = { m, title, team, starts, stops }
  confirmProfile.value = true
}
async function saveProfile(m: Member, title: string, team: string) {
  const current = m.role ?? ''
  const what = title !== current && team !== m.team ? 'title and team' : title !== current ? 'title' : 'team'
  const r = await sopee.updateMember(m.id, { title, team })
  if (r.error) return notify(r.error)
  const n = r.data?.decisionsChanged ?? 0
  notify(`${m.id === me.value?.id ? 'Your' : `${m.name}’s`} ${what} saved${n ? `. ${n} open ${n === 1 ? 'decision' : 'decisions'} re-checked with a new result` : ''}`)
}
function confirmProposed() {
  const p = proposed.value
  if (p) saveProfile(p.m, p.title, p.team)
}

const inviting = ref(false)
const copiedInvite = ref<string | null>(null)
async function copyInvite(token: string, id: string) {
  await navigator.clipboard.writeText(`${window.location.origin}/invite/${token}`)
  copiedInvite.value = id
  setTimeout(() => copiedInvite.value === id && (copiedInvite.value = null), 2000)
}
async function revoke(id: string, email: string) {
  const r = await sopee.revokeInvite(id)
  notify(r.error ?? `Invitation for ${email} revoked`)
}
</script>

<template>
  <div class="mx-auto flex min-h-full w-full flex-col px-5 pt-5 pb-16 sm:px-10 lg:pt-9" :class="tab === 'workflows' || tab === 'authority' ? 'max-w-[1240px]' : 'max-w-[940px]'">
    <TabsRoot v-model="tab" class="flex flex-col">
      <!-- The sidebar lists these on large screens -->
      <TabsList class="sp-tabs -mx-5 -mt-5 mb-6 sm:-mx-10 lg:hidden" aria-label="Settings sections">
        <TabsTrigger v-for="[v, l] in TABS" :key="v" :value="v" class="sp-tab">{{ l }}</TabsTrigger>
      </TabsList>

      <UiPageHeader :title="TAB_LABEL[tab] ?? 'Settings'" class="pb-2">
        <template #description>
          <template v-if="tab === 'organization'">How the workspace appears to everyone in it, and when Sopee drafts a change by itself.<template v-if="!isAdmin"> Only owners and admins can change these.</template></template>
          <template v-else-if="tab === 'workflows'">When a change to an SOP is proposed, Sopee checks these rules from the top. The <strong class="font-medium text-ink-1">first rule that matches</strong> decides who approves it, in order. If none match, the default at the bottom applies. One set of rules covers every SOP.</template>
          <template v-else-if="tab === 'authority'">When Sopee hears a decision in Slack, Teams or a meeting, it checks these rules to see whether the person who made it was allowed to. Sopee’s AI only reports what was decided and by whom; <strong class="font-medium text-ink-1">the rules decide authority</strong>, the same way every time. A decision outside them waits for an owner, an admin or someone the rules allow to confirm it.</template>
          <template v-else-if="tab === 'members'">Who is in {{ org.name }} and what each person can do.<template v-if="isAdmin"> Decision authority rules can name job titles and teams, so changing them can change what someone is allowed to decide.</template></template>
        </template>
      </UiPageHeader>

      <!-- Organization -->
      <TabsContent value="organization" class="flex flex-col">
        <section :class="SECTION">
          <UiTray :icon="PhBuildings" title="Workspace">
            <form id="org-form" @submit.prevent="saveOrg">
              <div class="sp-card-row flex flex-col gap-2">
                <label for="org-name" :class="FIELD_LABEL">Organization name</label>
                <input id="org-name" v-model="orgName" class="sp-field max-w-md" maxlength="80" required :disabled="!isAdmin">
              </div>
              <div class="sp-card-row flex flex-col gap-2">
                <span :class="FIELD_LABEL" aria-hidden="true">Draft a change when Sopee is at least this confident</span>
                <UiPicker
                  :model-value="[String(threshold)]" :options="THRESHOLD_OPTIONS" single variant="field" class="max-w-[160px]"
                  label="Draft a change when Sopee is at least this confident" :readonly="!isAdmin" describedby="org-threshold-hint"
                  @update:model-value="(v) => (threshold = Number(v[0]))"
                />
                <p id="org-threshold-hint" :class="FIELD_HINT">Decisions below it wait in Decisions for someone to look at instead of being drafted.</p>
              </div>
              <div class="sp-card-row flex flex-col gap-2">
                <span :class="FIELD_LABEL" aria-hidden="true">Time zone</span>
                <div class="flex flex-wrap items-center gap-2">
                  <UiPicker
                    :model-value="[timeZone]" :options="zoneOptions" single variant="field" class="max-w-[280px]" label="Time zone" placeholder="Find a time zone"
                    :readonly="!isAdmin" describedby="org-zone-hint" @update:model-value="(v) => (timeZone = v[0]!)"
                  />
                  <UiButton v-if="isAdmin && timeZone !== localZone" size="sm" variant="ghost" type="button" @click="timeZone = localZone">Use {{ localZone.replaceAll('_', ' ') }}</UiButton>
                </div>
                <p id="org-zone-hint" :class="FIELD_HINT">Document versions are named for the day they’re published in this time zone: one published now would be <span class="font-mono">{{ todayLabel }}</span>. Changing it doesn’t rename versions already published.</p>
              </div>
            </form>
            <div v-if="isAdmin" class="sp-card-foot flex items-center justify-end gap-2">
              <span v-if="orgDirty" class="mr-auto text-[12.5px] text-ink-4">Unsaved changes</span>
              <UiButton variant="primary" type="submit" form="org-form" :disabled="!orgDirty || savingOrg || !orgName.trim()">{{ savingOrg ? 'Saving…' : 'Save' }}</UiButton>
            </div>
          </UiTray>
        </section>
        <section :class="SECTION">
          <SettingsDepartments />
        </section>
        <section :class="SECTION">
          <SettingsDocumentControl />
        </section>
        <section :class="SECTION">
          <UiTray :icon="PhShieldCheck" title="Meeting privacy" meta="Applies to the meeting notetaker and uploaded transcripts">
            <form id="privacy-form" @submit.prevent="savePrivacy">
              <div class="sp-card-row flex flex-col gap-2">
                <span :class="FIELD_LABEL" aria-hidden="true">Keep meeting transcripts for</span>
                <UiPicker
                  :model-value="[String(retention)]" :options="retentionOptions" single variant="field" class="max-w-[200px]" label="Keep meeting transcripts for"
                  :readonly="!isAdmin" describedby="org-retention-hint" @update:model-value="(v) => (retention = v[0] === 'null' ? null : Number(v[0]))"
                />
                <p id="org-retention-hint" :class="FIELD_HINT">Counted from when each line was said, and applied to transcripts already saved. Expired lines disappear for everyone at once and are then deleted. Decisions and SOP changes made from a meeting stay.</p>
              </div>
              <div class="sp-card-row flex flex-col gap-2">
                <label class="flex items-start gap-2.5" :class="!isAdmin && 'opacity-70'">
                  <input v-model="handlesPhi" type="checkbox" class="mt-[3px] size-3.5 shrink-0 accent-[var(--accent)]" :disabled="!isAdmin" aria-describedby="org-phi-hint">
                  <span :class="FIELD_LABEL">This workspace may handle protected health information (PHI)</span>
                </label>
                <p id="org-phi-hint" :class="FIELD_HINT" class="pl-6">
                  Then the notetaker only runs while a business associate agreement (BAA) covers its recording service, and that service keeps its copy for at most 24 hours instead of 72.
                  <template v-if="notetakerSetup?.available">
                    On this Sopee deployment a BAA <strong class="font-medium" :class="notetakerSetup.baa ? 'text-ok' : 'text-warn'">{{ notetakerSetup.baa ? 'is in place' : 'isn’t in place yet' }}</strong>.
                  </template>
                </p>
              </div>
            </form>
            <div v-if="isAdmin" class="sp-card-foot flex items-center justify-end gap-2">
              <span v-if="privacyDirty" class="mr-auto text-[12.5px] text-ink-4">Unsaved changes</span>
              <UiButton variant="primary" type="submit" form="privacy-form" :disabled="!privacyDirty || savingPrivacy">{{ savingPrivacy ? 'Saving…' : 'Save' }}</UiButton>
            </div>
          </UiTray>
        </section>
      </TabsContent>

      <!-- Approval rules: kept mounted so unsaved edits survive switching tabs -->
      <TabsContent value="workflows" force-mount class="pt-6 data-[state=inactive]:hidden">
        <SettingsApprovalRules
          :policy="policy" :members="members" :documents="ruleDocs" :teams="teams"
          :readonly="!isAdmin" :locked="sopee.org.value.locked" :saving="savingRules" :updated-at="policyUpdatedAt" :me-id="me?.id ?? null" @save="saveRules"
        />
      </TabsContent>

      <!-- Decision authority: kept mounted so unsaved edits survive switching tabs -->
      <TabsContent value="authority" force-mount class="pt-6 data-[state=inactive]:hidden">
        <SettingsDecisionAuthority />
      </TabsContent>

      <!-- Members -->
      <TabsContent value="members" class="flex flex-col">
        <section :class="SECTION">
          <UiTray :icon="PhUsers" title="Members" :meta="shownMembers.length === members.length ? `${members.length} ${members.length === 1 ? 'person' : 'people'}` : `${shownMembers.length} of ${members.length}`">
            <template v-if="isAdmin" #actions>
              <UiButton size="sm" variant="primary" @click="inviting = true"><UserPlus aria-hidden="true" /> Invite</UiButton>
            </template>
            <div v-if="members.length > 5" class="flex flex-wrap items-center gap-2 border-b-[0.5px] border-line-soft px-4 py-2.5">
              <UiSearch v-model="memberQuery" placeholder="Search name, email, title" :width="260" class="max-sm:w-full!" />
              <UiFilters :state="memberFilters" />
            </div>
            <p v-if="!shownMembers.length" class="px-4 py-6 text-center text-[12.5px] text-ink-4">No one matches. Try another search or filter.</p>
            <div v-else class="overflow-x-auto">
              <table class="sp-table">
                <thead><tr><th>Name</th><th>Title</th><th>Team</th><th>Access</th><th class="w-px"><span class="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  <tr v-for="m in shownMembers" :key="m.id">
                    <td>
                      <span class="flex items-center gap-2">
                        <UiAvatar :initials="m.initials" :size="26" />
                        <span class="min-w-0"><span class="block text-ink-1">{{ m.name }}<span v-if="m.id === me?.id" class="text-ink-4"> (you)</span></span><span class="block truncate text-[12px] text-ink-4">{{ m.email }}</span></span>
                      </span>
                    </td>
                    <td class="w-48">
                      <UiInlineText
                        :value="m.role ?? ''" :readonly="!isAdmin" :label="`Job title for ${m.name}`" placeholder="Add a title"
                        @save="(title) => proposeProfile(m, { title })"
                      />
                    </td>
                    <td class="w-44">
                      <TeamPicker
                        :model-value="m.team ? [m.team] : []" :also="[m.team]" single variant="cell" :readonly="!isAdmin" :label="`Team for ${m.name}`" none-label="No team"
                        @update:model-value="(v) => proposeProfile(m, { team: v[0] ?? '' })"
                      />
                    </td>
                    <td>
                      <UiPicker
                        v-if="canManage(m)" :model-value="[m.access]" :options="ACCESS_OPTIONS" single variant="cell" class="w-32!" :label="`Access for ${m.name}`"
                        @update:model-value="(v) => setRole(m, v[0] as Access)"
                      />
                      <UiPill v-else :tone="m.access === 'owner' || m.access === 'admin' ? 'accent' : 'neutral'">{{ ACCESS[m.access] }}</UiPill>
                    </td>
                    <td class="whitespace-nowrap text-right">
                      <UiButton v-if="canManage(m)" size="sm" variant="ghost" :aria-label="`Remove ${m.name}`" @click="askRemove(m)"><X aria-hidden="true" /> Remove</UiButton>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="isAdmin" class="border-t-[0.5px] border-line-soft px-[18px] py-3 text-[12px]/[18px] text-ink-4">Click a title or team to change it. Teams are the workspace’s departments: add or rename one from the team list. To leave the workspace, use Your account in the account menu.</p>
          </UiTray>
        </section>

        <section v-if="isAdmin" :class="SECTION">
          <UiTray :icon="PhEnvelopeSimple" title="Pending invitations" :meta="pending.length ? 'Each link works once, for its address, for 14 days' : 'No one is waiting to join'">
            <ul v-if="pending.length">
              <li v-for="i in pending" :key="i.id" class="sp-card-row flex flex-wrap items-center gap-3">
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-[13px] text-ink-1">{{ i.email }}</span>
                  <span class="block text-[12px] text-ink-4">{{ ACCESS[i.access] }} · invited{{ i.invitedBy ? ` by ${i.invitedBy.name}` : '' }} {{ shortDate(i.createdAt) }} · expires {{ shortDate(i.expiresAt) }}</span>
                </span>
                <UiButton size="sm" @click="copyInvite(i.token, i.id)"><component :is="copiedInvite === i.id ? Check : Copy" aria-hidden="true" /> {{ copiedInvite === i.id ? 'Copied' : 'Copy link' }}</UiButton>
                <UiButton size="sm" variant="ghost" @click="revoke(i.id, i.email)">Revoke</UiButton>
              </li>
            </ul>
            <p v-else class="px-[18px] py-4 text-[13px] text-ink-4">Invite someone and their link shows up here until they join.</p>
          </UiTray>
        </section>
      </TabsContent>

    </TabsRoot>

    <SettingsInviteDialog v-if="isAdmin" v-model:open="inviting" />
    <UiConfirmDialog
      v-model:open="confirmRemove" danger confirm-label="Remove"
      :title="`Remove ${removing?.name ?? ''}?`"
      :description="`They lose access to ${org.name} right away. Approvals they already gave stay in the history. You can invite them again later.`"
      @confirm="remove"
    >
      <p v-if="removingWaits.length">{{ handOnNote(removingWaits, 'their') }}</p>
    </UiConfirmDialog>
    <UiConfirmDialog
      v-model:open="confirmProfile" confirm-label="Save"
      :title="`Change what ${proposed?.m.id === me?.id ? 'you' : proposed?.m.name ?? ''} can decide?`"
      :description="`This changes which decision authority rules apply to ${proposed?.m.id === me?.id ? 'you' : proposed?.m.name ?? ''}. Open decisions are checked against the rules again once it’s saved.`"
      @confirm="confirmProposed"
    >
      <template v-if="proposed">
        <p v-if="proposed.starts.length" class="font-medium text-ink-1">Starts applying</p>
        <ul v-if="proposed.starts.length" class="mb-2 list-disc pl-5"><li v-for="r in proposed.starts" :key="r.id">{{ ruleLine(r) }}</li></ul>
        <p v-if="proposed.stops.length" class="font-medium text-ink-1">Stops applying</p>
        <ul v-if="proposed.stops.length" class="list-disc pl-5"><li v-for="r in proposed.stops" :key="r.id">{{ ruleLine(r) }}</li></ul>
      </template>
    </UiConfirmDialog>
  </div>
</template>
