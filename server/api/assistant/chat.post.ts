import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { ASSISTANT_LIMITS, contextText, type AssistantEvent } from '#shared/assistant'
import { systemPrompt } from '../../services/assistant/prompt'
import { rosterOf, toolsFor, type ToolContext } from '../../services/assistant/tools'

/*
 * One step of a conversation with the assistant, streamed as JSON lines (AssistantEvent).
 *
 * The page keeps the conversation (the model's own message list) and sends it back with each
 * question. This route runs the model, runs the tools it asks for (as the caller, so row level
 * security applies), and loops until the model answers. The host stops a request at 60 seconds,
 * streaming or not, so a turn that needs more model calls than fit ends with stop "continue" and
 * the page calls again with { continue: true } to pick up where it left off.
 */

const Body = z.object({
  orgId: z.string().uuid(),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.union([z.string(), z.array(z.any())]) })).max(800),
  message: z.string().max(ASSISTANT_LIMITS.message).default(''),
  notes: z.array(z.string().trim().min(1).max(600)).max(20).optional(),
  context: z.array(z.object({
    kind: z.enum(['document', 'decision', 'change_request']),
    id: z.string().max(64),
    ref: z.string().trim().min(1).max(40),
    label: z.string().trim().max(200),
  })).max(ASSISTANT_LIMITS.context).optional(),
  continue: z.boolean().optional(),
})

/** Start another model call in this request only while there's time for it to finish */
const CHAIN_MS = 22_000
/** Abort a model call that runs this long, before the host cuts the request off at 60 s */
const STEP_DEADLINE_MS = 52_000
const HOURLY_LIMIT = () => Number(process.env.ASSISTANT_HOURLY_LIMIT || 150)

function friendly(e: unknown): string {
  if (e instanceof Anthropic.RateLimitError) return 'The assistant is busy right now. Try again in a moment.'
  if (e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.AuthenticationError) return 'The assistant isn’t available: the AI model isn’t enabled for this workspace’s AWS account. An admin needs to check Bedrock model access.'
  if (e instanceof Anthropic.BadRequestError) return 'Something in this conversation couldn’t be processed. Start a new conversation and ask again.'
  if (e instanceof Anthropic.InternalServerError) return 'The AI service had a problem. Try again.'
  if (e instanceof Anthropic.APIConnectionError) return 'Couldn’t reach the AI service. Try again.'
  return 'Something went wrong. Try again.'
}

export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  const b = parsed.data
  if (JSON.stringify(b.history).length > ASSISTANT_LIMITS.historyBytes) throw createError({ statusCode: 413, statusMessage: 'This conversation is too long. Start a new one.' })
  if (!b.continue && !b.message.trim()) throw createError({ statusCode: 400, statusMessage: 'Ask a question first' })
  if (b.continue && b.history.at(-1)?.role !== 'user') throw createError({ statusCode: 400, statusMessage: 'Nothing to continue' })

  const who = await member(event, b.orgId)
  const canEdit = who.role !== 'viewer'

  // Rate limit: model calls in the last hour, per person
  const since = new Date(Date.now() - 3600_000).toISOString()
  const { count } = await admin().from('assistant_usage').select('id', { count: 'exact', head: true }).eq('user_id', who.userId).gte('at', since)
  if ((count ?? 0) >= HOURLY_LIMIT()) throw createError({ statusCode: 429, statusMessage: 'You’ve used the assistant a lot in the last hour. Try again a little later.' })

  const [{ data: org }, { data: docs }, { data: people }, { data: former }] = await Promise.all([
    who.db.from('organization').select('name, time_zone').eq('id', b.orgId).single(),
    who.db.from('document').select('id, number, title, status, owner_user_id, next_review_on, department(name)').eq('org_id', b.orgId).neq('status', 'archived'),
    who.db.from('org_member').select('user_id, display_name, role, team, title').eq('org_id', b.orgId),
    who.db.from('former_member').select('user_id, name').eq('org_id', b.orgId),
  ])
  const directory = new Map((people ?? []).map((p) => [p.user_id, { name: p.display_name, role: p.role, team: p.team, title: p.title }]))
  const me = directory.get(who.userId)
  const today = todayInZone(org?.time_zone)
  const system = systemPrompt({
    orgName: org?.name ?? '', today, timeZone: org?.time_zone ?? 'UTC', canEdit,
    person: { name: me?.name ?? who.name, title: me?.title ?? '', team: me?.team ?? '', role: who.role },
    documents: (docs ?? []).map((d: any) => ({ id: d.id, number: d.number, title: d.title, status: d.status, department: d.department?.name ?? null, owner: directory.get(d.owner_user_id)?.name ?? null, nextReview: d.next_review_on ?? null })),
  })
  const tools = toolsFor(canEdit)
  const model = ASSISTANT_MODEL()

  // The question as the model sees it: what happened in the app since the last answer, what the
  // person attached, then what they asked. Sent back to the page with the first completed step, so
  // the conversation it keeps is exactly what the model saw.
  const opening: Anthropic.MessageParam[] = b.continue ? [] : [{
    role: 'user',
    content: [
      ...(b.notes?.length ? [{ type: 'text' as const, text: `[What happened in the app since your last answer: ${b.notes.join(' ')}]` }] : []),
      ...(b.context?.length ? [{ type: 'text' as const, text: contextText(b.context) }] : []),
      { type: 'text', text: b.message.trim() },
    ],
  }]
  const messages = [...(b.history as Anthropic.MessageParam[]), ...opening]

  const request = new AbortController()
  const encoder = new TextEncoder()
  let closed = false
  event.node?.res?.on?.('close', () => { if (!event.node.res.writableFinished) request.abort() })

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AssistantEvent) => {
        if (closed) return
        try { controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`)) } catch { closed = true }
      }
      const started = Date.now()
      const added: Anthropic.MessageParam[] = []
      const usage: Record<string, unknown>[] = []
      let stop: string | null = null
      const roster = rosterOf(directory, former ?? [])
      const ctx: ToolContext = { orgId: b.orgId, who, today, emit: send, signal: request.signal, people: async () => roster }

      try {
        for (let step = 1; ; step++) {
          if (step > 1 && Date.now() - started > CHAIN_MS) {
            stop = 'continue'
            break
          }
          const callAbort = new AbortController()
          const onAbort = () => callAbort.abort()
          request.signal.addEventListener('abort', onAbort)
          const deadline = setTimeout(() => callAbort.abort(), Math.max(5_000, STEP_DEADLINE_MS - (Date.now() - started)))
          let msg: Anthropic.Message
          try {
            const s = claude().messages.stream({
              model, max_tokens: 64_000,
              thinking: { type: 'adaptive' }, output_config: { effort: 'medium' },
              cache_control: { type: 'ephemeral' },
              system, tools: tools.defs, messages: [...messages, ...added],
            }, { signal: callAbort.signal })
            s.on('streamEvent', (e) => {
              if (e.type === 'content_block_start' && e.content_block.type === 'text') send({ t: 'block' })
              else if (e.type === 'content_block_delta') {
                if (e.delta.type === 'text_delta') send({ t: 'text', d: e.delta.text })
                else if (e.delta.type === 'citations_delta' && e.delta.citation.type === 'search_result_location') {
                  const c = e.delta.citation
                  send({ t: 'cite', c: { source: c.source, title: c.title ?? '', text: c.cited_text } })
                }
              }
            })
            msg = await s.finalMessage()
          } catch (e) {
            if (callAbort.signal.aborted && !request.signal.aborted) throw Object.assign(new Error('step deadline'), { deadline: true })
            throw e
          } finally {
            clearTimeout(deadline)
            request.signal.removeEventListener('abort', onAbort)
          }

          usage.push({
            org_id: b.orgId, user_id: who.userId, model: msg.model || model, stop_reason: msg.stop_reason,
            input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens,
            cache_read_tokens: msg.usage.cache_read_input_tokens ?? 0, cache_write_tokens: msg.usage.cache_creation_input_tokens ?? 0,
          })
          added.push({ role: 'assistant', content: msg.content })

          const uses = msg.content.filter((c): c is Anthropic.ToolUseBlock => c.type === 'tool_use')
          if (msg.stop_reason !== 'tool_use') {
            // A reply cut off mid tool call leaves calls with no results; answer them so the conversation stays valid
            if (uses.length) added.push({ role: 'user', content: uses.map((u) => ({ type: 'tool_result' as const, tool_use_id: u.id, content: 'Not run: the reply was cut off.', is_error: true })) })
            stop = msg.stop_reason
            break
          }

          const results = await Promise.all(uses.map(async (u): Promise<Anthropic.ToolResultBlockParam> => {
            const spec = tools.byName.get(u.name)
            const input = spec?.schema.safeParse(u.input)
            send({ t: 'tool', id: u.id, name: u.name, label: spec && input?.success ? spec.label(input.data) : 'Working' })
            if (!spec) {
              send({ t: 'tool_done', id: u.id, ok: false })
              return { type: 'tool_result', tool_use_id: u.id, content: `There is no tool named ${u.name}.`, is_error: true }
            }
            if (!input!.success) {
              send({ t: 'tool_done', id: u.id, ok: false })
              return { type: 'tool_result', tool_use_id: u.id, content: `Invalid input: ${input!.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`, is_error: true }
            }
            try {
              const content = await spec.run(input!.data, ctx, u.id)
              send({ t: 'tool_done', id: u.id, ok: true })
              return { type: 'tool_result', tool_use_id: u.id, content }
            } catch (e: any) {
              if (request.signal.aborted) throw e
              console.warn('[assistant] tool failed', u.name, e?.message)
              send({ t: 'tool_done', id: u.id, ok: false })
              return { type: 'tool_result', tool_use_id: u.id, content: 'The tool failed. Tell the person it couldn’t be checked right now; don’t guess the answer.', is_error: true }
            }
          }))
          added.push({ role: 'user', content: results })
        }
        send({ t: 'done', messages: [...opening, ...added], stop })
      } catch (e: any) {
        if (!request.signal.aborted) {
          // `added` always ends on a complete exchange, so the page can keep it (with the question,
          // once anything answered it)
          const kept = added.length ? [...opening, ...added] : []
          if (e?.deadline) send({ t: 'error', message: 'That took too long to answer. Try a narrower question.', messages: kept })
          else {
            console.warn('[assistant] failed', e?.status ?? '', e?.name, e?.message)
            // In development, the underlying error too (production pages get the plain sentence)
            send({ t: 'error', message: friendly(e) + (import.meta.dev ? ` [${e?.status ?? ''} ${e?.message ?? ''}]` : ''), messages: kept })
          }
        }
      } finally {
        if (usage.length) {
          const { error } = await admin().from('assistant_usage').insert(usage as any)
          if (error) console.warn('[assistant] usage insert failed', error.code, error.message)
        }
        console.info('[assistant]', JSON.stringify({ org: b.orgId, steps: usage.length, ms: Date.now() - started, stop, aborted: request.signal.aborted, in: usage.reduce((n, u) => n + Number(u.input_tokens), 0), out: usage.reduce((n, u) => n + Number(u.output_tokens), 0) }))
        closed = true
        try { controller.close() } catch {}
      }
    },
    cancel() {
      closed = true
      request.abort()
    },
  })

  setResponseHeaders(event, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' })
  return stream
})
