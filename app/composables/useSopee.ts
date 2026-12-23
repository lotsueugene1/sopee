import type { Database } from '#shared/types/db'
import type { MemberRole } from '#shared/types/sopee'
import { effectivePolicy, type ApprovalPolicy } from '#shared/workflow'
import { authorityRulesFrom, type AuthorityRule } from '#shared/authority'
import type { DecisionImpact } from '#shared/decisions'
import { DEFAULT_REMINDER_DAYS } from '#shared/notifications'
import { analyticsSeries, buildWorkspace, type RawWorkspace } from '~/utils/workspace-map'
import { readAll } from '#shared/utils/read-all'

/*
 * The single data seam for the UI: the signed-in user's current workspace, loaded from the
 * Data API (row level security decides what comes back) and kept in shared state. Actions call
 * the API, then reload, so every page reflects what the database holds.
 */

export interface Membership {
  orgId: string
  orgName: string
  access: MemberRole
}

type ActionResult = { error: string | null }

/** The workspace this browser last opened */
export const ORG_KEY = 'sopee:org'
const SECTION_COLUMNS = 'id, ordinal, number, heading, depth, body, last_revision_id, updated_at'
// Everything but `sections` (the server's parsed copy of a whole-document draft)
const REVISION_COLUMNS = 'id, org_id, ref, title, decision_id, document_id, section_id, kind, base_version, before, after, rationale, status, workflow_id, created_at, published_at, published_version, proposed_by, change_type, self_approval, effective_on, change_set_id'

/** Database errors as sentences people can act on. */
function friendlyError(error: { code?: string; message?: string } | null | undefined, fallback = 'Something went wrong. Try again.'): string {
  if (!error) return fallback
  const m = error.message ?? ''
  if (error.code === '42501' || /permission|not allowed|cannot/i.test(m)) return /your turn|on behalf|outsider|only|shared demo/i.test(m) ? m.charAt(0).toUpperCase() + m.slice(1) + '.' : 'You don’t have permission to do that.'
  if (error.code === 'WRITE_CONFLICT') return 'That conflicts with something that already exists, or you don’t have permission.'
  if (error.code === 'P0002' || error.code === '55000' || error.code === '22023') return m.charAt(0).toUpperCase() + m.slice(1) + '.'
  return fallback
}

export function useSopee() {
  const raw = useState<RawWorkspace | null>('ws:raw', () => null)
  const status = useState<'idle' | 'loading' | 'ready' | 'error'>('ws:status', () => 'idle')
  const loadError = useState<string | null>('ws:error', () => null)
  const memberships = useState<Membership[] | null>('ws:memberships', () => null)
  const orgId = useState<string | null>('ws:org', () => null)
  /** The last department rename. Screens holding unsaved copies of rules or forms apply it, so saving them doesn't bring the old team name back. */
  const teamRenamed = useState<{ from: string; to: string; n: number } | null>('ws:team-renamed', () => null)
  const { user } = useAuth()

  const built = computed(() => (raw.value ? buildWorkspace(raw.value) : null))
  const empty = { members: [], conversations: [], decisions: [], revisions: [], documents: [], auditEvents: [], invitations: [], meetings: [], departments: [], changeSets: [] }
  const ws = computed(() => built.value ?? empty)

  // ── reads ──────────────────────────────────────────────────────────────────────────────
  const org = computed(() => ({
    id: raw.value?.org.id ?? '', name: raw.value?.org.name ?? '', draftThreshold: Number(raw.value?.org.draft_threshold ?? 0.7), timeZone: raw.value?.org.time_zone ?? 'UTC',
    handlesPhi: raw.value?.org.handles_phi ?? false, meetingRetentionDays: raw.value?.org.meeting_retention_days ?? null,
    documentRetentionYears: raw.value?.org.document_retention_years ?? 6, defaultReviewMonths: raw.value?.org.default_review_months ?? 12,
    reminderDays: raw.value?.org.reminder_days ?? DEFAULT_REMINDER_DAYS,
    /** The shared demo: its people, decision authority rules and approval rules stay as they are */
    locked: raw.value?.org.members_locked ?? false,
    /** A visitor's private copy of the demo (server/utils/demo-copies.ts), deleted at demoExpiresAt */
    demoCopy: raw.value?.org.demo_copy ?? false,
    demoExpiresAt: raw.value?.org.demo_expires_at ?? null,
    /** What is older than this was written for the demo */
    sampleBefore: raw.value?.org.sample_before ?? null,
  }))
  /** Whether something dated `at` is sample data written for the demo, not something someone added */
  const isSample = (at: string | null | undefined) => !!org.value.sampleBefore && !!at && at < org.value.sampleBefore
  const members = computed(() => ws.value.members)
  const me = computed(() => members.value.find((m) => m.id === user.value?.id) ?? null)
  const myAccess = computed<MemberRole>(() => me.value?.access ?? 'viewer')
  const isAdmin = computed(() => myAccess.value === 'owner' || myAccess.value === 'admin')
  const canEdit = computed(() => myAccess.value !== 'viewer')
  const currentUser = computed(() => me.value ?? { id: user.value?.id ?? '', name: user.value?.name ?? '', role: '', initials: '' })
  const documents = computed(() => ws.value.documents)
  const conversations = computed(() => ws.value.conversations)
  const decisions = computed(() => ws.value.decisions)
  const revisions = computed(() => ws.value.revisions)
  const auditEvents = computed(() => ws.value.auditEvents)
  const invitations = computed(() => ws.value.invitations)
  /** The workspace's approval rules (one policy for every SOP). */
  const policy = computed<ApprovalPolicy>(() => effectivePolicy(raw.value?.workflows ?? []))
  const policyUpdatedAt = computed(() => raw.value?.workflows.find((w) => w.document_id === null)?.updated_at ?? null)
  const integrations = computed(() => raw.value?.integrations ?? [])
  const channels = computed(() => raw.value?.channels ?? [])
  const meetings = computed(() => ws.value.meetings)
  const meetingById = (id: string) => meetings.value.find((m) => m.id === id)
  const departments = computed(() => ws.value.departments)
  const changeSets = computed(() => ws.value.changeSets)
  const changeSetById = (id: string | null | undefined) => (id ? changeSets.value.find((c) => c.id === id) : undefined)
  const changeSetByRef = (ref: string) => changeSets.value.find((c) => c.ref.toLowerCase() === ref.toLowerCase() || c.id === ref)
  const decisionByRef = (ref: string) => decisions.value.find((d) => d.ref.toLowerCase() === ref.toLowerCase() || d.id === ref)
  /** The workspace's decision authority rules (the defaults until an admin saves some) */
  const authorityRules = computed<AuthorityRule[]>(() => authorityRulesFrom(raw.value?.authority?.rules))
  const authorityCustomized = computed(() => Array.isArray(raw.value?.authority?.rules) && (raw.value!.authority!.rules as unknown[]).length > 0)
  const authorityUpdatedAt = computed(() => raw.value?.authority?.updated_at ?? null)

  const documentById = (id: string) => documents.value.find((d) => d.id === id)
  const decisionById = (id: string | null | undefined) => (id ? decisions.value.find((d) => d.id === id) : undefined)
  const conversationById = (id: string | null | undefined) => (id ? conversations.value.find((c) => c.id === id) : undefined)
  const revisionById = (id: string) => revisions.value.find((r) => r.id === id)
  const revisionByRef = (ref: string) => revisions.value.find((r) => r.ref.toLowerCase() === ref.toLowerCase() || r.id === ref)
  const sectionById = (id: string) => documents.value.flatMap((d) => d.sections).find((s) => s.id === id)
  const memberById = (id: string) => members.value.find((m) => m.id === id)

  const reviewQueue = computed(() => revisions.value.filter((r) => r.status === 'pending' || r.status === 'changes_requested'))
  const myQueue = computed(() => reviewQueue.value.filter((r) => {
    const stage = Math.min(...r.approvers.filter((a) => a.action === 'pending').map((a) => a.stage ?? 1))
    return r.approvers.some((a) => a.person.id === user.value?.id && a.action === 'pending' && (a.stage ?? 1) === stage)
  }))
  const openDecisions = computed(() => decisions.value.filter((d) => d.status !== 'approved' && d.status !== 'rejected' && d.status !== 'dismissed'))
  const series = computed(() => analyticsSeries(decisions.value, revisions.value))
  const weeklyDecisions = computed(() => series.value)
  const timeToApproval = computed(() => series.value.timeToApproval)

  // ── loading ────────────────────────────────────────────────────────────────────────────
  async function loadMemberships() {
    const { data, error } = await (await backend()).from('org_member').select('org_id, role, organization(name)').eq('user_id', user.value!.id)
    if (error) throw error
    memberships.value = (data ?? []).map((m: any) => ({ orgId: m.org_id, orgName: m.organization?.name ?? '', access: m.role })).sort((a, b) => a.orgName.localeCompare(b.orgName))
    return memberships.value
  }

  async function fetchWorkspace(id: string): Promise<RawWorkspace> {
    const db = await backend()
    const [org, members, documents, conversations, decisions, revisions, workflows, audit, integrations, channels, invitations, meetings, departments, changeSets, authority, formerMembers] = await Promise.all([
      db.from('organization').select('*').eq('id', id).single(),
      // Each list is read to the end, a page at a time in an order that doesn't change between pages:
      // the Data API answers at most 1,000 rows a request
      readAll((from, to) => db.from('org_member').select('*').eq('org_id', id).order('joined_at').order('user_id').range(from, to)),
      readAll((from, to) => db.from('document').select(`*, document_section(${SECTION_COLUMNS}), document_version(version, label, effective_on, summary, revision_id, created_at, created_by), document_review(*), document_acknowledgment(version, user_id, signed_name, acknowledged_at)`).eq('org_id', id).order('created_at').order('id').range(from, to)),
      readAll((from, to) => db.from('conversation').select('*, message(*)').eq('org_id', id).order('created_at').order('id').range(from, to)),
      readAll((from, to) => db.from('decision').select('*, decision_evidence(message_id, role)').eq('org_id', id).order('detected_at').order('id').range(from, to)),
      readAll((from, to) => db.from('revision').select(`${REVISION_COLUMNS}, approval(*)`).eq('org_id', id).order('created_at').order('id').range(from, to)),
      readAll((from, to) => db.from('approval_workflow').select('*').eq('org_id', id).order('id').range(from, to)),
      db.from('audit_event').select('*').eq('org_id', id).order('at', { ascending: false }).limit(500),
      readAll((from, to) => db.from('integration').select('*').eq('org_id', id).order('id').range(from, to)),
      readAll((from, to) => db.from('monitored_channel').select('*').eq('org_id', id).order('name').order('id').range(from, to)),
      readAll((from, to) => db.from('invitation').select('*').eq('org_id', id).order('created_at', { ascending: false }).order('id').range(from, to)), // admins only; [] for others
      db.from('meeting').select('*').eq('org_id', id).order('created_at', { ascending: false }).limit(200),
      readAll((from, to) => db.from('department').select('*').eq('org_id', id).order('created_at').order('id').range(from, to)),
      readAll((from, to) => db.from('change_set').select('*').eq('org_id', id).order('created_at').order('id').range(from, to)),
      db.from('decision_authority').select('*').eq('org_id', id).maybeSingle(),
      readAll((from, to) => db.from('former_member').select('user_id, name').eq('org_id', id).order('left_at').order('user_id').range(from, to)),
    ])
    const failed = [org, members, documents, conversations, decisions, revisions, workflows, audit, integrations, channels, invitations, meetings, departments, changeSets, authority, formerMembers].find((r) => r.error)
    if (failed) throw failed.error
    return {
      org: org.data!, members: members.data!, documents: documents.data as any, conversations: conversations.data as any, decisions: decisions.data as any,
      revisions: revisions.data as any, workflows: workflows.data!, audit: audit.data!, integrations: integrations.data!, channels: channels.data!,
      invitations: invitations.data!, meetings: meetings.data!, departments: departments.data!, changeSets: changeSets.data!, authority: authority.data,
      formerMembers: formerMembers.data!,
    }
  }

  let inflight: Promise<void> | null = null
  /** Loads memberships and the current workspace once per sign-in; pages can rely on it after the route middleware. */
  async function ensureLoaded() {
    if (status.value === 'ready' && memberships.value) return
    if (inflight) return inflight
    inflight = (async () => {
      status.value = 'loading'
      try {
        // The workspace open last time starts loading while the memberships are checked; if the
        // person is no longer in it, row level security gives nothing back and it's not used
        const saved = import.meta.client ? localStorage.getItem(ORG_KEY) : null
        const likely = orgId.value ?? saved
        const early = likely ? fetchWorkspace(likely).catch(() => null) : null
        const list = await loadMemberships()
        if (!list.length) {
          raw.value = null
          status.value = 'ready'
          return
        }
        orgId.value = list.find((m) => m.orgId === likely)?.orgId ?? list[0]!.orgId
        raw.value = (orgId.value === likely ? await early : null) ?? await fetchWorkspace(orgId.value)
        status.value = 'ready'
        loadError.value = null
      } catch (e: any) {
        console.warn('[workspace] load failed', e)
        // Shown under "Couldn't load …" in place of the page (WorkspaceNotice), with a way to try again
        loadError.value = 'Check your connection, then try again.'
        status.value = 'error'
      } finally {
        inflight = null
      }
    })()
    return inflight
  }

  async function refresh() {
    if (!orgId.value) return
    try {
      raw.value = await fetchWorkspace(orgId.value)
    } catch (e) {
      console.warn('[workspace] refresh failed', e)
    }
  }

  async function switchOrg(id: string) {
    if (!memberships.value?.some((m) => m.orgId === id)) return
    orgId.value = id
    localStorage.setItem(ORG_KEY, id)
    status.value = 'loading'
    raw.value = await fetchWorkspace(id)
    status.value = 'ready'
  }

  function reset() {
    raw.value = null
    memberships.value = null
    orgId.value = null
    status.value = 'idle'
  }

  async function run(fn: (db: Awaited<ReturnType<typeof backend>>) => PromiseLike<{ error: any }>, fallback?: string): Promise<ActionResult> {
    try {
      const { error } = await fn(await backend())
      if (error) return { error: friendlyError(error, fallback) }
      await refresh()
      return { error: null }
    } catch (e) {
      console.warn('[workspace] action failed', e)
      return { error: 'Could not reach the server. Check your connection and try again.' }
    }
  }

  // ── organizations ──────────────────────────────────────────────────────────────────────
  async function createOrganization(name: string): Promise<ActionResult> {
    try {
      const db = await backend()
      const { data, error } = await db.rpc('create_organization', { org_name: name })
      if (error) return { error: friendlyError(error) }
      // Version labels use the workspace's own date, so start it in the creator's time zone (best effort; Settings can change it)
      await db.from('organization').update({ time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone }).eq('id', data as string)
      localStorage.setItem(ORG_KEY, data as string)
      orgId.value = data as string
      status.value = 'idle'
      await ensureLoaded()
      return { error: null }
    } catch {
      return { error: 'Could not reach the server. Check your connection and try again.' }
    }
  }

  async function updateOrganization(patch: { name?: string; draft_threshold?: number; time_zone?: string; handles_phi?: boolean; meeting_retention_days?: number | null; document_retention_years?: number; default_review_months?: number; reminder_days?: number }): Promise<ActionResult> {
    const r = await run((db) => db.from('organization').update(patch).eq('id', orgId.value!).select('id').single(), 'Could not save the organization.')
    if (!r.error) await Promise.all([audit('organization.updated', 'organization', orgId.value!, patch.name ?? org.value.name, patch), loadMemberships()]).then(refresh)
    return r
  }

  // ── members and invitations ────────────────────────────────────────────────────────────
  const audit = (action: string, target_type: string, target_id: string, target_label: string, detail: Record<string, unknown> = {}) =>
    backend().then((db) => db.from('audit_event').insert({ org_id: orgId.value!, action, target_type, target_id, target_label, detail: detail as any }))

  async function invite(email: string, access: Exclude<MemberRole, 'owner'>): Promise<ActionResult & { token?: string }> {
    try {
      const db = await backend()
      const { data, error } = await db.from('invitation').insert({ org_id: orgId.value!, email: email.trim(), role: access }).select('token').single()
      if (error) return { error: error.code === 'WRITE_CONFLICT' ? 'That person already has a pending invitation.' : friendlyError(error, 'Could not create the invitation.') }
      await audit('member.invited', 'invitation', email, email.trim(), { role: access })
      await refresh()
      return { error: null, token: data.token }
    } catch {
      return { error: 'Could not reach the server. Check your connection and try again.' }
    }
  }
  const revokeInvite = (id: string) => run((db) => db.from('invitation').update({ status: 'revoked' }).eq('id', id).select('id').single(), 'Could not revoke the invitation.')
  async function changeRole(userId: string, access: Exclude<MemberRole, 'owner'>) {
    const m = memberById(userId)
    const r = await run((db) => db.from('org_member').update({ role: access }).eq('org_id', orgId.value!).eq('user_id', userId).select('user_id').single(), 'Could not change the role.')
    if (!r.error && m) await audit('member.role_changed', 'member', userId, m.name, { role: access }).then(refresh)
    return r
  }
  /** Owners and admins: a member's job title and team (a department, or '' for none) */
  const updateMember = (userId: string, patch: { title: string; team: string }) =>
    viaApi<{ changed: boolean; rechecked: number; decisionsChanged: number }>(`/api/members/${encodeURIComponent(userId)}`, patch, 'Could not save the change.')
  /** Your own name, on your account and in every workspace you're in */
  async function renameMe(name: string): Promise<ActionResult> {
    const r = await viaApi<{ name: string }>('/api/account/name', { name }, 'Could not change your name.')
    const auth = useAuth()
    if (!r.error && r.data?.name && auth.user.value) auth.user.value = { ...auth.user.value, name: r.data.name }
    return r
  }
  async function removeMember(userId: string) {
    const m = memberById(userId)
    const r = await run((db) => db.from('org_member').delete().eq('org_id', orgId.value!).eq('user_id', userId).select('user_id').single(), 'Could not remove the member.')
    if (!r.error && m) await audit('member.removed', 'member', userId, m.name).then(refresh)
    return r
  }

  /** Leaves the current workspace. Owners can't leave; they have to hand ownership over first. */
  async function leaveWorkspace(): Promise<ActionResult> {
    const id = orgId.value
    if (!id || !me.value || me.value.access === 'owner') return { error: 'Owners can’t leave their workspace.' }
    await audit('member.left', 'member', me.value.id, me.value.name)
    try {
      const { error } = await (await backend()).from('org_member').delete().eq('org_id', id).eq('user_id', me.value.id).select('user_id').single()
      if (error) return { error: friendlyError(error, 'Could not leave the workspace.') }
    } catch {
      return { error: 'Could not reach the server. Check your connection and try again.' }
    }
    if (import.meta.client) localStorage.removeItem(ORG_KEY)
    reset()
    return { error: null }
  }

  // ── revisions ──────────────────────────────────────────────────────────────────────────
  async function act(revisionId: string, action: 'approve' | 'approve_all' | 'request_changes' | 'reject', note?: string): Promise<ActionResult & { status?: string }> {
    try {
      const db = await backend()
      const { data, error } = await db.rpc('act_on_revision', { p_revision: revisionId, p_action: action, p_note: note ?? undefined })
      if (error) return { error: friendlyError(error) }
      // A publish queues its changed sections for the search index: run that now rather than at the
      // next background run (searches catch up anyway)
      if (data === 'published') api('/api/jobs/run', { orgId: orgId.value }).catch(() => {})
      await refresh()
      return { error: null, status: data as string }
    } catch {
      return { error: 'Could not reach the server. Check your connection and try again.' }
    }
  }
  const approveAndPublish = (revisionId: string) => act(revisionId, 'approve_all')
  /** Saves the draft text and when it takes effect (null: on the day it's published). */
  async function updateDraft(revisionId: string, after: string, effectiveOn: string | null = revisionById(revisionId)?.effectiveOn ?? null) {
    const rev = revisionById(revisionId)
    const r = await run((db) => db.from('revision').update({ after, effective_on: effectiveOn }).eq('id', revisionId).select('id').single(), 'Could not save the draft.')
    if (!r.error && rev) {
      const dateChanged = (rev.effectiveOn ?? null) !== effectiveOn
      await audit('revision.edited', 'revision', rev.ref, rev.title, dateChanged ? { effective_on: effectiveOn } : undefined).then(refresh)
    }
    return r
  }

  // ── approval rules ───────────────────────────────────────────────────────────────────
  async function savePolicy(next: ApprovalPolicy): Promise<ActionResult> {
    const rows = raw.value?.workflows ?? []
    const existing = rows.find((w) => w.document_id === null)
    const r = await run((db) =>
      existing
        ? db.from('approval_workflow').update({ graph: next as any, name: 'Approval rules', updated_by: user.value!.id, updated_at: new Date().toISOString() }).eq('id', existing.id).select('id').single()
        : db.from('approval_workflow').insert({ org_id: orgId.value!, document_id: null, graph: next as any, name: 'Approval rules' }).select('id').single(),
    'Could not save the approval rules.')
    if (r.error) return r
    // Per-SOP workflows from earlier versions are now rules in this policy
    const legacy = rows.filter((w) => w.document_id)
    if (legacy.length) await backend().then((db) => db.from('approval_workflow').delete().in('id', legacy.map((w) => w.id)))
    await audit('workflow.saved', 'workflow', 'rules', 'approval rules', { rules: next.rules.length }).then(refresh)
    return r
  }

  // ── meetings (server routes: the notetaker is run by Sopee's server) ──────────────────
  async function viaApi<T extends Record<string, unknown> = { id?: string }>(path: string, body: Record<string, unknown>, fallback: string, opts: { reload?: boolean } = {}): Promise<ActionResult & { id?: string; data?: T }> {
    try {
      const r = await api<T>(path, { orgId: orgId.value, ...body })
      if (opts.reload !== false) await refresh()
      return { error: null, id: (r as { id?: string } | null)?.id, data: r }
    } catch (e) {
      if (opts.reload !== false) await refresh()
      return { error: apiError(e, fallback) }
    }
  }
  /** Sends the notetaker. `consent`: the requester confirms everyone knows it will be recorded */
  const sendNotetaker = (url: string, title: string, consent: boolean) => viaApi('/api/meetings', { url, title: title || undefined, consent }, 'Could not send the notetaker.')
  /** Takes it out of the call; `discard` throws away what it recorded */
  const removeNotetaker = (id: string, discard = false) => viaApi(`/api/meetings/${id}/leave`, { discard }, 'Could not remove the notetaker.')
  /** A transcript saved from a meeting app: kept like a recorded one, and read for decisions at once */
  async function addTranscript(input: { text: string; title: string; platform: string; startedAt?: string; consent: boolean }) {
    const r = await viaApi('/api/meetings/transcript', { ...input, title: input.title || undefined }, 'Could not add the transcript.')
    if (!r.error) void runJobs()
    return r
  }
  /** Whether this Sopee can transcribe meeting recordings (its AWS side is set up) */
  async function recordingsAvailable(): Promise<boolean> {
    try {
      return (await api<{ available: boolean }>(`/api/meetings/audio?orgId=${orgId.value}`)).available
    } catch {
      return false
    }
  }
  /**
   * A meeting recording: Sopee keeps the meeting, the browser uploads the file straight to the
   * recordings bucket, and Amazon Transcribe turns it into a transcript that is read for decisions.
   * `onProgress` gets the share uploaded, 0 to 1. Resolves once the upload is done, not the transcript.
   */
  async function addRecording(file: File, input: { title: string; platform: string; startedAt?: string; consent: boolean }, onProgress?: (share: number) => void, signal?: AbortSignal) {
    let id: string
    let upload: { url: string; fields: Record<string, string> }
    try {
      ({ id, upload } = await api<{ id: string; upload: { url: string; fields: Record<string, string> } }>('/api/meetings/audio', {
        orgId: orgId.value, fileName: file.name, type: file.type, bytes: file.size, ...input, title: input.title || undefined,
      }))
    } catch (e) {
      return { error: apiError(e, 'Could not add the recording.') }
    }
    const sent = await new Promise<string | null>((resolve) => {
      const form = new FormData()
      for (const [k, v] of Object.entries(upload.fields)) form.append(k, v)
      form.append('file', file)
      const xhr = new XMLHttpRequest()
      xhr.open('POST', upload.url)
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
      xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300 ? null : 'The recording didn’t upload. Try again.')
      xhr.onerror = () => resolve('The recording didn’t upload. Check your connection and try again.')
      xhr.onabort = () => resolve('Upload stopped.')
      signal?.addEventListener('abort', () => xhr.abort(), { once: true })
      xhr.send(form)
    })
    if (sent) {
      await api(`/api/meetings/${id}/recording`, { orgId: orgId.value, action: 'cancel' }).catch(() => {})
      await refresh()
      return { error: sent }
    }
    const r = await viaApi(`/api/meetings/${id}/recording`, { action: 'uploaded' }, 'The recording didn’t upload. Try again.')
    return r.error ? r : { error: null, id }
  }
  /** Reminds everyone in the workspace of what's waiting on them now, instead of the next weekday morning (admins) */
  const sendReminders = () => viaApi<{ reminded: number }>('/api/notifications/remind', {}, 'Could not send the reminders.', { reload: false })
  const deleteMeetingTranscript = (id: string) => viaApi(`/api/meetings/${id}/delete-transcript`, {}, 'Could not delete the transcript.')
  /** Deletes a meeting no decision came from, so it leaves the list */
  const deleteMeeting = (id: string) => viaApi(`/api/meetings/${id}/delete`, {}, 'Could not delete the meeting.', { reload: false })
  /** Says who a voice in a meeting's transcript is: a member, or the name of someone who isn't one */
  const nameSpeaker = (id: string, speaker: string, as: { userId: string } | { name: string }) =>
    viaApi<{ lines: number; rechecked: { ref: string; authority: string }[] }>(`/api/meetings/${id}/speakers`, { speaker, ...as }, 'Could not name the speaker.')

  // ── library (server routes: they check the caller, number documents and route approvals) ──
  const createDocument = (input: { title: string; docType: string; departmentId?: string; ownerId?: string; reviewIntervalMonths?: number; requiresAcknowledgment?: boolean; markdown: string; origin: string }) =>
    viaApi<{ id: string; number: string; ref: string }>('/api/documents', input, 'Could not create the document.')
  /** One version's text, for editing it in place. The workspace load leaves it out to stay small. */
  async function versionMarkdown(documentId: string, version: number): Promise<{ error: string | null; markdown: string }> {
    try {
      const { data, error } = await (await backend()).from('document_version').select('markdown').eq('document_id', documentId).eq('version', version).maybeSingle()
      if (error) return { error: friendlyError(error, 'Could not open the document.'), markdown: '' }
      return { error: null, markdown: data?.markdown ?? '' }
    } catch {
      return { error: 'Could not reach the server. Check your connection and try again.', markdown: '' }
    }
  }
  const openDocumentDraft = (documentId: string) => viaApi<{ ref: string; created: boolean }>(`/api/documents/${documentId}/draft`, {}, 'Could not start a new version.')
  /** Autosave: no reload, so the editor keeps its own state while you type */
  const saveDocumentDraft = (documentId: string, draft: { markdown: string; title: string; rationale: string; changeType: string | null; effectiveOn: string | null }) =>
    viaApi<{ ref: string; status: string; sections: number }>(`/api/documents/${documentId}/draft/save`, draft, 'Could not save the draft.', { reload: false })
  const submitDocumentDraft = (documentId: string) => viaApi<{ ref: string }>(`/api/documents/${documentId}/draft/submit`, {}, 'Could not send the draft.')
  const discardDocumentDraft = (documentId: string) => viaApi<{ deletedDocument: boolean }>(`/api/documents/${documentId}/draft/discard`, {}, 'Could not discard the draft.')
  const updateDocument = (documentId: string, patch: { title?: string; docType?: string; departmentId?: string; ownerId?: string; reviewIntervalMonths?: number; requiresAcknowledgment?: boolean }) =>
    viaApi(`/api/documents/${documentId}/properties`, patch, 'Could not save the properties.')
  const reviewDocument = (documentId: string, outcome: 'current' | 'needs_revision', note?: string) =>
    viaApi<{ nextReviewOn: string | null }>(`/api/documents/${documentId}/review`, { outcome, note: note || undefined }, 'Could not record the review.')
  const acknowledgeDocument = (documentId: string, version: number) => viaApi(`/api/documents/${documentId}/acknowledge`, { version }, 'Could not record your acknowledgment.')
  const archiveDocument = (documentId: string, reason: string) => viaApi<{ retainUntil: string }>(`/api/documents/${documentId}/archive`, { reason }, 'Could not archive the document.')
  const restoreDocument = (documentId: string) => viaApi(`/api/documents/${documentId}/restore`, {}, 'Could not restore the document.')
  const deleteDocument = (documentId: string) => viaApi(`/api/documents/${documentId}/delete`, {}, 'Could not delete the document.')

  async function createDepartment(name: string, code: string): Promise<ActionResult> {
    const r = await run((db) => db.from('department').insert({ org_id: orgId.value!, name: name.trim(), code }).select('id').single(), 'Could not create the department.')
    if (r.error && /conflict|exists/i.test(r.error)) return { error: 'A department with that name or code already exists.' }
    if (!r.error) await audit('department.created', 'department', code, name.trim(), { code }).then(refresh)
    return r
  }
  /** Renames a department and its team everywhere it's used: members, decisions, authority and approval rules */
  async function renameDepartment(id: string, name: string) {
    const r = await viaApi<{ changed: boolean; old: string; new: string; members: number; decisions: number; authority_rules: number; approval_rules: number }>(
      `/api/departments/${id}/rename`, { name: name.trim() }, 'Could not rename the department.')
    // After the reload, so what's on screen already has the new name when editors carry it over
    if (!r.error && r.data?.changed) teamRenamed.value = { from: r.data.old, to: r.data.new, n: (teamRenamed.value?.n ?? 0) + 1 }
    return r
  }
  async function deleteDepartment(id: string): Promise<ActionResult> {
    const dep = departments.value.find((d) => d.id === id)
    if (dep?.documentCount) return { error: `${dep.name} still has documents. Move them to another department first.` }
    const r = await run((db) => db.from('department').delete().eq('id', id).select('id').single(), 'Could not delete the department.')
    if (!r.error && dep) await audit('department.deleted', 'department', dep.code, dep.name).then(refresh)
    return r
  }

  // ── decisions (server routes: decisions are written by Sopee's server only) ──────────────
  /** Confirm a decision the authority rules couldn't settle, dismiss it, or bring a dismissed one back */
  const reviewDecision = (decisionId: string, action: 'confirm' | 'dismiss' | 'restore', note = '') =>
    viaApi(`/api/decisions/${decisionId}/review`, { action, note }, action === 'confirm' ? 'Could not confirm the decision.' : action === 'dismiss' ? 'Could not dismiss the decision.' : 'Could not restore the decision.')
  const saveAuthority = (rules: AuthorityRule[]) =>
    viaApi<{ rechecked: number; changed: number }>('/api/decisions/authority', { rules }, 'Could not save the decision authority rules.')
  const analyzeImpact = (decisionId: string) =>
    viaApi<DecisionImpact & Record<string, unknown>>(`/api/decisions/${decisionId}/impact`, {}, 'Could not analyze the impact.')
  /** A draft of one section's new text; creates nothing */
  const draftForDecision = (decisionId: string, sectionId: string, change: string) =>
    viaApi<{ sectionId: string; before: string; after: string; summary: string; unchanged: boolean }>(`/api/decisions/${decisionId}/draft`, { sectionId, change }, 'Could not draft this section.', { reload: false })
  const createChangeSet = (input: { decisionId?: string; title: string; rationale: string; changeType: string; effectiveOn: string | null; teams?: string[]; items: { sectionId: string; after: string; expectBefore?: string }[] }) =>
    viaApi<{ ref: string; revisions: string[] }>('/api/change-sets', input, 'Could not create the change request.')
  /** Runs due background work (reading conversations for decisions, indexing published sections) for this workspace; `now` doesn't wait for a conversation to go quiet */
  async function runJobs(now = false): Promise<{ error: string | null; done: number; remaining: number }> {
    try {
      const r = await api<{ done: number; remaining: number; failed: number }>('/api/jobs/run', { orgId: orgId.value, now })
      if (r.done || r.failed) await refresh()
      return { error: null, done: r.done, remaining: r.remaining }
    } catch (e) {
      return { error: apiError(e, 'Could not check for new decisions.'), done: 0, remaining: 0 }
    }
  }

  /** Start over: a fresh private copy of the demo in place of this one (server/api/demo/restart.post.ts) */
  async function restartDemo(): Promise<ActionResult> {
    try {
      const r = await api<{ orgId: string }>('/api/demo/restart', { orgId: orgId.value })
      localStorage.setItem(ORG_KEY, r.orgId)
      reset()
      await ensureLoaded()
      return { error: null }
    } catch (e) {
      return { error: apiError(e, 'Could not start over. Try again in a moment.') }
    }
  }

  // ── channels ───────────────────────────────────────────────────────────────────────────
  const setChannelEnabled = (id: string, enabled: boolean) =>
    viaApi(`/api/integrations/${channels.value.find((c) => c.id === id)?.provider ?? 'slack'}/channels/${id}`, { enabled }, 'Could not update the channel.')

  return {
    status, loadError, memberships, orgId, ensureLoaded, refresh, switchOrg, reset, restartDemo, isSample,
    org, members, me, myAccess, isAdmin, canEdit, currentUser, documents, conversations, decisions, revisions, auditEvents, invitations, policy, policyUpdatedAt,
    integrations, channels, meetings, meetingById, addTranscript, recordingsAvailable, addRecording, weeklyDecisions, timeToApproval, reviewQueue, myQueue, openDecisions,
    documentById, decisionById, conversationById, revisionById, revisionByRef, sectionById, memberById,
    createOrganization, updateOrganization, invite, revokeInvite, changeRole, updateMember, renameMe, removeMember, leaveWorkspace,
    act, approveAndPublish, updateDraft, savePolicy, setChannelEnabled, sendNotetaker, removeNotetaker, deleteMeetingTranscript, deleteMeeting, nameSpeaker,
    departments, createDocument, versionMarkdown, openDocumentDraft, saveDocumentDraft, submitDocumentDraft, discardDocumentDraft, updateDocument, reviewDocument,
    acknowledgeDocument, archiveDocument, restoreDocument, deleteDocument, createDepartment, renameDepartment, deleteDepartment, teamRenamed: readonly(teamRenamed),
    changeSets, changeSetById, changeSetByRef, decisionByRef, authorityRules, authorityCustomized, authorityUpdatedAt,
    reviewDecision, saveAuthority, analyzeImpact, draftForDecision, createChangeSet, runJobs, sendReminders,
  }
}

export type Workspace = ReturnType<typeof useSopee>
export type { Database }
