import { z } from 'zod'
import { meetingName } from '#shared/meetings'
import type { AuthorityStatus, DecisionKind } from '#shared/decisions'
import type { ChangeType } from '#shared/workflow'
import type { TablesUpdate } from '#shared/types/db'
import { loadDirectory, makerFor, notifyConfirmers, verdictFor } from '../../../services/intelligence/workspace'

const Body = z.object({
  orgId: z.string(),
  /** The name the voice has in the transcript now, such as "Speaker 2" */
  speaker: z.string().trim().min(1).max(200),
  /** The member it is */
  userId: z.string().max(200).optional(),
  /** Or, for someone who isn't a member, their name */
  name: z.string().trim().min(1).max(80).optional(),
}).refine((b) => !!b.userId !== !!b.name, 'Choose a member or type a name')

const GENERIC = /^Speaker \d+$/
const WAITING = new Set(['detected', 'matched'])
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Says who a voice in a meeting's transcript is. A recording only knows "Speaker 2", whom no
 * authority rule can clear. Every line the voice spoke is credited to the member chosen (or to the
 * name typed, for someone who isn't one), and each decision it made that is still waiting is checked
 * against the authority rules again, as made by that person. Editors only.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const { orgId, speaker, userId, name } = parsed.data
  const who = await member(event, orgId, 'editor')
  if (await isDemoWorkspace(orgId)) {
    throw createError({ statusCode: 403, statusMessage: 'Speakers stay as they are in this shared demo, so every visitor sees the same transcripts.' })
  }

  const db = admin()
  const { data: m } = await db.from('meeting').select('*').eq('id', id).maybeSingle()
  if (!m || m.org_id !== orgId) throw createError({ statusCode: 404, statusMessage: 'That meeting no longer exists' })
  if (!m.conversation_id || m.transcript_deleted_at) throw createError({ statusCode: 409, statusMessage: 'This meeting has no transcript' })

  const dir = await loadDirectory(orgId)
  const person = userId ? dir.byId(userId) : null
  if (userId && !person) throw createError({ statusCode: 400, statusMessage: 'That person isn’t a member of this workspace' })
  const as = person
    ? { author_user_id: person.userId, author_name: person.name.slice(0, 200), author_title: person.title.slice(0, 200) }
    : { author_user_id: null, author_name: name!, author_title: '' }

  const { data: lines } = await db.from('message').select('id, author_name, author_external_id').eq('conversation_id', m.conversation_id)
  const first = (lines ?? []).find((l) => l.author_name === speaker)
  if (!first) throw createError({ statusCode: 404, statusMessage: `Nobody called ${speaker} speaks in this transcript` })
  // The same voice: its name here, or the recording's own id for it
  const ids = (lines ?? []).filter((l) => l.author_name === speaker || (!!first.author_external_id && l.author_external_id === first.author_external_id)).map((l) => l.id)
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await db.from('message').update(as).in('id', ids.slice(i, i + 200))
    if (error) {
      console.error('[meetings] speaker not named', error.code, error.message)
      throw createError({ statusCode: 500, statusMessage: 'Could not name the speaker' })
    }
  }

  // Decisions from this meeting: the ones the voice made are credited to the person and, while
  // still waiting, checked again; a summary that says "Speaker 2" says the name instead
  const maker = makerFor(dir, { userId: as.author_user_id, name: as.author_name, title: as.author_title })
  const said = new Set(ids)
  const named = (text: string) => (GENERIC.test(speaker) ? text.replace(new RegExp(`\\b${escape(speaker)}\\b`, 'g'), as.author_name) : text)
  const { data: decisions } = await db.from('decision')
    .select('id, ref, kind, status, confirmed_at, impacted_teams, change_type, decided_message_id, summary, detail, authority')
    .eq('conversation_id', m.conversation_id)
  const rechecked: { ref: string; authority: string }[] = []
  for (const d of decisions ?? []) {
    const patch: TablesUpdate<'decision'> = {}
    if (named(d.summary) !== d.summary) patch.summary = named(d.summary).slice(0, 500)
    if (d.detail && named(d.detail) !== d.detail) patch.detail = named(d.detail)
    const credited = !!d.decided_message_id && said.has(d.decided_message_id)
    const waiting = credited && WAITING.has(d.status) && !d.confirmed_at && d.kind !== 'suggestion'
    if (credited) Object.assign(patch, { decided_by_user_id: maker.userId, decided_by_name: maker.name.slice(0, 200), decided_by_title: maker.title.slice(0, 200) })
    if (waiting) {
      const v = verdictFor(dir, maker, d.impacted_teams ?? [], (d.change_type ?? null) as ChangeType | null)
      Object.assign(patch, { authority: v.status, authority_reason: v.reason.slice(0, 500) })
      rechecked.push({ ref: d.ref, authority: v.status })
    }
    if (!Object.keys(patch).length) continue
    const { error } = await db.from('decision').update(patch).eq('id', d.id)
    if (error) {
      console.warn('[meetings] decision not re-credited', d.ref, error.code, error.message)
      continue
    }
    if (waiting) {
      await notifyConfirmers(dir, {
        id: d.id, kind: d.kind as DecisionKind, authority: patch.authority as AuthorityStatus, confirmedAt: null, status: d.status,
        teams: d.impacted_teams ?? [], changeType: d.change_type,
      })
    }
  }

  await auditAs(who, orgId, 'meeting.speaker_named', { type: 'meeting', id: m.id, label: meetingName(m) }, {
    speaker, as: as.author_name, member: !!person, lines: ids.length, rechecked,
  })
  return { lines: ids.length, rechecked }
})
