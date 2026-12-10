import type { Revision } from '#shared/types/sopee'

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
