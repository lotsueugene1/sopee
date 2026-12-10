import type { ChangeSet, Decision, DocVersion, Member, Revision, SopDocument } from '#shared/types/sopee'

/*
 * How far a decision has got into the company: which documents have been updated, when the change
 * applies, and who has confirmed reading the new versions, by team. Pure: computed from what the
 * workspace already loaded.
 */

export interface RolloutChange {
  revision: Revision
  document: SopDocument
  /** The version this change became, once published */
  version: DocVersion | null
}

export interface TeamAcknowledgment {
  team: string
  acknowledged: number
  total: number
  /** Who hasn't confirmed yet */
  waiting: Member[]
}

export interface Rollout {
  stage: 'none' | 'in_review' | 'scheduled' | 'in_force' | 'rejected'
  changes: RolloutChange[]
  changeSet: ChangeSet | null
  documents: number
  published: number
  /** YYYY-MM-DD the changes apply from: the latest effective date, or the last publish day */
  effectiveOn: string | null
  /** Documents among these that staff must confirm reading */
  needAcknowledgment: SopDocument[]
  teams: TeamAcknowledgment[]
  acknowledged: number
  audience: number
}

const OPEN = new Set(['draft', 'drafted', 'pending', 'changes_requested', 'approved'])

export function rolloutFor(
  decision: Pick<Decision, 'id'>,
  ws: { revisions: Revision[]; documents: SopDocument[]; members: Member[]; changeSets: ChangeSet[] },
  today: string,
): Rollout {
  // The latest attempt per section: a rejected change that was redrafted doesn't count against it
  const all = ws.revisions.filter((r) => r.decisionId === decision.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const latest = new Map<string, Revision>()
  for (const r of all) latest.set(r.sectionId ?? `${r.documentId}:${r.id}`, r)
  const changes: RolloutChange[] = [...latest.values()].flatMap((revision) => {
    const document = ws.documents.find((d) => d.id === revision.documentId)
    if (!document) return []
    const version = document.versions?.find((v) => v.revisionId === revision.id) ?? null
    return [{ revision, document, version }]
  }).sort((a, b) => a.document.number.localeCompare(b.document.number, 'en', { numeric: true }))

  const changeSet = ws.changeSets.find((c) => c.decisionId === decision.id && c.status !== 'rejected') ?? ws.changeSets.find((c) => c.decisionId === decision.id) ?? null
  const docIds = [...new Set(changes.map((c) => c.document.id))]
  const publishedDocs = new Set(changes.filter((c) => c.revision.status === 'published').map((c) => c.document.id))
  const days = changes.filter((c) => c.version).map((c) => c.version!.effectiveOn)
  const effectiveOn = days.length ? days.sort().at(-1)! : changes.map((c) => c.revision.effectiveOn).filter((d): d is string => !!d).sort().at(-1) ?? null

  let stage: Rollout['stage'] = 'none'
  if (changes.length) {
    if (changes.some((c) => OPEN.has(c.revision.status))) stage = 'in_review'
    else if (!publishedDocs.size) stage = 'rejected'
    else stage = effectiveOn && effectiveOn > today ? 'scheduled' : 'in_force'
  }

  // Confirmations: everyone must confirm each published version that asks for it (or a later one)
  const needAcknowledgment = changes.filter((c) => c.version && c.document.requiresAcknowledgment).map((c) => c.document)
    .filter((d, i, list) => list.findIndex((x) => x.id === d.id) === i)
  const versionOf = new Map(changes.filter((c) => c.version).map((c) => [c.document.id, c.version!.version]))
  const done = (m: Member) => needAcknowledgment.every((d) => d.acknowledgments.some((a) => a.userId === m.id && a.version >= (versionOf.get(d.id) ?? Infinity)))
  const byTeam = new Map<string, Member[]>()
  for (const m of ws.members) {
    const team = m.team?.trim() || 'No team'
    byTeam.set(team, [...(byTeam.get(team) ?? []), m])
  }
  const teams: TeamAcknowledgment[] = needAcknowledgment.length
    ? [...byTeam].map(([team, people]) => {
        const waiting = people.filter((m) => !done(m))
        return { team, total: people.length, acknowledged: people.length - waiting.length, waiting }
      }).sort((a, b) => a.acknowledged / a.total - b.acknowledged / b.total || a.team.localeCompare(b.team))
    : []

  return {
    stage, changes, changeSet, documents: docIds.length, published: publishedDocs.size, effectiveOn, needAcknowledgment, teams,
    acknowledged: teams.reduce((n, t) => n + t.acknowledged, 0), audience: teams.reduce((n, t) => n + t.total, 0),
  }
}
