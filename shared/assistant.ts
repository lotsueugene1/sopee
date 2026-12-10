import type { ChangeType } from './workflow'

/*
 * The assistant's wire format between /api/assistant/chat and the page. The server streams one
 * JSON event per line; the page keeps the conversation (the model's own message list) and sends it
 * back with each new question.
 */

/** A change the assistant drafted. Nothing exists until the person confirms it on the page, which
 * sends it through POST /api/revisions like any other proposal (same checks, routing and audit). */
export interface AssistantProposal {
  /** The tool call that drafted it */
  id: string
  sectionId: string
  documentId: string
  documentNumber: string
  documentTitle: string
  /** "§3.2 Refunds" */
  section: string
  title: string
  rationale: string
  before: string
  after: string
  changeType: ChangeType
  effectiveOn: string | null
  decisionId: string | null
  decisionRef: string | null
  /** Who would approve it under the approval rules in force now */
  route: { rule: string; stages: { label: string; mode: 'all' | 'any'; names: string[]; note?: string }[] }
  /** Change requests already open on this section */
  openOnSection: string[]
}

/** A sentence the answer quotes, from a search result */
export interface AssistantCitation {
  /** App path of the section: /library/<id>#s-<number> */
  source: string
  /** "OPS-014 Customer Support SOP — §3.2 Refunds" */
  title: string
  /** The exact text cited */
  text: string
}

export type AssistantEvent =
  /** A new paragraph of the answer begins (citations attach to the paragraph they follow) */
  | { t: 'block' }
  | { t: 'text'; d: string }
  | { t: 'cite'; c: AssistantCitation }
  /** A tool started: `label` says what it is doing, in words */
  | { t: 'tool'; id: string; name: string; label: string }
  | { t: 'tool_done'; id: string; ok: boolean; note?: string }
  | { t: 'proposal'; proposal: AssistantProposal }
  /** The step finished: `messages` are the model messages to append to the conversation (on a new
   * question, starting with the question itself). stop "continue": the turn isn't over, call again
   * with { continue: true } */
  | { t: 'done'; messages: unknown[]; stop: string | null }
  /** The step failed; `messages` holds what completed before it, question included (append them too) */
  | { t: 'error'; message: string; messages: unknown[] }

/** Something the person attached to a question (with @ or "Ask about this" on its page) */
export interface AssistantContextItem {
  kind: 'document' | 'decision' | 'change_request'
  /** Database id (documents) */
  id: string
  /** OPS-014, DEC-1021, REV-4288 */
  ref: string
  label: string
}

/** What the page sends: the conversation so far and the new question. */
export interface AssistantRequest {
  orgId: string
  history: unknown[]
  message: string
  /** What happened in the app since the last answer (proposals confirmed or discarded) */
  notes?: string[]
  /** Items the question is about */
  context?: AssistantContextItem[]
  /** Carry on with the same turn (the last step ended with stop "continue") */
  continue?: boolean
}

/** POST /api/assistant/suggest: after an answer, what to ask next (and a title for a new conversation) */
export interface AssistantSuggestions { title?: string; followUps: string[] }

/** How the question's attachments read to the model: what each is and which lookup reads it */
export function contextText(items: AssistantContextItem[]): string {
  const line = (i: AssistantContextItem) =>
    i.kind === 'document' ? `document ${i.ref} “${i.label}” (read it with get_sop, document "${i.id}")`
      : i.kind === 'decision' ? `decision ${i.ref} “${i.label}” (read it with get_decision)`
        : `change request ${i.ref} “${i.label}” (read it with get_change_request)`
  return `[The person attached ${items.length === 1 ? 'this' : 'these'} to the question: ${items.map(line).join('; ')}. When they say “this” or “it”, they mean ${items.length === 1 ? 'it' : 'these'}.]`
}

export const ASSISTANT_LIMITS = {
  message: 8_000,
  /** Items attached to one question */
  context: 8,
  /** The conversation the page sends back, as JSON */
  historyBytes: 1_500_000,
} as const
