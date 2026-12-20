import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { ask, dataApi, tokenOf } from './requests.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'
import { picker } from './details.ts'

test.afterEach(removeOwnAccounts)

const backend = () => import('../../scripts/backend.ts')
const RUN = Date.now().toString(36)

test.describe('a workspace of its own', () => {
  test.skip(!LOCAL, 'Makes its own workspace in the local database')
  test.skip(({ isMobile }) => isMobile, 'Runs once, in the desktop project: it makes its own workspace')
  test.use({ storageState: { cookies: [], origins: [] } })

test('an owner builds a document’s quiz from Sopee Agent’s draft and their own question, and a reader reads, fails, tries again and passes before the document is done', async ({ page }, info) => {
  test.setTimeout(240_000)
  const { db, must } = await backend()
  const owner = await newAccount(info, 'E2E Quiz owner')
  const reader = await newAccount(info, 'E2E Quiz reader')
  const org = must(await db.from('organization').insert({ name: `E2E quiz ${RUN}`, created_by: owner.id }).select('id').single(), 'make the workspace') as { id: string }
  try {
    must(await db.from('org_member').insert([
      { org_id: org.id, user_id: owner.id, role: 'owner', display_name: owner.name, email: owner.email, team: '' },
      { org_id: org.id, user_id: reader.id, role: 'viewer', display_name: reader.name, email: reader.email, team: '' },
    ]), 'fill the workspace')
    const doc = must(await db.from('document').insert({ org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title: `E2E Refunds ${RUN}`, status: 'published', current_version: 1 })
      .select('id, number, title').single(), 'the document') as { id: string; number: string; title: string }
    must(await db.from('document_version').insert({ org_id: org.id, document_id: doc.id, version: 1, markdown: '## 1. Approval\n\nA team lead approves refunds over $500.', label: '1.0', effective_on: '2026-01-15', created_by: owner.id }), 'its version')
    const section = must(await db.from('document_section').insert({ org_id: org.id, document_id: doc.id, ordinal: 0, number: '1', heading: 'Approval', depth: 2, body: 'A team lead approves refunds over $500.' }).select('id').single(), 'its section') as { id: string }
    const training = must(await db.from('training').insert({ org_id: org.id, title: `E2E Refund basics ${RUN}`, status: 'published', published_at: new Date().toISOString(), owner_user_id: owner.id, created_by: owner.id }).select('id').single(), 'the training') as { id: string }
    must(await db.from('training_step').insert({ org_id: org.id, training_id: training.id, document_id: doc.id, position: 0 }), 'its step')
    must(await db.from('training_audience').insert({ org_id: org.id, training_id: training.id, kind: 'person', user_id: reader.id, created_by: owner.id }), 'assigned to the reader')

    const draftedId = crypto.randomUUID()
    // Sopee Agent's questions arrive as drafts; the model call itself is stood in for here
    await page.route((url) => url.pathname === `/api/trainings/${training.id}/quiz/draft`, async (route) => {
      const asked = route.request().postDataJSON()
      expect(asked).toMatchObject({ documentId: doc.id, count: 5, difficulty: 'hard', kinds: ['single', 'multiple', 'true_false', 'order'], explanations: true })
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          added: 1,
          quiz: {
            id: '00000000-0000-4000-8000-000000000001', trainingId: training.id, documentId: doc.id, status: 'draft', passMark: 80, drawCount: null, shuffle: false, showAnswers: true, publishedAt: null, updatedAt: new Date().toISOString(),
            questions: [{
              id: draftedId, kind: 'single', prompt: 'Who approves a refund over $500?', sectionId: section.id, drafted: true, explanation: 'Section 1 says a team lead approves them.',
              options: [{ id: 'a1', text: 'The agent who took the call', correct: false }, { id: 'a2', text: 'A team lead', correct: true }, { id: 'a3', text: 'Finance', correct: false }],
            }],
          },
        }),
      })
    })

    await signIn(page, owner, `/training/${training.id}`)
    await page.getByRole('link', { name: `Add a quiz to ${doc.number}` }).click()
    await expect(page).toHaveURL(`/training/${training.id}/${doc.number}/quiz/edit`)
    await expect(page.getByRole('heading', { level: 1, name: `Quiz on ${doc.number} ${doc.title}` })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'No questions yet' })).toBeVisible()
    await page.getByRole('button', { name: 'Draft with Sopee Agent' }).click()
    const dialog = page.getByRole('dialog', { name: 'Draft questions with Sopee Agent' })
    await dialog.getByRole('radio', { name: '5', exact: true }).check()
    await dialog.getByRole('radio', { name: /^Hard/ }).check()
    await dialog.getByRole('checkbox', { name: /^Put in order/ }).check()
    await dialog.getByRole('button', { name: 'Draft 5 questions' }).click()
    await expect(dialog).toBeHidden()

    const first = page.getByTestId('quiz-question-1')
    await expect(first.getByLabel('Question', { exact: true })).toHaveValue('Who approves a refund over $500?')
    await expect(first.getByText('Drafted', { exact: true })).toBeVisible()
    await expect(picker(first, 'From')).toContainText('§1 Approval')
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled()
    await expect(page.getByText(/Question 1: Drafted by Sopee Agent/)).toBeVisible()
    await first.getByRole('button', { name: 'Keep' }).click()
    await expect(first.getByText('Drafted', { exact: true })).toHaveCount(0)

    // Their own question: a statement that's false
    await page.getByRole('button', { name: 'Add question' }).click()
    await page.getByRole('menuitem', { name: 'True or false' }).click()
    const second = page.getByTestId('quiz-question-2')
    await expect(second.getByLabel('Statement')).toBeFocused()
    await second.getByLabel('Statement').fill('Agents approve refunds over $500 themselves.')
    await second.getByRole('radio', { name: 'False is right' }).check()
    await page.getByLabel('Pass mark').fill('100')
    await page.getByLabel('Pass mark').press('Enter')
    await expect(page.getByRole('status').filter({ hasText: /^\s*Saved\s*$/ })).toBeVisible()
    await expect.poll(async () => (await db.from('training_quiz').select('status, pass_mark, question_count, ready_count').eq('training_id', training.id).maybeSingle()).data)
      .toEqual({ status: 'draft', pass_mark: 100, question_count: 2, ready_count: 2 })

    // A question saved under another quiz's question id is refused, and that question stays where it was
    const ownerToken = await tokenOf(page)
    const other = must(await db.from('document').insert({ org_id: org.id, created_by: owner.id, owner_user_id: owner.id, title: `E2E Other ${RUN}`, status: 'published', current_version: 1 }).select('id').single(), 'another document') as { id: string }
    const otherQuiz = must(await db.from('training_quiz').insert({ org_id: org.id, training_id: training.id, document_id: other.id, created_by: owner.id }).select('id').single(), 'another quiz') as { id: string }
    const theirs = crypto.randomUUID()
    must(await db.from('training_question').insert({ id: theirs, org_id: org.id, quiz_id: otherQuiz.id, position: 0, kind: 'true_false', prompt: 'Not this quiz’s', options: [] }), 'its question')
    const taken = await ask(page, `/api/trainings/${training.id}/quiz/save`, ownerToken, {
      orgId: org.id, documentId: doc.id,
      questions: [{ id: theirs, kind: 'true_false', prompt: 'Moved here', options: [{ id: 'true', text: 'True', correct: true }, { id: 'false', text: 'False', correct: false }], explanation: '', sectionId: null, drafted: false }],
    })
    expect(taken.status).toBe(400)
    expect(must(await db.from('training_question').select('quiz_id, prompt').eq('id', theirs).single(), 'their question')).toEqual({ quiz_id: otherQuiz.id, prompt: 'Not this quiz’s' })
    const { error: moved } = await db.from('training_question').update({ quiz_id: (await db.from('training_quiz').select('id').eq('document_id', doc.id).single()).data!.id }).eq('id', theirs)
    expect(moved?.code).toBe('42501')
    must(await db.from('training_quiz').delete().eq('id', otherQuiz.id), 'remove the other quiz')

    // Trainees can never read the questions or answer sheets themselves
    await page.getByRole('button', { name: 'Publish' }).click()
    await expect(page.getByText(`Published. People take it after reading ${doc.number}`)).toBeVisible()
    await expect(page.getByText('Published', { exact: true }).first()).toBeVisible()

    await page.context().clearCookies()
    await signIn(page, reader, `/training/${training.id}`)
    const readerToken = await tokenOf(page)
    expect(ownerToken).not.toBe(readerToken)
    const peek = await dataApi(page, readerToken, 'training_question?select=prompt,options')
    expect(peek.status).toBe(200)
    expect(JSON.parse(peek.body)).toEqual([])
    expect((await ask(page, `/api/trainings/${training.id}/quiz/save`, readerToken, { orgId: org.id, documentId: doc.id, passMark: 1 })).status).toBe(403)
    expect((await ask(page, `/api/trainings/${training.id}/quiz/start`, readerToken, { orgId: org.id, documentId: doc.id })).status).toBe(409)

    await expect(page.getByTestId(`training-step-${doc.number}`)).toContainText('Not read yet · then a quiz')
    await page.getByRole('link', { name: `Read ${doc.number}` }).click()
    await expect(page.getByTestId('training-banner')).toContainText('and take its quiz')
    const confirm = page.getByTestId('read-confirm')
    await confirm.getByRole('button', { name: 'I’ve read it' }).click()
    await expect(confirm).toContainText('Now its quiz: 2 questions, pass with 100%.')
    await expect(page.getByTestId('training-banner')).toContainText('Pass its quiz to finish it.')
    await confirm.getByRole('link', { name: 'Take the quiz' }).click()

    await expect(page).toHaveURL(`/training/${training.id}/${doc.number}/quiz`)
    await page.getByRole('button', { name: 'Start the quiz' }).click()
    await expect(page.getByText('Question 1 of 2')).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Who approves a refund over $500?' })).toBeFocused()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByRole('alert')).toHaveText('Select an answer')
    await page.getByRole('radio', { name: 'Finance' }).check()
    await page.getByRole('button', { name: 'Next' }).click()
    await expect(page.getByText('Question 2 of 2')).toBeVisible()
    await page.getByRole('radio', { name: 'False' }).check()
    await page.getByRole('button', { name: 'Send answers' }).click()

    await expect(page.getByRole('heading', { level: 1, name: 'You scored 50%' })).toBeVisible()
    await expect(page.getByText('Not passed', { exact: true })).toBeVisible()
    await expect(page.getByText('You needed 100% to pass.')).toBeVisible()
    const review = page.getByRole('region', { name: 'Your answers' })
    await expect(review.getByRole('listitem').first()).toContainText('Your answer: Finance')
    await expect(review.getByRole('listitem').first()).toContainText('Right answer: A team lead')
    await expect(review.getByRole('listitem').first()).toContainText('Section 1 says a team lead approves them.')

    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByRole('radio', { name: 'A team lead' }).check()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('radio', { name: 'False' }).check()
    await page.getByRole('button', { name: 'Send answers' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'You scored 100%' })).toBeVisible()
    await expect(page.getByText(`${doc.number} is done in E2E Refund basics ${RUN}.`)).toBeVisible()

    const attempts = must(await db.from('training_quiz_attempt').select('score, passed, document_version').eq('training_id', training.id).order('started_at'), 'attempts')
    expect(attempts).toEqual([{ score: 50, passed: false, document_version: 1 }, { score: 100, passed: true, document_version: 1 }])
    const audit = must(await db.from('audit_event').select('action, detail').eq('org_id', org.id).like('action', 'training.quiz_%').order('at'), 'the audit log') as { action: string; detail: Record<string, unknown> }[]
    expect(audit.map((e) => e.action)).toEqual(['training.quiz_published', 'training.quiz_attempted', 'training.quiz_attempted'])
    expect(audit[2]!.detail).toMatchObject({ document: doc.number, score: 100, passed: true })

    await page.getByRole('link', { name: 'Back to the training' }).click()
    await expect(page.getByTestId(`training-step-${doc.number}`)).toContainText('quiz passed, 100%')
    await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible()
    // Scores are training records: the quiz can't be deleted once taken
    expect((await ask(page, `/api/trainings/${training.id}/quiz/delete`, ownerToken, { orgId: org.id, documentId: doc.id })).status).toBe(409)
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
})
