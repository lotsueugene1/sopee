/*
 * The shared demo workspace. Visitors who open Sopee without signing in each get a private copy of
 * it (server/utils/demo-copies.ts), so it is mostly the template those copies are made from. If a
 * copy can't be made, or copies are turned off, visitors share it: one account in one workspace,
 * where a visitor's clicks change what the next visitor sees. These keep the parts of it that show
 * what Sopee is for as they are. None of them apply to a visitor's copy.
 *
 *   NUXT_DEMO_LOCKED_DECISIONS  comma-separated decision numbers (DEC-1043,DEC-1044) that nobody
 *                               in the demo workspace can confirm or dismiss, and that keep their
 *                               authority result when the rules or members change
 *   NUXT_DEMO_LOCK_INTEGRATIONS true: nobody in the demo workspace can connect or disconnect an
 *                               integration or change which channels are read
 *
 * Both apply only in the workspace named NUXT_DEMO_ORG, and only while the demo is on.
 *
 * People are locked in the database instead (organization.members_locked, set with SQL): nobody
 * signed in to that workspace can remove a member or change their role, which browsers do
 * directly and the database refuses, or their title, team or name, which these routes refuse.
 * The same flag keeps the decision authority rules as they are: browsers can't write them, and
 * the one route that saves them refuses. The Try it panel still tests edits that aren't saved.
 * Approval rules, which browsers save directly, are kept by a database trigger on the same flag;
 * Test a change still runs on edits that aren't saved.
 */

/** Whether this workspace is the shared demo one. A visitor's private copy of it is not. */
export async function isDemoWorkspace(orgId: string): Promise<boolean> {
  const config = useRuntimeConfig()
  if (!config.public.demo || !config.demoOrg) return false
  const { data } = await admin().from('organization').select('name, demo_copy').eq('id', orgId).maybeSingle()
  return !!data && !data.demo_copy && data.name === config.demoOrg
}

/** The demo's decision numbers that stay as they are, upper-cased */
export function lockedDemoRefs(): Set<string> {
  const list = String(useRuntimeConfig().demoLockedDecisions ?? '')
  return new Set(list.split(',').map((r) => r.trim().toUpperCase()).filter(Boolean))
}

/** The locked decision numbers in force for this workspace: none outside the demo */
export async function demoLockedRefs(orgId: string): Promise<Set<string>> {
  const refs = lockedDemoRefs()
  if (!refs.size || !(await isDemoWorkspace(orgId))) return new Set()
  return refs
}

/** Refuses confirming or dismissing one of the demo's locked examples */
export async function assertDecisionUnlocked(orgId: string, ref: string) {
  if (!(await demoLockedRefs(orgId)).has(ref.toUpperCase())) return
  throw createError({
    statusCode: 403,
    statusMessage: `${ref} is an example in this shared demo, so it stays unconfirmed for the next visitor. You can confirm or dismiss the other decisions.`,
  })
}

/** Refuses connecting, disconnecting or changing an integration's channels in the demo, once locked */
export async function assertIntegrationsUnlocked(orgId: string) {
  // Set from the environment, it may arrive as the text "true"
  const on = String(useRuntimeConfig().demoLockIntegrations) === 'true'
  if (!on || !(await isDemoWorkspace(orgId))) return
  throw createError({
    statusCode: 403,
    statusMessage: 'Integrations stay as they are in this shared demo, so every visitor sees the same connected channels.',
  })
}

/** Members of a workspace whose people are locked (the shared demo). The database refuses browser changes too. */
export async function membersLocked(orgIds: string[]): Promise<boolean> {
  if (!orgIds.length) return false
  const { data } = await admin().from('organization').select('id').in('id', orgIds).eq('members_locked', true).limit(1)
  return !!data?.length
}

/** Refuses saving decision authority rules in a locked workspace, so every visitor gets the same result */
export async function assertRulesUnlocked(orgId: string) {
  if (await membersLocked([orgId])) {
    throw createError({ statusCode: 403, statusMessage: 'Decision authority rules stay as they are in this shared demo, so every visitor gets the same result. Try your own changes in Try it: nothing there is saved.' })
  }
}

/** Refuses changing who is in a locked workspace, or their name, title, team or role. */
export async function assertMembersUnlocked(orgIds: string | string[]) {
  if (await membersLocked(Array.isArray(orgIds) ? orgIds : [orgIds])) {
    throw createError({ statusCode: 403, statusMessage: 'People stay as they are in this shared demo, so every visitor sees the same team. You can still approve changes and try the decision authority rules.' })
  }
}
