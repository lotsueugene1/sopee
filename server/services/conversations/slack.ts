import { createHmac, timingSafeEqual } from 'node:crypto'
import { slackChange, slackConversationKey, slackMentions, slackText, slackTime, threadTitle, type SlackMessageEvent } from '#shared/slack'
import { queueDetection } from '../jobs'

/*
 * Slack messages into Sopee's conversations. Only channels a workspace has switched on are
 * stored; everything else is dropped without being kept. Authors are matched to members by the
 * email Slack gives for them, so decisions are credited to the right person.
 */

/** Messages that arrive close together are read for decisions once, this long after the last */
const DETECT_AFTER_MS = 60_000
/** Slack's request window: older requests are refused as possible replays */
const MAX_AGE_S = 5 * 60
/** How long a looked-up Slack profile is trusted before it is looked up again */
const PROFILE_TTL_MS = 7 * 24 * 3600_000
const MAX_BODY = 8000

/** Slack's v0 request signature: HMAC-SHA256 of "v0:{timestamp}:{body}" with the signing secret */
export function verifySlackRequest(secret: string, timestamp: string | undefined, signature: string | undefined, raw: string, now = Date.now()): boolean {
  if (!secret || !timestamp || !signature?.startsWith('v0=') || !/^\d+$/.test(timestamp)) return false
  if (Math.abs(now / 1000 - Number(timestamp)) > MAX_AGE_S) return false
  const want = Buffer.from(`v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${raw}`).digest('hex')}`)
  const given = Buffer.from(signature)
  return given.length === want.length && timingSafeEqual(given, want)
}

export interface SlackEnvelope {
  type: string
  team_id?: string
  event_id?: string
  authorizations?: { team_id?: string }[]
  event?: { type?: string; [k: string]: unknown }
}

export type IngestResult = { stored: number; updated: number; deleted: number; ignored?: string }

/** Applies one Slack event to every workspace connected to that Slack team */
export async function ingestSlackEvent(body: SlackEnvelope): Promise<IngestResult> {
  const out: IngestResult = { stored: 0, updated: 0, deleted: 0 }
  const team = body.team_id ?? body.authorizations?.[0]?.team_id
  const ev = body.event
  if (!team || !ev?.type) return { ...out, ignored: 'no team or event' }

  const db = admin()
  const { data: links } = await db.from('integration').select('id, org_id, status').eq('provider', 'slack').eq('external_account_id', team)
  if (!links?.length) return { ...out, ignored: 'team not connected' }

  if (ev.type === 'app_uninstalled' || ev.type === 'tokens_revoked') {
    await db.from('integration').update({ status: 'reconnect', last_error: 'Sopee was removed from Slack' }).in('id', links.map((l) => l.id))
    for (const l of links) out.deleted += await deleteKeptMessages(l.org_id, 'slack', 'removed')
    return { ...out, ignored: 'uninstalled' }
  }
  if (ev.type === 'channel_rename') {
    const ch = ev.channel as { id?: string; name?: string } | undefined
    if (ch?.id && ch.name) await db.from('monitored_channel').update({ name: ch.name.slice(0, 200) }).eq('provider', 'slack').eq('external_id', ch.id).in('org_id', links.map((l) => l.org_id))
    return { ...out, ignored: 'renamed' }
  }
  if (ev.type !== 'message') return { ...out, ignored: `event ${ev.type}` }

  const change = slackChange(ev as unknown as SlackMessageEvent)
  if (change.kind === 'ignored') return { ...out, ignored: change.reason }

  for (const link of links) {
    if (link.status === 'reconnect') continue
    const { data: channel } = await db.from('monitored_channel').select('id, name, enabled')
      .eq('org_id', link.org_id).eq('provider', 'slack').eq('external_id', change.channel).maybeSingle()
    // Not a channel this workspace chose: nothing is kept
    if (!channel?.enabled) continue

    if (change.kind === 'said') {
      if (await storeMessage(link.org_id, team, channel.name, change)) out.stored++
    } else if (change.kind === 'edited') {
      out.updated += await editMessage(link.org_id, change.channel, change.ts, change.text)
    } else {
      out.deleted += await deleteMessage(link.org_id, change.channel, change.ts)
    }
  }
  return out
}

type Said = Extract<ReturnType<typeof slackChange>, { kind: 'said' }>

async function storeMessage(orgId: string, team: string, channelName: string, m: Said): Promise<boolean> {
  const db = admin()
  const names = await mentionNames(orgId, m.text)
  const text = slackText(m.text, names).slice(0, MAX_BODY)
  if (!text) return false

  const { data: org } = await db.from('organization').select('time_zone').eq('id', orgId).single()
  const author = await identify(orgId, m.user)
  const sentAt = slackTime(m.ts).toISOString()
  const key = slackConversationKey(m.channel, m.ts, m.thread, org?.time_zone ?? 'UTC')

  let title = `#${channelName}`
  let parent: Awaited<ReturnType<typeof findMessages>>[number] | undefined
  if (m.thread) {
    parent = (await findMessages(orgId, m.channel, m.thread))[0]
    title = threadTitle(parent?.body ?? '', channelName)
  }
  const conv = await ensureConversation(orgId, {
    key, channel: `#${channelName}`, title,
    startedAt: parent?.sent_at ?? sentAt,
    url: `https://slack.com/app_redirect?team=${encodeURIComponent(team)}&channel=${encodeURIComponent(m.channel)}`,
  })

  // A thread's first message was posted to the channel; it belongs with its replies too
  if (conv.created && parent) {
    const { id: _id, conversation_id: _c, expires_at: _e, ...copy } = parent
    const { error: copyError } = await db.from('message').insert({ ...copy, conversation_id: conv.id })
    if (copyError && copyError.code !== '23505') console.error('[slack] could not copy a thread’s first message', copyError.code, copyError.message)
  }

  const { error } = await db.from('message').insert({
    org_id: orgId, conversation_id: conv.id, external_id: m.ts, sent_at: sentAt, body: text,
    author_external_id: m.user, author_user_id: author.userId, author_name: author.name, author_title: author.title,
  })
  if (error?.code === '23505') return false
  if (error) throw new Error(`message insert failed: ${error.code}`)
  await queueDetection(orgId, conv.id, DETECT_AFTER_MS)
  return true
}

async function editMessage(orgId: string, channel: string, ts: string, raw: string): Promise<number> {
  const found = await findMessages(orgId, channel, ts)
  if (!found.length) return 0
  const text = slackText(raw, await mentionNames(orgId, raw)).slice(0, MAX_BODY)
  if (!text) return deleteMessage(orgId, channel, ts)
  const { error } = await admin().from('message').update({ body: text }).in('id', found.map((f) => f.id))
  if (error) throw new Error(`message update failed: ${error.code}`)
  for (const conv of new Set(found.map((f) => f.conversation_id))) await queueDetection(orgId, conv, DETECT_AFTER_MS)
  return found.length
}

/** A message deleted in Slack is deleted here too, with what it was evidence for */
async function deleteMessage(orgId: string, channel: string, ts: string): Promise<number> {
  const found = await findMessages(orgId, channel, ts)
  if (!found.length) return 0
  const { error } = await admin().from('message').delete().in('id', found.map((f) => f.id))
  if (error) throw new Error(`message delete failed: ${error.code}`)
  for (const conv of new Set(found.map((f) => f.conversation_id))) await queueDetection(orgId, conv, DETECT_AFTER_MS)
  return found.length
}

/** A Slack message (by channel and timestamp) wherever Sopee keeps it: its day and its thread */
async function findMessages(orgId: string, channel: string, ts: string) {
  const db = admin()
  const { data: convs } = await db.from('conversation').select('id').eq('org_id', orgId).eq('source', 'slack').like('external_id', `${channel}:%`)
  if (!convs?.length) return []
  // Named columns, so a copy carries only what can be written (not the generated search column)
  const { data } = await db.from('message').select('id, org_id, conversation_id, author_name, author_title, author_external_id, author_user_id, body, sent_at, external_id, expires_at').eq('org_id', orgId).eq('external_id', ts).in('conversation_id', convs.map((c) => c.id)).order('sent_at')
  return data ?? []
}

async function ensureConversation(orgId: string, c: { key: string; channel: string; title: string; startedAt: string; url: string }) {
  const db = admin()
  const find = () => db.from('conversation').select('id').eq('org_id', orgId).eq('source', 'slack').eq('external_id', c.key).maybeSingle()
  const { data: have } = await find()
  if (have) return { id: have.id, created: false }
  const { data, error } = await db.from('conversation').insert({
    org_id: orgId, source: 'slack', external_id: c.key, channel: c.channel.slice(0, 200), title: c.title.slice(0, 200), started_at: c.startedAt, external_url: c.url,
  }).select('id').single()
  if (data) return { id: data.id, created: true }
  // Another delivery created it first
  if (error?.code === '23505') {
    const { data: again } = await find()
    if (again) return { id: again.id, created: false }
  }
  throw new Error(`conversation insert failed: ${error?.code}`)
}

interface Author { userId: string | null; name: string; title: string }

/**
 * Who a Slack user is in this workspace: the member with the same email, or just their Slack
 * name and title. Profiles are cached in external_identity and looked up again weekly.
 */
export async function identify(orgId: string, slackUser: string): Promise<Author> {
  const db = admin()
  const { data: known } = await db.from('external_identity').select('*').eq('org_id', orgId).eq('provider', 'slack').eq('external_id', slackUser).maybeSingle()
  if (known && Date.now() - Date.parse(known.updated_at) < PROFILE_TTL_MS) return { userId: known.user_id, name: known.display_name || 'Slack user', title: known.title }

  const profile = await slackProfile(orgId, slackUser)
  if (!profile) return known ? { userId: known.user_id, name: known.display_name || 'Slack user', title: known.title } : { userId: null, name: 'Slack user', title: '' }

  let member: { user_id: string; display_name: string; title: string | null } | undefined
  if (profile.email) {
    const { data: people } = await db.from('org_member').select('user_id, display_name, title, email').eq('org_id', orgId)
    member = (people ?? []).find((p) => p.email && p.email.toLowerCase() === profile.email!.toLowerCase())
  }
  const author: Author = {
    userId: member?.user_id ?? null,
    name: (member?.display_name || profile.name || 'Slack user').slice(0, 200),
    title: (member?.title || profile.title || '').slice(0, 200),
  }
  await db.from('external_identity').upsert({
    org_id: orgId, provider: 'slack', external_id: slackUser, user_id: author.userId,
    display_name: author.name, title: author.title, email: profile.email?.slice(0, 320) ?? null, updated_at: new Date().toISOString(),
  }, { onConflict: 'org_id,provider,external_id' })
  return author
}

async function slackProfile(orgId: string, slackUser: string): Promise<{ name: string; title: string; email: string | null } | null> {
  try {
    const { token } = await accessToken(orgId, 'slack')
    // Slack expects an answer within three seconds, so this lookup can't take long
    const r = await $fetch<any>('https://slack.com/api/users.info', { query: { user: slackUser }, headers: { authorization: `Bearer ${token}` }, timeout: 1500 })
    if (!r?.ok || !r.user) return null
    const p = r.user.profile ?? {}
    return { name: p.real_name || p.display_name || r.user.real_name || r.user.name || '', title: p.title || '', email: p.email || null }
  } catch (e) {
    console.warn('[slack] profile lookup failed', (e as Error)?.message)
    return null
  }
}

/** Names for the people a message mentions, from profiles Sopee already has */
async function mentionNames(orgId: string, text: string): Promise<Record<string, string>> {
  const ids = slackMentions(text)
  if (!ids.length) return {}
  const { data } = await admin().from('external_identity').select('external_id, display_name').eq('org_id', orgId).eq('provider', 'slack').in('external_id', ids)
  return Object.fromEntries((data ?? []).filter((d) => d.display_name).map((d) => [d.external_id, d.display_name]))
}
