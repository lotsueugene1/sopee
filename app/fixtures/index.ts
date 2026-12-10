import type { AuditEvent, Conversation, Decision, Person, Revision, SopDocument } from '#shared/types/sopee'

/** The demo seed's starting SOPs: the fields it writes (control fields come from the database) */
type FixtureDocument = Pick<SopDocument, 'id' | 'title' | 'owner' | 'platform' | 'version' | 'updatedAt' | 'pendingRevisions' | 'tags' | 'sections'> & { docType?: SopDocument['docType'] }
type FixtureRevision = Omit<Revision, 'kind'>

/*
 * Demo data. Pages read it through useSopee(), never directly, so swapping
 * these for Data API queries changes one file.
 */

export type Fixtures = ReturnType<typeof createFixtures>

const cache = new Map<number, Fixtures>()

/**
 * Demo data relative to `now`. Callers pass a 10-minute anchor that the server computes once
 * per request and hydrates (see useSopee), so the server render and the client agree.
 */
export function fixturesAt(now: number): Fixtures {
  let fx = cache.get(now)
  if (!fx) {
    fx = createFixtures(now)
    cache.set(now, fx)
    if (cache.size > 4) cache.delete(cache.keys().next().value!)
  }
  return fx
}

function createFixtures(now: number) {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
  /** The given month and day nearest to now (last, this or next year) as YYYY-MM-DD: "effective December 1" said this week */
  const nearestDay = (month: number, day: number) => {
    const year = new Date(now).getUTCFullYear()
    return [year - 1, year, year + 1]
      .map((y) => Date.UTC(y, month - 1, day))
      .sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]!
  }
  const nearestDayIso = (month: number, day: number) => new Date(nearestDay(month, day)).toISOString().slice(0, 10)

  const p = (id: string, name: string, role: string): Person => ({
    id,
    name,
    role,
    initials: name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase(),
  })

  const people = {
    sarah: p('u_sarah', 'Sarah Kim', 'Support Lead'),
    michael: p('u_michael', 'Michael Osei', 'Fulfillment Manager'),
    linda: p('u_linda', 'Linda Park', 'Operations Manager'),
    james: p('u_james', 'James Chen', 'Head of Operations'),
    priya: p('u_priya', 'Priya Nair', 'Finance Controller'),
    daniel: p('u_daniel', 'Daniel Reyes', 'Legal Counsel'),
    aisha: p('u_aisha', 'Aisha Bello', 'People Ops'),
    tom: p('u_tom', 'Tom Alvarez', 'SRE Lead'),
  } satisfies Record<string, Person>

  const currentUser = p('u_me', 'Eugene Lotsu', 'Documentation Owner')

  const org = { name: 'VECINTI', workspace: 'Documentation' }

  const conversations: Conversation[] = [
    {
      id: 'c_refund',
      source: 'slack',
      channel: '#operations',
      occurredAt: ago(130),
      messages: [
        { id: 'm1', author: people.sarah, at: ago(130), text: "We've been having issues with customers requesting refunds after 30 days. I think we should reduce the refund window to 14 days." },
        { id: 'm2', author: people.michael, at: ago(123), text: "Agreed. Let's make that effective starting December 1." },
      ],
    },
    {
      id: 'c_expense',
      source: 'slack',
      channel: '#finance',
      occurredAt: ago(300),
      messages: [
        { id: 'm3', author: people.priya, at: ago(300), text: 'Manager approval for every expense over $500 is creating a two-week backlog. Proposal: raise the threshold to $1,000.' },
        { id: 'm4', author: people.james, at: ago(292), text: 'Approved. Anything over $1,000 still needs a director, and keep receipts mandatory for everything.' },
      ],
    },
    {
      id: 'c_oncall',
      source: 'meeting',
      channel: 'Weekly incident review',
      occurredAt: ago(1440),
      messages: [
        { id: 'm5', author: people.tom, at: ago(1440), text: 'Sev-1 pages sat unacknowledged for 14 minutes twice this month. Fifteen minutes before escalation is too long.' },
        { id: 'm6', author: people.james, at: ago(1437), text: 'Agreed, escalate to the secondary after 5 minutes for Sev-1, keep 15 for Sev-2.' },
        { id: 'm7', author: people.tom, at: ago(1436), text: "I'll make sure the runbook says that." },
      ],
    },
    {
      id: 'c_onboarding',
      source: 'teams',
      channel: 'People Ops',
      occurredAt: ago(2900),
      messages: [
        { id: 'm8', author: people.aisha, at: ago(2900), text: "New hires keep starting without a laptop. Can IT ship equipment five business days before start instead of on day one?" },
        { id: 'm9', author: people.linda, at: ago(2880), text: 'Yes. Five business days, tracked number sent to the hire and their manager.' },
      ],
    },
    {
      id: 'c_vendor',
      source: 'slack',
      channel: '#security',
      occurredAt: ago(4300),
      messages: [
        { id: 'm10', author: people.daniel, at: ago(4300), text: 'For vendors that process customer PII, annual review is not enough under the new DPA. Moving those to every six months.' },
        { id: 'm11', author: people.tom, at: ago(4280), text: '+1. Other vendors stay annual.' },
      ],
    },
    {
      id: 'c_shipping',
      source: 'slack',
      channel: '#fulfillment',
      occurredAt: ago(6100),
      messages: [
        { id: 'm12', author: people.michael, at: ago(6100), text: 'Warehouse can now process same-day orders placed until 3pm, up from 2pm.' },
        { id: 'm13', author: people.linda, at: ago(6090), text: 'Great, update the cutoff in the shipping SOP and on the site.' },
      ],
    },
  ]

  const section = (documentId: string, ordinal: number, number: string, heading: string, body: string) => ({
    id: `${documentId}_s${ordinal}`,
    documentId,
    ordinal,
    number,
    heading,
    body,
  })

  const documents: FixtureDocument[] = [
    {
      id: 'd_refund',
      title: 'Customer Refund Policy',
      owner: people.linda,
      platform: 'google_docs',
      version: 7,
      updatedAt: ago(60 * 24 * 21),
      pendingRevisions: 1,
      tags: ['Support', 'Finance'],
      sections: [
        section('d_refund', 0, '3.1', 'Scope', 'This policy applies to all purchases made through vecinti.com and VECINTI retail stores.\n\nWholesale orders are governed by individual contracts.'),
        section('d_refund', 1, '3.2', 'Refund eligibility', 'Customers are eligible for a refund under the conditions outlined in this policy.\n\nCustomers may request a refund within 30 days.\n\nRefunds are issued to the original method of payment.'),
        section('d_refund', 2, '3.3', 'Exceptions', 'Gift cards, final sale items and personalised products are not refundable.\n\nDefective items are covered by the warranty policy instead.'),
        section('d_refund', 3, '3.4', 'Processing', 'Support agents approve refunds up to $250. Larger refunds require a team lead.\n\nRefunds are processed within 5 business days of approval.'),
      ],
    },
    {
      id: 'd_expense',
      title: 'Expense Reimbursement',
      owner: people.priya,
      platform: 'notion',
      version: 9,
      updatedAt: ago(60 * 24 * 40),
      pendingRevisions: 1,
      tags: ['Finance'],
      sections: [
        section('d_expense', 0, '2.1', 'Eligible expenses', 'Travel, meals with clients, and equipment approved in advance are eligible.'),
        section('d_expense', 1, '2.2', 'Approval thresholds', 'Expenses under $500 are approved automatically.\n\nExpenses of $500 or more require manager approval before reimbursement.\n\nReceipts are required for all expenses.'),
        section('d_expense', 2, '2.3', 'Submission', 'Submit expenses within 30 days through the finance portal.'),
      ],
    },
    {
      id: 'd_incident',
      title: 'Incident Response Runbook',
      owner: people.tom,
      platform: 'confluence',
      version: 4,
      updatedAt: ago(60 * 24 * 9),
      pendingRevisions: 1,
      tags: ['Engineering', 'Security'],
      sections: [
        section('d_incident', 0, '1', 'Severity levels', 'Sev-1: customer-facing outage. Sev-2: degraded service. Sev-3: internal impact only.'),
        section('d_incident', 1, '2', 'Escalation', 'The primary on-call engineer must acknowledge a page.\n\nIf a page is not acknowledged within 15 minutes, it escalates to the secondary on-call.\n\nThe incident commander is assigned for every Sev-1.'),
        section('d_incident', 2, '3', 'Communication', 'Post updates in #incidents every 30 minutes until resolved.'),
      ],
    },
    {
      id: 'd_onboarding',
      title: 'Employee Onboarding',
      owner: people.aisha,
      platform: 'sopee',
      version: 12,
      updatedAt: ago(60 * 24 * 3),
      pendingRevisions: 1,
      tags: ['People', 'IT'],
      sections: [
        section('d_onboarding', 0, '1', 'Before day one', 'The hiring manager sends the welcome email.\n\nIT prepares accounts and ships equipment on the start date.'),
        section('d_onboarding', 1, '2', 'First week', 'The new hire completes security training and meets their onboarding buddy.'),
      ],
    },
    {
      id: 'd_vendor',
      title: 'Vendor Security Review',
      owner: people.daniel,
      platform: 'confluence',
      version: 3,
      // In force for 15 months: its owner confirmed it 13 months ago, so its yearly review is overdue
      updatedAt: ago(60 * 24 * 456),
      pendingRevisions: 1,
      tags: ['Legal', 'Security'],
      sections: [
        section('d_vendor', 0, '1', 'Review cadence', 'All vendors with access to company systems are reviewed annually.'),
        section('d_vendor', 1, '2', 'Review contents', 'Each review covers the SOC 2 report, data processing terms and breach history.'),
      ],
    },
    {
      id: 'd_shipping',
      title: 'Shipping & Fulfillment',
      owner: people.michael,
      platform: 'google_docs',
      version: 6,
      // Unchanged for 345 days, so its yearly review falls due in about three weeks
      updatedAt: ago(60 * 24 * 345),
      pendingRevisions: 1,
      tags: ['Operations'],
      sections: [
        section('d_shipping', 0, '4.1', 'Same-day shipping', 'Orders placed before 2pm local warehouse time ship the same day.\n\nOrders after the cutoff ship the next business day.'),
      ],
    },
    {
      id: 'd_remote',
      title: 'Remote Work Policy',
      owner: people.aisha,
      platform: 'notion',
      version: 5,
      updatedAt: ago(60 * 24 * 120),
      pendingRevisions: 0,
      tags: ['People'],
      sections: [section('d_remote', 0, '1', 'Eligibility', 'All full-time employees may work remotely up to three days a week.')],
    },
  ]

  // Fields detection added later: these were settled decisions, checked before authority rules existed
  const detected = (d: Omit<Decision, 'kind' | 'changeType' | 'effectiveOn' | 'scopeNote' | 'decidedBy' | 'decidedMessageId' | 'authority' | 'authorityReason' | 'confirmedBy' | 'confirmedAt' | 'supersededBy' | 'detectedBy' | 'evidence' | 'impact'>): Decision => ({
    ...d, kind: 'decision', changeType: null, effectiveOn: null, scopeNote: '', decidedBy: null, decidedMessageId: null, authority: 'unchecked', authorityReason: '',
    confirmedBy: null, confirmedAt: null, supersededBy: null, detectedBy: 'sopee', evidence: d.evidenceMessageIds.map((messageId) => ({ messageId, role: 'context' as const })), impact: null,
  })
  const decisions: Decision[] = [
    detected({ id: 'dec_refund', ref: 'DEC-1042', summary: 'Reduce the refund window to 14 days, effective December 1', quote: 'Reduce the refund window to 14 days, effective December 1.', rationale: 'Late refund requests after 30 days are a recurring support problem.', confidence: 0.91, status: 'pending', source: 'slack', channel: '#operations', conversationId: 'c_refund', evidenceMessageIds: ['m1', 'm2'], impactedTeams: ['Support', 'Finance', 'Legal'], detectedAt: ago(120) }),
    detected({ id: 'dec_expense', ref: 'DEC-1041', summary: 'Raise automatic expense approval threshold to $1,000', quote: 'Anything over $1,000 still needs a director, and keep receipts mandatory.', rationale: 'The $500 threshold creates a two-week approval backlog.', confidence: 0.88, status: 'pending', source: 'slack', channel: '#finance', conversationId: 'c_expense', evidenceMessageIds: ['m3', 'm4'], impactedTeams: ['Finance'], detectedAt: ago(290) }),
    detected({ id: 'dec_oncall', ref: 'DEC-1039', summary: 'Escalate unacknowledged Sev-1 pages after 5 minutes', quote: 'Escalate to the secondary after 5 minutes for Sev-1, keep 15 for Sev-2.', rationale: 'Sev-1 pages went unacknowledged for 14 minutes twice this month.', confidence: 0.94, status: 'pending', source: 'meeting', channel: 'Weekly incident review', conversationId: 'c_oncall', evidenceMessageIds: ['m5', 'm6', 'm7'], impactedTeams: ['Engineering'], detectedAt: ago(1430) }),
    detected({ id: 'dec_onboarding', ref: 'DEC-1036', summary: 'Ship new-hire equipment five business days before start', quote: 'Five business days, tracked number sent to the hire and their manager.', rationale: 'New hires are starting without a laptop.', confidence: 0.86, status: 'pending', source: 'teams', channel: 'People Ops', conversationId: 'c_onboarding', evidenceMessageIds: ['m8', 'm9'], impactedTeams: ['People', 'IT'], detectedAt: ago(2870) }),
    detected({ id: 'dec_vendor', ref: 'DEC-1033', summary: 'Review PII-processing vendors every six months', quote: 'For vendors that process customer PII, moving those to every six months.', rationale: 'The new DPA requires more frequent review.', confidence: 0.9, status: 'pending', source: 'slack', channel: '#security', conversationId: 'c_vendor', evidenceMessageIds: ['m10', 'm11'], impactedTeams: ['Legal', 'Security'], detectedAt: ago(4270) }),
    detected({ id: 'dec_shipping', ref: 'DEC-1030', summary: 'Move same-day shipping cutoff from 2pm to 3pm', quote: 'Same-day orders placed until 3pm, up from 2pm.', rationale: 'Warehouse capacity increased.', confidence: 0.83, status: 'pending', source: 'slack', channel: '#fulfillment', conversationId: 'c_shipping', evidenceMessageIds: ['m12', 'm13'], impactedTeams: ['Operations'], detectedAt: ago(6080) }),
    detected({ id: 'dec_parking', ref: 'DEC-1028', summary: 'Office parking moves to first-come, first-served', quote: 'Starting January, no more assigned spots.', rationale: 'Assigned spots sit empty on remote days.', confidence: 0.62, status: 'detected', source: 'slack', channel: '#general', conversationId: 'c_refund', evidenceMessageIds: [], impactedTeams: ['Facilities'], detectedAt: ago(7000) }),
    detected({ id: 'dec_retro', ref: 'DEC-1025', summary: 'Sprint retros move to every other Friday', quote: 'Retros biweekly from now on.', rationale: 'Weekly retros were repeating topics.', confidence: 0.71, status: 'matched', source: 'meeting', channel: 'Engineering sync', conversationId: 'c_oncall', evidenceMessageIds: [], impactedTeams: ['Engineering'], detectedAt: ago(8200) }),
    detected({ id: 'dec_sla', ref: 'DEC-1021', summary: 'First response SLA for enterprise tickets is 2 hours', quote: 'Enterprise gets a 2 hour first response.', rationale: 'Contract renewals now include an SLA.', confidence: 0.92, status: 'approved', source: 'slack', channel: '#support', conversationId: 'c_refund', evidenceMessageIds: [], impactedTeams: ['Support'], detectedAt: ago(11000) }),
    detected({ id: 'dec_mfa', ref: 'DEC-1018', summary: 'Hardware security keys required for production access', quote: 'YubiKeys for anyone with prod access by end of quarter.', rationale: 'Phishing attempt targeted an engineer.', confidence: 0.95, status: 'approved', source: 'teams', channel: 'Security council', conversationId: 'c_vendor', evidenceMessageIds: [], impactedTeams: ['Security', 'Engineering'], detectedAt: ago(15000) }),
    detected({ id: 'dec_travel', ref: 'DEC-1014', summary: 'Economy class for flights under 6 hours', quote: 'Under six hours, economy.', rationale: 'Travel budget review.', confidence: 0.89, status: 'rejected', source: 'slack', channel: '#finance', conversationId: 'c_expense', evidenceMessageIds: [], impactedTeams: ['Finance'], detectedAt: ago(19000) }),
    detected({ id: 'dec_holiday', ref: 'DEC-1011', summary: 'Company holiday added on December 31', quote: 'We are closing on the 31st this year.', rationale: 'Leadership decision at all-hands.', confidence: 0.97, status: 'approved', source: 'meeting', channel: 'All-hands', conversationId: 'c_onboarding', evidenceMessageIds: [], impactedTeams: ['People'], detectedAt: ago(24000) }),
  ]

  const pending = (person: Person) => ({ person, action: 'pending' as const })

  const revisions: FixtureRevision[] = [
    {
      id: 'rev_refund', ref: 'REV-4287', title: 'Update refund window to 14 days', decisionId: 'dec_refund', documentId: 'd_refund', sectionId: 'd_refund_s1', baseVersion: 7, changeType: 'policy', effectiveOn: nearestDayIso(12, 1),
      before: documents[0]!.sections[1]!.body,
      after: 'Customers are eligible for a refund under the conditions outlined in this policy.\n\nCustomers may request a refund within 14 days, effective December 1.\n\nRefunds are issued to the original method of payment.',
      summary: 'Update the refund policy to reduce the refund window from 30 days to 14 days, effective December 1, based on a decision made in #operations.',
      status: 'pending', approvers: [pending(people.linda), pending(people.james)], createdAt: ago(120),
    },
    {
      id: 'rev_expense', ref: 'REV-4286', title: 'Raise expense approval threshold to $1,000', decisionId: 'dec_expense', documentId: 'd_expense', sectionId: 'd_expense_s1', baseVersion: 9, changeType: 'policy',
      before: documents[1]!.sections[1]!.body,
      after: 'Expenses under $1,000 are approved automatically.\n\nExpenses of $1,000 or more require director approval before reimbursement.\n\nReceipts are required for all expenses.',
      summary: 'Raise the automatic approval threshold from $500 to $1,000 and route larger expenses to a director, per #finance.',
      status: 'pending', approvers: [pending(people.priya)], createdAt: ago(288),
    },
    {
      id: 'rev_oncall', ref: 'REV-4283', title: 'Escalate Sev-1 pages after 5 minutes', decisionId: 'dec_oncall', documentId: 'd_incident', sectionId: 'd_incident_s1', baseVersion: 4, changeType: 'procedure',
      before: documents[2]!.sections[1]!.body,
      after: 'The primary on-call engineer must acknowledge a page.\n\nIf a Sev-1 page is not acknowledged within 5 minutes, it escalates to the secondary on-call. Sev-2 pages escalate after 15 minutes.\n\nThe incident commander is assigned for every Sev-1.',
      summary: 'Shorten the Sev-1 escalation window to 5 minutes while keeping 15 minutes for Sev-2, from the weekly incident review.',
      status: 'pending', approvers: [{ person: people.tom, action: 'approved', actedAt: ago(600) }, pending(people.james)], createdAt: ago(1428),
    },
    {
      id: 'rev_onboarding', ref: 'REV-4279', title: 'Ship equipment five business days early', decisionId: 'dec_onboarding', documentId: 'd_onboarding', sectionId: 'd_onboarding_s0', baseVersion: 12, changeType: 'procedure',
      before: documents[3]!.sections[0]!.body,
      after: 'The hiring manager sends the welcome email.\n\nIT prepares accounts and ships equipment five business days before the start date, and sends the tracking number to the new hire and their manager.',
      summary: 'Ship equipment five business days before start and share tracking, from the People Ops channel in Teams.',
      status: 'pending', approvers: [pending(people.aisha)], createdAt: ago(2860),
    },
    {
      id: 'rev_vendor', ref: 'REV-4275', title: 'Six-month review for PII vendors', decisionId: 'dec_vendor', documentId: 'd_vendor', sectionId: 'd_vendor_s0', baseVersion: 3, changeType: 'procedure',
      before: documents[4]!.sections[0]!.body,
      after: 'Vendors that process customer personal data are reviewed every six months.\n\nAll other vendors with access to company systems are reviewed annually.',
      summary: 'Split the review cadence: six months for vendors processing customer PII, annual for the rest, per #security.',
      status: 'changes_requested', approvers: [{ person: people.daniel, action: 'changes_requested', actedAt: ago(3000), note: 'Say "personal data" to match the DPA wording.' }], createdAt: ago(4260),
    },
    {
      id: 'rev_shipping', ref: 'REV-4271', title: 'Same-day cutoff moves to 3pm', decisionId: 'dec_shipping', documentId: 'd_shipping', sectionId: 'd_shipping_s0', baseVersion: 6, changeType: 'procedure',
      before: documents[5]!.sections[0]!.body,
      after: 'Orders placed before 3pm local warehouse time ship the same day.\n\nOrders after the cutoff ship the next business day.',
      summary: 'Move the same-day shipping cutoff from 2pm to 3pm, per #fulfillment.',
      status: 'pending', approvers: [pending(people.michael)], createdAt: ago(6070),
    },
    {
      id: 'rev_sla', ref: 'REV-4266', title: '2-hour first response for enterprise', decisionId: 'dec_sla', documentId: 'd_refund', sectionId: 'd_refund_s3', baseVersion: 6, changeType: 'policy',
      before: 'Support agents approve refunds up to $250.', after: 'Support agents approve refunds up to $250. Enterprise tickets receive a first response within 2 hours.',
      summary: 'Add the enterprise first-response SLA.', status: 'pending', approvers: [pending(people.sarah)], createdAt: ago(10900),
    },
  ]

  const auditEvents: AuditEvent[] = [
    { id: 'a1', at: ago(118), actor: 'sopee', action: 'drafted revision', subject: 'REV-4287', detail: 'Customer Refund Policy §3.2' },
    { id: 'a2', at: ago(120), actor: 'sopee', action: 'detected decision', subject: 'DEC-1042', detail: '#operations, confidence 91%' },
    { id: 'a3', at: ago(600), actor: people.tom, action: 'approved', subject: 'REV-4283', detail: 'Incident Response Runbook §2' },
    { id: 'a4', at: ago(1428), actor: 'sopee', action: 'drafted revision', subject: 'REV-4283' },
    { id: 'a5', at: ago(3000), actor: people.daniel, action: 'requested changes', subject: 'REV-4275', detail: 'Say "personal data" to match the DPA wording.' },
    { id: 'a6', at: ago(9800), actor: people.sarah, action: 'published', subject: 'Support Handbook v14', detail: 'Enterprise SLA section' },
    { id: 'a7', at: ago(10200), actor: currentUser, action: 'connected integration', subject: 'Slack', detail: '4 channels monitored' },
    { id: 'a8', at: ago(14000), actor: people.james, action: 'approved', subject: 'REV-4251', detail: 'Security Policy §4' },
    { id: 'a9', at: ago(18900), actor: people.priya, action: 'rejected', subject: 'REV-4244', detail: 'Travel policy change not ratified' },
    { id: 'a10', at: ago(20000), actor: currentUser, action: 'uploaded document', subject: 'Remote Work Policy', detail: 'Imported from Notion' },
  ]

  /** Decisions detected per week, last 8 weeks, by source */
  const weeklyDecisions = {
    weeks: ['Oct 13', 'Oct 20', 'Oct 27', 'Nov 3', 'Nov 10', 'Nov 17', 'Nov 24', 'Dec 1'],
    slack: [4, 6, 5, 8, 7, 9, 11, 12],
    meeting: [1, 2, 2, 3, 2, 4, 3, 5],
    teams: [0, 1, 1, 2, 2, 2, 3, 3],
  }

  /** Median hours from detection to approval, last 8 weeks */
  const timeToApproval = [52, 47, 41, 38, 30, 26, 21, 18]

  return { people, currentUser, org, conversations, documents, decisions, revisions, auditEvents, weeklyDecisions, timeToApproval }
}
