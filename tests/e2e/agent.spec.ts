import { expect, test } from '@playwright/test'
import { LOCAL } from './target.ts'
import { newAccount, removeOwnAccounts, signIn } from './accounts.ts'

const backend = () => import('../../scripts/backend.ts')
test.afterEach(removeOwnAccounts)

test('when an answer fails in a way nobody wrote a sentence for, Sopee Agent says so in its own words', async ({ page }) => {
  await page.route((url) => url.pathname === '/api/assistant/chat', (route) => route.fulfill({
    status: 500, json: { error: true, url: '/api/assistant/chat', statusCode: 500, statusMessage: 'Server Error', message: 'Server Error' },
  }))
  await page.goto('/agent')
  await page.getByRole('combobox', { name: 'Ask Sopee Agent' }).fill('Who approves refunds?')
  await page.getByRole('button', { name: 'Send' }).click()
  const failed = page.getByRole('alert').filter({ hasText: 'couldn’t answer' })
  await expect(failed).toContainText('Sopee Agent couldn’t answer. Try again.')
  await expect(failed).not.toContainText('Server Error')
})

/*
 * The assistant is Sopee Agent, at /agent. A link or bookmark to /assistant from before still opens
 * it, with the conversation it named or what it asked about.
 */
test('an old link to the assistant opens Sopee Agent, with the conversation it named or what it asked about', async ({ browser }, info) => {
  test.skip(!LOCAL, 'The test builds its own workspace in the local backend')
  test.skip(!!info.project.use.isMobile, 'Runs once, in the desktop project')
  const { db, must } = await backend()
  const owen = await newAccount(info, 'E2E Old link Owen')
  const org = must(await db.from('organization').insert({ name: `E2E Old link ${Date.now().toString(36)}`, created_by: owen.id }).select('id').single(), 'a workspace') as { id: string }
  try {
    must(await db.from('org_member').insert({ org_id: org.id, user_id: owen.id, role: 'owner', display_name: owen.name, email: owen.email }), 'its owner')
    const chat = must(await db.from('conversation').insert({ org_id: org.id, source: 'slack', channel: 'ops', title: 'ops' }).select('id').single(), 'a conversation') as { id: string }
    must(await db.from('decision').insert({ org_id: org.id, ref: 'DEC-1', conversation_id: chat.id, summary: 'E2E refunds need Finance', confidence: 0.9 }), 'a decision')
    const saved = must(await db.from('assistant_conversation').insert({
      org_id: org.id, user_id: owen.id, title: 'Refunds',
      turns: [
        { id: 'q1', role: 'user', text: 'Who approves refunds?', historyAt: 0 },
        { id: 'a1', role: 'assistant', status: 'done', parts: [{ kind: 'text', text: 'Finance approves refunds.', cites: [], afterTool: false }], followUps: [] },
      ],
      history: [{ role: 'user', content: 'Who approves refunds?' }, { role: 'assistant', content: 'Finance approves refunds.' }],
    }).select('id').single(), 'a conversation with Sopee Agent') as { id: string }

    // A bookmarked conversation, through sign-in
    const page = await (await browser.newContext({ ...info.project.use, storageState: { cookies: [], origins: [] } })).newPage()
    await signIn(page, owen, `/assistant/${saved.id}`)
    await expect(page).toHaveURL(new RegExp(`/agent/${saved.id}$`))
    await expect(page.getByText('Finance approves refunds.')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Sopee Agent', exact: true })).toHaveAttribute('href', '/agent')

    // "Ask about this" from before: what it asked about comes along
    await page.goto('/assistant?about=decision:DEC-1')
    await expect(page).toHaveURL(/\/agent(\?|$)/)
    await expect(page.getByRole('list', { name: 'Attached' })).toContainText('DEC-1')

    // The address alone: Sopee Agent, carrying on where they were
    await page.goto('/assistant')
    await expect(page).toHaveURL(new RegExp(`/agent(/${saved.id})?$`))
    await expect(page.locator('#assistant-input')).toBeVisible()
  } finally {
    await db.from('organization').delete().eq('id', org.id)
  }
})
