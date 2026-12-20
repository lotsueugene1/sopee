import type { Approver, Revision } from '#shared/types/sopee'

/**
 * Who a change is waiting on: the people at its earliest stage still pending, and whether the
 * viewer is one of them (and may approve it: the rules can stop people approving their own change).
 */
export function approvalTurn(r: Pick<Revision, 'approvers' | 'proposedBy' | 'selfApproval'>, viewerId: string | null | undefined) {
  const pending = r.approvers.filter((a) => a.action === 'pending')
  if (!pending.length) return { stage: null, waitingOn: [] as string[], mine: false }
  const stage = Math.min(...pending.map((a) => a.stage ?? 1))
  const now = pending.filter((a) => (a.stage ?? 1) === stage)
  const own = !!viewerId && r.proposedBy?.id === viewerId && !r.selfApproval
  return { stage, waitingOn: now.map((a) => a.person.name), mine: !!viewerId && !own && now.some((a) => a.person.id === viewerId) }
}

/** The open changes still waiting on someone's approval (theirs to give at some step) */
export function waitingOnPerson<R extends Pick<Revision, 'ref' | 'status' | 'approvers'>>(revisions: R[], personId: string | null | undefined): R[] {
  if (!personId) return []
  return revisions.filter((r) => (r.status === 'pending' || r.status === 'changes_requested') && r.approvers.some((a) => a.person.id === personId && a.action === 'pending'))
}

/**
 * What happens to those changes once the person can no longer approve (they leave, are removed or
 * become a viewer): the database drops them from each step, and a step nobody else can approve
 * goes to the owners and admins. `whose` is "their" or "your".
 */
export function handOnNote(refs: string[], whose: 'their' | 'your'): string {
  if (!refs.length) return ''
  const one = refs.length === 1
  const named = refs.length > 4 ? [...refs.slice(0, 3), `${refs.length - 3} more`] : refs
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(named)
  return one
    ? `${list} is waiting on ${whose} approval. The other approvers on that step can still approve it; if there are none, any owner or admin can.`
    : `${list} are waiting on ${whose} approval. The other approvers on those steps can still approve them; where there are none, any owner or admin can.`
}

/**
 * How many approvals a change needs and has: one from an "any one of" step, one from each person on
 * an "all of" step. Someone taken off a step (they left, say) isn't counted, nor is anyone skipped
 * once their "any one of" step was approved.
 */
export function approvalTally(approvers: Pick<Approver, 'action' | 'stage' | 'mode'>[]): { done: number; needed: number } {
  const stages = new Map<number, typeof approvers>()
  for (const a of approvers) stages.set(a.stage ?? 1, [...(stages.get(a.stage ?? 1) ?? []), a])
  let done = 0
  let needed = 0
  for (const list of stages.values()) {
    const on = list.filter((a) => a.action !== 'skipped')
    const approved = on.filter((a) => a.action === 'approved').length
    if (list[0]?.mode === 'any') {
      if (!on.length) continue
      needed += 1
      done += approved ? 1 : 0
    } else {
      needed += on.length
      done += approved
    }
  }
  return { done, needed }
}
