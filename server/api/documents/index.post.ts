import { z } from 'zod'
import { DOC_TYPES, type DocType } from '#shared/library'

const Body = z.object({
  orgId: z.string().uuid(),
  title: z.string().trim().min(1, 'Give the document a title').max(200, 'Keep the title under 200 characters'),
  docType: z.enum(Object.keys(DOC_TYPES) as [DocType, ...DocType[]], { message: 'Choose a document type' }),
  /** Omitted: the workspace's General department (created on first use) */
  departmentId: z.string().uuid({ message: 'Choose a department' }).optional(),
  ownerId: z.string().min(1).optional(),
  reviewIntervalMonths: z.number().int().min(1).max(60).optional(),
  requiresAcknowledgment: z.boolean().default(false),
  markdown: z.string().max(MAX_DOCUMENT_CHARS, 'The document is too long (500 KB of text at most)'),
  /** How it started, for the audit log: a template id, or "import" with the file type */
  origin: z.string().trim().max(40).default('template'),
})

/**
 * Creates a document as a draft, numbered by its department, with its first version as a
 * whole-document draft that goes through the approval rules like any other change. Nothing is
 * in force until that draft is approved.
 */
export default defineEventHandler(async (event) => {
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Invalid request' })
  const b = parsed.data
  const who = await member(event, b.orgId, 'editor')
  const sections = draftSections(b.markdown)
  const db = admin()

  const [{ data: dep }, { data: org }, { data: owner }] = await Promise.all([
    b.departmentId ? db.from('department').select('id, name').eq('id', b.departmentId).eq('org_id', b.orgId).maybeSingle() : Promise.resolve({ data: { id: null, name: 'General' } }),
    db.from('organization').select('default_review_months').eq('id', b.orgId).single(),
    db.from('org_member').select('user_id, role').eq('org_id', b.orgId).eq('user_id', b.ownerId ?? who.userId).maybeSingle(),
  ])
  if (!dep) throw createError({ statusCode: 400, statusMessage: 'That department no longer exists' })
  if (!owner || owner.role === 'viewer') throw createError({ statusCode: 400, statusMessage: 'The owner has to be a member who can approve changes' })

  const { data: doc, error } = await db.from('document').insert({
    org_id: b.orgId, title: b.title, doc_type: b.docType, department_id: dep.id ?? undefined, owner_user_id: owner.user_id,
    status: 'draft', current_version: 0, platform: 'sopee', sync_mode: 'hosted', created_by: who.userId,
    review_interval_months: b.reviewIntervalMonths ?? org?.default_review_months ?? 12, requires_acknowledgment: b.requiresAcknowledgment,
  } as any).select('id, number').single()
  if (error || !doc) {
    console.warn('[documents] create failed', error?.code, error?.message)
    throw createError({ statusCode: 500, statusMessage: 'Could not create the document' })
  }

  let rev: { id: string; ref: string }
  try {
    rev = await insertRevision(b.orgId, {
      kind: 'document', status: 'draft', title: '', document_id: doc.id, section_id: null, base_version: 0,
      before: '', after: b.markdown, sections, rationale: '', proposed_by: who.userId,
    })
  } catch (e) {
    await db.from('document').delete().eq('id', doc.id)
    throw e
  }
  await auditAs(who, b.orgId, 'document.created', { type: 'document', id: doc.id, label: `${doc.number} ${b.title}` }, { origin: b.origin, type: b.docType, department: dep.name })
  return { id: doc.id, number: doc.number, ref: rev.ref }
})
