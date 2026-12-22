import { z } from 'zod'

/*
 * Decisions as people see them: what kind of statement it was, whether the person who made it was
 * allowed to, which messages show it, and which SOP sections it changes. Pure, no I/O.
 */

/** How much of one conversation decision detection reads: its latest messages, up to both limits */
export const DETECTION_READS = { messages: 400, chars: 120_000 }

export type DecisionKind = 'decision' | 'proposal' | 'suggestion'
export type AuthorityStatus = 'authorized' | 'unauthorized' | 'unclear' | 'unchecked'
export type EvidenceRole = 'suggested' | 'proposed' | 'agreed' | 'decided' | 'context'

export const KIND_LABEL: Record<DecisionKind, string> = { decision: 'Decision', proposal: 'Proposal', suggestion: 'Suggestion' }
export const KIND_HINT: Record<DecisionKind, string> = {
  decision: 'Settled, and applies going forward',
  proposal: 'Put forward for a trial, one place or one team, or waiting on sign-off',
  suggestion: 'An idea nobody has acted on yet',
}
export const ROLE_LABEL: Record<EvidenceRole, string> = { suggested: 'Suggested', proposed: 'Proposed', agreed: 'Agreed', decided: 'Decided', context: 'Context' }
/** The messages a decision rests on, the one that decided it always among them */
export const citedMessageIds = (d: { evidenceMessageIds: string[]; decidedMessageId: string | null }) =>
  [...new Set([...d.evidenceMessageIds, ...(d.decidedMessageId ? [d.decidedMessageId] : [])])]
/** The messages a change drafted from the decision rests on: all of them when its analysis didn't say */
export function changeSources(d: { evidenceMessageIds: string[]; decidedMessageId: string | null; impact: DecisionImpact | null }, sectionId: string | null) {
  const named = d.impact?.sections.find((s) => s.sectionId === sectionId)?.messageIds
  return named?.length ? named : citedMessageIds(d)
}
/** Those of the conversation's messages, in the order they were said */
export function sourceMessages<M extends { id: string }>(d: { evidenceMessageIds: string[]; decidedMessageId: string | null }, messages: M[]) {
  const cited = new Set(citedMessageIds(d))
  return messages.filter((m) => cited.has(m.id))
}

/** One SOP section a decision changes, as found by impact analysis */
export interface ImpactSection {
  sectionId: string
  documentId: string
  documentNumber: string
  documentTitle: string
  number: string
  heading: string
  /** Why the section is affected */
  reason: string
  /** What has to change in it */
  change: string
  confidence: number
  /** The messages the change rests on; an analysis from before these were kept names none */
  messageIds: string[]
}

export interface DecisionImpact {
  analyzedAt: string
  sections: ImpactSection[]
  /** Anything to check that the sections searched didn't cover */
  note: string
  /** How many sections were read to find these */
  searched: number
}

const ImpactSectionSchema = z.object({
  sectionId: z.string(), documentId: z.string(), documentNumber: z.string(), documentTitle: z.string(),
  number: z.string(), heading: z.string(), reason: z.string(), change: z.string(), confidence: z.number(),
  messageIds: z.array(z.string()).default([]),
})
const ImpactSchema = z.object({ analyzedAt: z.string(), sections: z.array(ImpactSectionSchema), note: z.string().default(''), searched: z.number().default(0) })

/** The stored impact analysis, or null when there is none (or it can't be read) */
export function impactFrom(stored: unknown): DecisionImpact | null {
  const parsed = ImpactSchema.safeParse(stored)
  return parsed.success ? parsed.data : null
}

/** Statuses in which a decision hasn't been acted on yet */
export const OPEN_DECISION_STATUSES = ['detected', 'matched'] as const

/**
 * A decision someone has to confirm before Sopee treats it as made: the person who made it wasn't
 * allowed to, or Sopee couldn't tell who they were.
 */
export function needsConfirmation(d: { kind: DecisionKind; authority: AuthorityStatus; confirmedAt: string | null; status: string }): boolean {
  return d.kind === 'decision' && !d.confirmedAt && (d.authority === 'unauthorized' || d.authority === 'unclear')
    && (OPEN_DECISION_STATUSES as readonly string[]).includes(d.status)
}

/**
 * Whether SOP changes can be drafted from it: a decision that nobody has to confirm (allowed, or
 * from before authority was checked) or that has been confirmed. Proposals and suggestions can't.
 */
export function readyToDraft(d: { kind: DecisionKind; authority: AuthorityStatus; confirmedAt: string | null }): boolean {
  return d.kind === 'decision' && (!!d.confirmedAt || (d.authority !== 'unauthorized' && d.authority !== 'unclear'))
}

/**
 * Why a decision waits for someone to confirm it, in one sentence: the rules say the person who made
 * it isn't allowed to, or Sopee couldn't match them to a member, so it has nothing to check.
 */
export function heldBecause(authority: AuthorityStatus): string {
  return authority === 'unclear'
    ? 'Sopee couldn’t tell who made it, so it can’t check their authority.'
    : 'The person who made it isn’t allowed to.'
}

/** Why changes can't be drafted from it yet, for refusing the request; null when they can */
export function notReadyReason(d: { ref: string; kind: DecisionKind; authority: AuthorityStatus; confirmedAt: string | null }): string | null {
  if (readyToDraft(d)) return null
  if (d.kind !== 'decision') return `${d.ref} is a ${d.kind}, not a decision yet. Nothing changes until someone decides it.`
  return `${d.ref} needs confirming first. ${heldBecause(d.authority)}`
}
