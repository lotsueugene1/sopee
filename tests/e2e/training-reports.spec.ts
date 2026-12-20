import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { ask, dataApi, tokenOf } from './requests.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'
import { choose, picker } from './details.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

test('managers see everyone against every training and one person’s record; a quiz’s attempts run out, its manager gives more, and the report exports', async ({ page, isMobile }, info) => {
  test.setTimeout(240_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Reports owner')
  const approver = await newAccount(info, 'E2E Reports approver')
  const ann = await newAccount(info, 'E2E Reports Ann')
  const ben = await newAccount(info, 'E2E Reports Ben')
  const org = must(await db.from('organization').insert({ name: `E2E training reports ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email, team: 'Operations' },
      { org_id: org.id, user_id: approver.id, role: 'approver', display_name: approver.name, email: approver.email, team: 'Support' },
      { org_id: org.id, user_id: ann.id, role: 'viewer', display_name: ann.name, email: ann.email, team: 'Support' },
      { org_id: org.id, user_id: ben.id, role: 'viewer', display_name: ben.name, email: ben.email, team: 'Shipping' },
    ]), 'fill the workspace')
    const doc = must(await db.from('document').insert({ org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title: `E2E Returns ${RUN}`, status: 'published', current_version: 1 })
      .select('id, number').single(), 'the document') as { id: string; number: string }
    must(await db.from('document_version').insert({ org_id: org.id, document_id: doc.id, version: 1, markdown: '## 1. Returns\n\nReturns are accepted within 30 days.', label: '1.0', effective_on: '2026-01-15', created_by: owner.id }), 'its version')
    const title = `E2E Returns basics ${RUN}`
    const training = must(await db.from('training').insert({ org_id: org.id, title, status: 'published', published_at: new Date().toISOString(), owner_user_id: owner.id, created_by: owner.id, due_days: 14 }).select('id').single(), 'the training') as { id: string }
    must(await db.from('training_step').insert({ org_id: org.id, training_id: training.id, document_id: doc.id, position: 0 }), 'its step')
    must(await db.from('training_audience').insert({ org_id: org.id, training_id: training.id, kind: 'everyone', created_by: owner.id }), 'assigned to everyone')
    const quiz = must(await db.from('training_quiz').insert({ org_id: org.id, training_id: training.id, document_id: doc.id, status: 'published', published_at: new Date().toISOString(), created_by: owner.id, max_attempts: 1 }).select('id').single(), 'its quiz') as { id: string }
    const question = crypto.randomUUID()
    must(await db.from('training_question').insert({
      id: question, org_id: org.id, quiz_id: quiz.id, position: 0, kind: 'single', prompt: 'How long do customers have to return an item?', explanation: '',
      options: [{ id: 'a', text: '30 days', correct: true }, { id: 'b', text: '7 days', correct: false }],
    }), 'its question')
    must(await db.from('document_acknowledgment').insert({ org_id: org.id, document_id: doc.id, version: 1, user_id: ann.id, signed_name: ann.name }), 'Ann has read it')

    // Ann uses her one attempt
    await signIn(page, ann, `/training/${training.id}/${doc.number}/quiz`)
    const annToken = await tokenOf(page)
    await expect(page.getByText('You have 1 attempt left.')).toBeVisible()
    await page.getByRole('button', { name: 'Start the quiz' }).click()
    await page.getByRole('radio', { name: '7 days' }).check()
    await page.getByRole('button', { name: 'Send answers' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'You scored 0%' })).toBeVisible()
    await expect(page.getByTestId('quiz-used-up')).toHaveText(`That was your last attempt. ${owner.name}, who manages ${title}, or a workspace owner or admin can give you more.`)
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
    const refused = await ask(page, `/api/trainings/${training.id}/quiz/start`, annToken, { orgId: org.id, documentId: doc.id })
    expect(refused.status).toBe(409)
    expect(refused.body).toContain('You’ve used every attempt at this quiz')
    // Nobody but managers reads everyone's training
    expect(JSON.parse((await dataApi(page, annToken, 'rpc/training_matrix', { method: 'POST', body: { p_org: org.id } })).body)).toBeNull()
    expect(JSON.parse((await dataApi(page, annToken, 'rpc/training_person', { method: 'POST', body: { p_org: org.id, p_user: ben.id } })).body)).toBeNull()
    expect(JSON.parse((await dataApi(page, annToken, 'rpc/training_person', { method: 'POST', body: { p_org: org.id, p_user: ann.id } })).body)).toMatchObject({ userId: ann.id, trainings: [{ id: training.id }] })
    expect((await ask(page, `/api/trainings/report?orgId=${org.id}`, annToken)).status).toBe(403)
    await page.goto('/training')
    await expect(page.getByRole('tab', { name: 'People' })).toHaveCount(0)

    // The owner sees everyone against the training
    await page.context().clearCookies()
    await signIn(page, owner, '/training?tab=people')
    const ownerToken = await tokenOf(page)
    const row = (who: { id: string }) => page.getByTestId(`people-person-${who.id}`)
    await expect(row(ann)).toContainText('0 of 1')
    await expect(row(ben)).toContainText('Not yet')
    // The grid is a second view, on wider screens
    if (!isMobile) {
      await page.getByRole('radio', { name: 'Matrix' }).click()
      const cells = (who: { id: string }) => page.getByTestId(`matrix-person-${who.id}`)
      await expect(page.getByRole('columnheader', { name: title })).toBeVisible()
      await expect(cells(ann)).toContainText('In progress')
      await expect(cells(ben)).toContainText('Not started')
      await expect(page.getByRole('button', { name: /^Trainings shown: / })).toContainText('1 of 1 trainings')
      await page.getByRole('radio', { name: 'List' }).click()
    }
    await page.getByRole('button', { name: 'Filter' }).click()
    await page.getByRole('menuitem', { name: 'Team' }).click()
    await page.getByRole('option', { name: /Support/ }).click()
    await page.keyboard.press('Escape')
    await expect(row(ann)).toBeVisible()
    await expect(row(approver)).toBeVisible()
    await expect(row(ben)).toHaveCount(0)

    // Her record, and more attempts
    await row(ann).getByRole('button', { name: `${ann.name}: open their training record` }).click()
    const panel = page.getByTestId('person-panel')
    await expect(panel).toContainText('Attempt 1: 0% not passed')
    await expect(panel).toContainText('no attempts left')
    await panel.getByRole('button', { name: 'Give more attempts' }).click()
    const dialog = page.getByRole('alertdialog', { name: `Give ${ann.name} more attempts?` })
    await choose(dialog, 'Attempts to give', '2 attempts')
    await dialog.getByRole('button', { name: 'Give attempts' }).click()
    await expect(page.getByRole('status').filter({ hasText: `${ann.name} can take the ${doc.number} quiz 2 more times` })).toBeVisible()
    await expect(panel).toContainText('2 left')
    expect(must(await db.from('training_quiz_allowance').select('user_id, attempts, granted_by').eq('quiz_id', quiz.id), 'what was given')).toEqual([{ user_id: ann.id, attempts: 2, granted_by: owner.id }])
    expect((await ask(page, `/api/trainings/${training.id}/quiz/start`, annToken, { orgId: org.id, documentId: doc.id })).status).toBe(200)

    // The report, and what Reports reads
    const report = await ask(page, `/api/trainings/report?orgId=${org.id}`, ownerToken)
    expect(report.status).toBe(200)
    const lines = report.body.replace(/^\uFEFF/, '').trim().split('\r\n')
    expect(lines[0]).toBe('"Person","Team","Access","Training","Required","Status","Documents done","Assigned","Due","Completed","Best quiz scores"')
    expect(lines.find((l) => l.startsWith(`"${ann.name}"`))).toContain(`"Support","Viewer","${title}","Yes","In progress","0 of 1"`)
    expect(lines.find((l) => l.startsWith(`"${ann.name}"`))).toContain(`"${doc.number} 0%"`)
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
    const insights = JSON.parse((await ask(page, `/api/trainings/insights?orgId=${org.id}&since=${encodeURIComponent(since)}`, ownerToken)).body)
    expect(insights).toMatchObject({ attempts: 1, averageScore: 0, missed: [{ questionId: question, prompt: 'How long do customers have to return an item?', wrong: 1, answered: 1, documentNumber: doc.number, trainingTitle: title }] })
    await page.getByRole('tab', { name: 'Reports' }).click()
    await expect(page.getByRole('region', { name: 'Most missed questions' }).getByRole('link', { name: 'How long do customers have to return an item?' })).toHaveAttribute('href', `/training/${training.id}/${doc.number}/quiz/edit`)

    const audit = must(await db.from('audit_event').select('action, detail').eq('org_id', org.id).in('action', ['training.quiz_attempts_given', 'training.report_exported']).order('at'), 'the audit log') as { action: string; detail: Record<string, unknown> }[]
    expect(audit).toEqual([
      { action: 'training.quiz_attempts_given', detail: { document: doc.number, person: ann.name, attempts: 2 } },
      { action: 'training.report_exported', detail: { rows: 4 } },
    ])

    // The builder sets the limit: no limit leaves nothing to count
    await page.goto(`/training/${training.id}/${doc.number}/quiz/edit`)
    await expect(picker(page, 'Attempts allowed')).toContainText('1 attempt')
    await choose(page, 'Attempts allowed', 'Unlimited')
    await expect.poll(async () => (await db.from('training_quiz').select('max_attempts').eq('id', quiz.id).maybeSingle()).data).toEqual({ max_attempts: null })

    // An approver sees everyone's progress but gives attempts only in trainings they manage
    await page.context().clearCookies()
    await signIn(page, approver, '/training?tab=people')
    await row(ann).getByRole('button', { name: `${ann.name}: open their training record` }).click()
    await expect(page.getByTestId('person-panel')).toContainText('Attempt 1: 0% not passed')
    await expect(page.getByTestId('person-panel').getByRole('button', { name: 'Give more attempts' })).toHaveCount(0)
    const theirs = await ask(page, `/api/trainings/${training.id}/quiz/allow`, await tokenOf(page), { orgId: org.id, documentId: doc.id, userId: ann.id, attempts: 1 })
    expect(theirs.status).toBe(403)
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
})
