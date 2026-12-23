// Demo trainings for the demo workspace: one everyone takes, one per team, one optional, with reads
// spread over the last days so every status shows, quizzes on two of their documents with attempts, and
// certificates on two trainings for those who finished.
// The workspace owner's own reads, attempts and certificates are never made up. seed-demo.ts calls seedTrainings(),
// seedQuizzes() and seedCertificates() for a fresh workspace; run this file on its own to add what an existing one lacks:
//
//   node scripts/seed-demo-trainings.ts          "VECINTI" (or SEED_ORG_NAME), local stack
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { randomInt } from 'node:crypto'
import { readFileSync } from 'node:fs'

type Db = ReturnType<typeof createClient>

function must<T>(res: { data: T | null; error: unknown }, what: string): T {
  if (res.error) throw new Error(`${what}: ${JSON.stringify(res.error)}`)
  return res.data as T
}
const iso = (t: number) => new Date(t).toISOString()
const HOUR = 3_600_000
const DAY = 24 * HOUR

type Demo = {
  title: string
  description: string
  owner: string
  steps: string[]
  audience: { kind: 'everyone' } | { kind: 'team'; team: string }
  required: boolean
  inOrder: boolean
  dueDays: number | null
  assignedDaysAgo: number
  // first name → how many of its documents they have read, in order
  reads: Record<string, number>
}

export const DEMO_TRAININGS: Demo[] = [
  {
    title: 'New hire essentials',
    description: 'What everyone reads in their first two weeks: how onboarding works, working remotely, and claiming expenses.',
    owner: 'me', steps: ['PPL-001', 'PPL-002', 'FIN-001'], audience: { kind: 'everyone' }, required: true, inOrder: true, dueDays: 14, assignedDaysAgo: 10,
    reads: { Linda: 3, James: 3, Sarah: 3, Aisha: 3, Michael: 2, Priya: 1 },
  },
  {
    title: 'Operations: shipping and refunds',
    description: 'How orders ship and when customers get their money back, for everyone in Operations.',
    owner: 'Linda', steps: ['OPS-001', 'SUP-001'], audience: { kind: 'team', team: 'Operations' }, required: true, inOrder: false, dueDays: 7, assignedDaysAgo: 12,
    reads: { Michael: 1, James: 1 },
  },
  {
    title: 'Incident response for engineers',
    description: 'The runbook for outages, and how vendors are checked before they get access.',
    owner: 'Tom', steps: ['ENG-001', 'LEG-001'], audience: { kind: 'team', team: 'Engineering' }, required: true, inOrder: true, dueDays: null, assignedDaysAgo: 8,
    reads: { Tom: 2, Daniel: 1 },
  },
  {
    title: 'Remote work refresher',
    description: 'The remote work policy as it stands now, for anyone who wants a reminder.',
    owner: 'me', steps: ['PPL-002'], audience: { kind: 'everyone' }, required: false, inOrder: false, dueDays: 30, assignedDaysAgo: 5,
    reads: {},
  },
]

export async function seedTrainings(db: Db, orgId: string) {
  const members = must(await db.from('org_member').select('user_id, display_name, role').eq('org_id', orgId), 'members') as { user_id: string; display_name: string; role: string }[]
  const owner = members.find((m) => m.role === 'owner') ?? members[0]!
  const person = (key: string) => (key === 'me' ? owner : members.find((m) => m.display_name.split(' ')[0] === key))
  const docs = must(await db.from('document').select('id, number, title, current_version, status').eq('org_id', orgId), 'documents') as { id: string; number: string; title: string; current_version: number; status: string }[]
  const depts = must(await db.from('department').select('id, name').eq('org_id', orgId), 'departments') as { id: string; name: string }[]
  const now = Date.now()
  const audit: Record<string, unknown>[] = []
  const reads: Record<string, unknown>[] = []
  const readKeys = new Set<string>()
  const seeded: string[] = []
  let made = 0

  for (const t of DEMO_TRAININGS) {
    const steps = t.steps.map((n) => docs.find((d) => d.number === n && d.status === 'published')).filter((d) => !!d)
    const dept = t.audience.kind === 'team' ? depts.find((d) => d.name === (t.audience as { team: string }).team) : null
    if (!steps.length || (t.audience.kind === 'team' && !dept)) continue
    const by = person(t.owner) ?? owner
    const assigned = now - t.assignedDaysAgo * DAY
    const training = must(await db.from('training').insert({
      org_id: orgId, title: t.title, description: t.description, owner_user_id: by.user_id, status: 'published', in_order: t.inOrder, due_days: t.dueDays,
      published_at: iso(assigned), created_by: by.user_id, created_at: iso(assigned - 2 * HOUR), updated_at: iso(assigned),
    }).select('id').single(), `training ${t.title}`) as { id: string }
    seeded.push(training.id)
    must(await db.from('training_step').insert(steps.map((d, position) => ({ org_id: orgId, training_id: training.id, position, document_id: d.id }))).select('id'), `steps of ${t.title}`)
    must(await db.from('training_audience').insert({
      org_id: orgId, training_id: training.id, kind: t.audience.kind, department_id: dept?.id ?? null, required: t.required, created_by: by.user_id, created_at: iso(assigned),
    }).select('id'), `audience of ${t.title}`)
    const enrolled = must(await db.from('training_enrollment').update({ assigned_at: iso(assigned) }).eq('training_id', training.id).select('user_id'), `enrollments of ${t.title}`) as { user_id: string }[]

    const target = { target_type: 'training', target_id: training.id, target_label: t.title }
    const actor = { actor_user_id: by.user_id, actor_label: by.display_name }
    audit.push(
      { org_id: orgId, ...actor, action: 'training.created', ...target, detail: {}, at: iso(assigned - 2 * HOUR) },
      { org_id: orgId, ...actor, action: 'training.assigned', ...target, detail: { to: [t.audience.kind === 'everyone' ? 'Everyone' : `${dept!.name} team`], required: t.required }, at: iso(assigned - HOUR) },
      { org_id: orgId, ...actor, action: 'training.published', ...target, detail: {}, at: iso(assigned) },
    )

    Object.entries(t.reads).forEach(([name, count], i) => {
      const who = person(name)
      if (!who || who.user_id === owner.user_id || !enrolled.some((e) => e.user_id === who.user_id)) return
      steps.slice(0, count).forEach((d, s) => {
        const key = `${d.id}:${d.current_version}:${who.user_id}`
        if (readKeys.has(key)) return
        readKeys.add(key)
        const at = iso(Math.min(now - HOUR, assigned + (6 + i * 26 + s * 3) * HOUR))
        reads.push({ org_id: orgId, document_id: d.id, version: d.current_version, user_id: who.user_id, signed_name: who.display_name, acknowledged_at: at })
        audit.push({ org_id: orgId, actor_user_id: who.user_id, actor_label: who.display_name, action: 'document.acknowledged', target_type: 'document', target_id: d.id, target_label: `${d.number} ${d.title}`, detail: { version: d.current_version }, at })
      })
    })
    made++
  }

  if (reads.length) {
    const existing = must(await db.from('document_acknowledgment').select('document_id, version, user_id').eq('org_id', orgId), 'existing reads') as { document_id: string; version: number; user_id: string }[]
    const had = new Set(existing.map((a) => `${a.document_id}:${a.version}:${a.user_id}`))
    const fresh = reads.filter((r) => !had.has(`${r.document_id}:${r.version}:${r.user_id}`))
    if (fresh.length) must(await db.from('document_acknowledgment').insert(fresh).select('id'), 'reads')
  }
  if (audit.length) must(await db.from('audit_event').insert(audit).select('id'), 'training audit')
  // These were assigned in the demo's past: nobody is told of them now
  if (seeded.length) must(await db.from('notification').delete().eq('org_id', orgId).eq('kind', 'training').in('subject_id', seeded).select('id'), 'training notifications')
  return made
}

type DemoQuestion = { kind: 'single' | 'multiple' | 'true_false' | 'order'; prompt: string; answers: [string, boolean][]; explanation: string; section: string }
type DemoQuiz = { training: string; document: string; questions: DemoQuestion[]; attempts: Record<string, number[]>; maxAttempts?: number }

// Questions answered by the documents as the demo seeds them; attempts list each person's scores in order
export const DEMO_QUIZZES: DemoQuiz[] = [
  {
    training: 'New hire essentials', document: 'PPL-001',
    attempts: { Linda: [100], James: [100], Sarah: [100], Aisha: [100], Michael: [75, 100], Priya: [75] },
    questions: [
      { kind: 'single', section: '1', prompt: 'Who sends the welcome email before a new hire’s first day?', explanation: 'Before day one, the hiring manager sends the welcome email.', answers: [['The hiring manager', true], ['IT', false], ['The onboarding buddy', false], ['The new hire’s team', false]] },
      { kind: 'true_false', section: '1', prompt: 'IT ships the new hire’s equipment at the end of their first week.', explanation: 'IT prepares accounts and ships equipment on the start date.', answers: [['True', false], ['False', true]] },
      { kind: 'multiple', section: '2', prompt: 'What does the new hire do in their first week?', explanation: 'In the first week the new hire completes security training and meets their onboarding buddy.', answers: [['Completes security training', true], ['Meets their onboarding buddy', true], ['Sends the welcome email', false], ['Prepares their own accounts', false]] },
      { kind: 'order', section: '', prompt: 'Put these onboarding steps in order.', explanation: 'The welcome email comes before day one, IT is ready on the start date, and training and the buddy come in the first week.', answers: [['The hiring manager sends the welcome email', false], ['IT prepares accounts and ships equipment', false], ['The new hire completes security training', false]] },
    ],
  },
  {
    training: 'Operations: shipping and refunds', document: 'OPS-001', maxAttempts: 3,
    attempts: { Michael: [100], James: [33, 67, 67] },
    questions: [
      { kind: 'single', section: '4.1', prompt: 'An order is placed at 1:30pm local warehouse time. When does it ship?', explanation: 'Orders placed before 2pm local warehouse time ship the same day.', answers: [['The same day', true], ['The next business day', false], ['Within two business days', false]] },
      { kind: 'true_false', section: '4.1', prompt: 'An order placed at 3pm local warehouse time ships the same day.', explanation: 'Orders after the 2pm cutoff ship the next business day.', answers: [['True', false], ['False', true]] },
      { kind: 'single', section: '4.1', prompt: 'Whose clock sets the 2pm cutoff?', explanation: 'The cutoff is 2pm local warehouse time.', answers: [['The warehouse’s local time', true], ['The customer’s local time', false], ['Head office time', false]] },
    ],
  },
]

export async function seedQuizzes(db: Db, orgId: string) {
  const members = must(await db.from('org_member').select('user_id, display_name, role').eq('org_id', orgId), 'members') as { user_id: string; display_name: string; role: string }[]
  const owner = members.find((m) => m.role === 'owner') ?? members[0]!
  const person = (first: string) => members.find((m) => m.display_name.split(' ')[0] === first)
  const audit: Record<string, unknown>[] = []
  let made = 0
  for (const z of DEMO_QUIZZES) {
    const training = must(await db.from('training').select('id, title, owner_user_id, published_at').eq('org_id', orgId).eq('title', z.training).maybeSingle(), `training ${z.training}`) as { id: string; title: string; owner_user_id: string; published_at: string } | null
    const doc = must(await db.from('document').select('id, number, current_version').eq('org_id', orgId).eq('number', z.document).eq('status', 'published').maybeSingle(), `document ${z.document}`) as { id: string; number: string; current_version: number } | null
    if (!training || !doc) continue
    const sections = must(await db.from('document_section').select('id, number').eq('document_id', doc.id), 'sections') as { id: string; number: string }[]
    const by = members.find((m) => m.user_id === training.owner_user_id) ?? owner
    const publishedAt = new Date(new Date(training.published_at).getTime() - HOUR / 2).toISOString()
    const questions = z.questions.map((q) => ({
      id: crypto.randomUUID(), kind: q.kind, prompt: q.prompt, explanation: q.explanation, drafted: false,
      sectionId: sections.find((s) => s.number === q.section)?.id ?? null,
      options: q.kind === 'true_false' ? q.answers.map(([text, correct]) => ({ id: text.toLowerCase(), text, correct })) : q.answers.map(([text, correct]) => ({ id: crypto.randomUUID(), text, correct })),
    }))
    const quiz = must(await db.from('training_quiz').insert({
      org_id: orgId, training_id: training.id, document_id: doc.id, status: 'published', question_count: questions.length, ready_count: questions.length,
      published_at: publishedAt, created_by: by.user_id, created_at: publishedAt, updated_at: publishedAt, max_attempts: z.maxAttempts ?? null,
    }).select('id, pass_mark').single(), `quiz on ${z.document}`) as { id: string; pass_mark: number }
    must(await db.from('training_question').insert(questions.map((q, position) => ({
      id: q.id, org_id: orgId, quiz_id: quiz.id, position, kind: q.kind, prompt: q.prompt, options: q.options, explanation: q.explanation, section_id: q.sectionId, drafted: false,
    }))).select('id'), `questions on ${z.document}`)
    const target = { target_type: 'training', target_id: training.id, target_label: training.title }
    audit.push({ org_id: orgId, actor_user_id: by.user_id, actor_label: by.display_name, action: 'training.quiz_published', ...target, detail: { document: doc.number, questions: questions.length, passMark: quiz.pass_mark }, at: publishedAt })

    const reads = must(await db.from('document_acknowledgment').select('user_id, acknowledged_at').eq('document_id', doc.id), 'reads') as { user_id: string; acknowledged_at: string }[]
    for (const [first, scores] of Object.entries(z.attempts)) {
      const who = person(first)
      const read = who && who.user_id !== owner.user_id ? reads.find((r) => r.user_id === who.user_id) : undefined
      if (!who || !read) continue
      for (const [n, score] of scores.entries()) {
        const started = new Date(new Date(read.acknowledged_at).getTime() + (10 + n * 40) * 60_000)
        const submitted = new Date(started.getTime() + 4 * 60_000).toISOString()
        // A lower score gets the first questions wrong, as many as it leaves out
        const wrong = Math.round(questions.length * (1 - score / 100))
        const answers = Object.fromEntries(questions.map((q, i) => {
          const right = q.kind === 'order' ? q.options.map((o) => o.id) : q.kind === 'multiple' ? q.options.filter((o) => o.correct).map((o) => o.id) : q.options.find((o) => o.correct)!.id
          const miss = q.kind === 'order' ? [...q.options.map((o) => o.id)].reverse() : q.kind === 'multiple' ? [q.options.find((o) => o.correct)!.id] : q.options.find((o) => !o.correct)!.id
          return [q.id, i < wrong ? miss : right]
        }))
        const attempt = must(await db.from('training_quiz_attempt').insert({
          org_id: orgId, quiz_id: quiz.id, training_id: training.id, document_id: doc.id, user_id: who.user_id, document_version: doc.current_version,
          started_at: started.toISOString(), submitted_at: submitted, score, passed: score >= quiz.pass_mark,
        }).select('id').single(), `attempt by ${first}`) as { id: string }
        must(await db.from('training_quiz_sheet').insert({ attempt_id: attempt.id, org_id: orgId, questions: questions.map((q) => ({ question: q, shown: q.kind === 'order' ? [...q.options.map((o) => o.id)].reverse() : q.options.map((o) => o.id) })), answers }).select('attempt_id'), `answers of ${first}`)
        audit.push({ org_id: orgId, actor_user_id: who.user_id, actor_label: who.display_name, action: 'training.quiz_attempted', ...target, detail: { document: doc.number, score, passed: score >= quiz.pass_mark, passMark: quiz.pass_mark }, at: submitted })
      }
    }
    made++
  }
  if (audit.length) must(await db.from('audit_event').insert(audit).select('id'), 'quiz audit')
  return made
}

export const DEMO_CERTIFICATES = ['New hire essentials', 'Operations: shipping and refunds']

/**
 * Turns certificates on for two demo trainings and awards one for each finish so far, as finishing from now
 * on would: every published document read (the version in force when it asks for each version) and every
 * published quiz on it passed, finished when the last of those happened.
 */
export async function seedCertificates(db: Db, orgId: string) {
  const org = must(await db.from('organization').select('name').eq('id', orgId).single(), 'the workspace') as { name: string }
  const members = must(await db.from('org_member').select('user_id, display_name, role').eq('org_id', orgId), 'members') as { user_id: string; display_name: string; role: string }[]
  const number = () => Array.from({ length: 3 }, () => String(randomInt(10_000)).padStart(4, '0')).join('-')
  let made = 0
  for (const title of DEMO_CERTIFICATES) {
    const training = must(await db.from('training').update({ certificate: true }).eq('org_id', orgId).eq('title', title).select('id, title').maybeSingle(), `training ${title}`) as { id: string; title: string } | null
    if (!training) continue
    const steps = must(await db.from('training_step').select('document:document_id(id, status, current_version, requires_acknowledgment)').eq('training_id', training.id), 'steps') as unknown as { document: { id: string; status: string; current_version: number; requires_acknowledgment: boolean } }[]
    const docs = steps.map((s) => s.document).filter((d) => d.status === 'published')
    if (!docs.length) continue
    const quizzes = must(await db.from('training_quiz').select('id, document_id').eq('training_id', training.id).eq('status', 'published'), 'quizzes') as { id: string; document_id: string }[]
    const reads = must(await db.from('document_acknowledgment').select('document_id, version, user_id, acknowledged_at').in('document_id', docs.map((d) => d.id)), 'reads') as { document_id: string; version: number; user_id: string; acknowledged_at: string }[]
    const passes = quizzes.length ? must(await db.from('training_quiz_attempt').select('quiz_id, user_id, submitted_at').in('quiz_id', quizzes.map((q) => q.id)).eq('passed', true), 'passes') as { quiz_id: string; user_id: string; submitted_at: string }[] : []
    const enrolled = must(await db.from('training_enrollment').select('user_id').eq('training_id', training.id), 'enrollments') as { user_id: string }[]
    for (const { user_id } of enrolled) {
      const who = members.find((m) => m.user_id === user_id)
      if (!who || who.role === 'owner') continue
      const doneAt = docs.map((d) => {
        const read = reads.filter((r) => r.document_id === d.id && r.user_id === user_id && (!d.requires_acknowledgment || r.version === d.current_version)).map((r) => r.acknowledged_at).sort()[0]
        const quiz = quizzes.find((q) => q.document_id === d.id)
        if (!read || !quiz) return read
        const passed = passes.filter((p) => p.quiz_id === quiz.id && p.user_id === user_id).map((p) => p.submitted_at).sort()[0]
        return passed && (passed > read ? passed : read)
      })
      if (doneAt.some((at) => !at)) continue
      const completedAt = (doneAt as string[]).reduce((a, b) => (new Date(a) > new Date(b) ? a : b))
      must(await db.from('training_certificate').upsert({
        org_id: orgId, training_id: training.id, user_id, number: number(), person_name: who.display_name,
        training_title: training.title, org_name: org.name, completed_at: completedAt, issued_at: completedAt,
      }, { onConflict: 'training_id,user_id', ignoreDuplicates: true }).select('id'), `certificate for ${who.display_name}`)
      made++
    }
  }
  return made
}

// Run on its own: add what an existing workspace lacks
if (import.meta.url === `file://${process.argv[1]}`) {
  const root = new URL('../', import.meta.url)
  const url = process.env.AMPLIFY_BACKEND_URL ?? JSON.parse(readFileSync(new URL('amplify.local.json', root), 'utf8')).local.endpoint
  if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) throw new Error(`Refusing to run against a non-local backend: ${url}`)
  const db = createClient(url, { awsCredentialsProvider: async () => ({ accessKeyId: 'local', secretAccessKey: 'local' }) })
  const name = process.env.SEED_ORG_NAME?.trim() || 'VECINTI'
  const orgs = must(await db.from('organization').select('id').eq('name', name).eq('demo_copy', false), 'find org') as { id: string }[]
  if (orgs.length !== 1) throw new Error(`Expected one workspace named "${name}", found ${orgs.length}`)
  const existing = must(await db.from('training').select('id').eq('org_id', orgs[0]!.id).in('title', DEMO_TRAININGS.map((t) => t.title)).limit(1), 'existing trainings') as unknown[]
  if (existing.length) {
    console.log(`"${name}" already has the demo trainings.`)
  } else {
    const made = await seedTrainings(db, orgs[0]!.id)
    console.log(`added ${made} demo trainings to "${name}"`)
  }
  const quizzes = must(await db.from('training_quiz').select('id').eq('org_id', orgs[0]!.id).limit(1), 'existing quizzes') as unknown[]
  if (quizzes.length) {
    console.log(`"${name}" already has quizzes; none added.`)
  } else {
    const made = await seedQuizzes(db, orgs[0]!.id)
    console.log(`added ${made} demo quizzes to "${name}"`)
  }
  const awarding = must(await db.from('training').select('id').eq('org_id', orgs[0]!.id).eq('certificate', true).limit(1), 'trainings awarding certificates') as unknown[]
  if (awarding.length) {
    console.log(`"${name}" already awards certificates; none added.`)
  } else {
    const made = await seedCertificates(db, orgs[0]!.id)
    console.log(`added ${made} demo certificates to "${name}"`)
  }
}
