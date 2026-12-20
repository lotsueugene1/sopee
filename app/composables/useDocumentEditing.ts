import type { ComputedRef } from 'vue'
import type { ChangeType } from '#shared/workflow'
import type { SopDocument, SopSection } from '#shared/types/sopee'

/*
 * Editing a document in place, on its own page. What changed decides how it goes for approval:
 * the text of one section only, and it goes as a change to that section; anything more (several
 * sections, a renamed heading, a section added or removed) and it goes as a new version.
 *
 * A change to one section stays in the browser until it's sent, so others can still change other
 * sections meanwhile. Once an edit becomes a new version it's kept on the server as a draft,
 * saved as you type, so it can be picked up later. First versions are always drafts.
 */

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'
type Part = ReturnType<typeof outline>[number]

/** A heading without its number, Markdown marks or escapes, for matching the editor's sections to the stored ones */
const bare = (h: string) => h.replace(/\\([^\w\s])/g, '$1').replace(/[*_`]/g, '').replace(/^\d+(?:\.\d+)*\.?\s+/, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** The stored section behind each of the editor's sections, or null when they don't line up one to one */
function pairUp(parts: Part[], sections: SopSection[]): SopSection[] | null {
  if (parts.length !== sections.length) return null
  const same = (p: Part, s: SopSection) => (p.level === 0 ? (s.depth ?? 2) === 0 : bare(p.heading) === bare(s.heading))
  return parts.every((p, i) => same(p, sections[i]!)) ? sections : null
}

export interface Changes {
  /** Which of the editor's sections changed, by position */
  parts: number[]
  /** A section was added, removed or moved */
  reshaped: boolean
  /** A changed section's heading changed too */
  renamed: boolean
}
function compare(before: Part[], after: Part[]): Changes {
  if (before.length !== after.length) return { parts: [], reshaped: true, renamed: false }
  const parts: number[] = []
  let renamed = false
  after.forEach((p, i) => {
    const b = before[i]!
    const heading = p.heading !== b.heading || p.level !== b.level
    if (heading || p.body.trim() !== b.body.trim()) parts.push(i)
    if (heading) renamed = true
  })
  return { parts, reshaped: false, renamed }
}

export function useDocumentEditing(doc: ComputedRef<SopDocument | undefined>) {
  const sopee = useSopee()
  const { notify } = useToast()

  const editing = ref(false)
  const loading = ref(false)
  const openError = ref('')
  /** The text as the editor holds it now, and the version it started from as the editor writes it */
  const markdown = ref('')
  const baseline = ref('')
  /** Bumped to start the editor afresh */
  const opened = ref(0)
  /** The section someone chose to change, by position: highlighted while they edit */
  const scope = ref<number | null>(null)
  /** Kept on the server as a draft (a new version, or the first one), rather than only in the browser */
  const onServer = ref(false)

  const draft = computed(() => doc.value?.openDraft ?? null)
  const first = computed(() => doc.value?.status === 'draft')
  const withApprovers = computed(() => !!draft.value && draft.value.status !== 'draft')
  const mine = computed(() => !!draft.value && draft.value.proposedBy?.id === sopee.me.value?.id)
  const canDiscard = computed(() => onServer.value && !!draft.value && (sopee.isAdmin.value || mine.value))

  const form = reactive({ title: '', rationale: '', changeType: '' as ChangeType | '', effectiveOn: null as string | null })

  // ── what changed ──────────────────────────────────────────────────────────────────────────
  const before = computed(() => outline(baseline.value))
  const after = computed(() => outline(markdown.value))
  const changes = computed(() => compare(before.value, after.value))
  const changed = computed(() => changes.value.reshaped || changes.value.parts.length > 0)
  const stored = computed(() => (doc.value ? pairUp(before.value, doc.value.sections) : null))
  const labelOf = (i: number | null) => (i == null ? null : after.value[i]?.heading ?? before.value[i]?.heading ?? null)

  /** The one section this goes for approval as a change to, when it can go as one */
  const asSection = computed(() => {
    const c = changes.value
    if (doc.value?.status !== 'published' || c.reshaped || c.renamed || c.parts.length !== 1 || !stored.value) return null
    // A draft someone else started, or one already with approvers, stays a new version
    if (onServer.value && !(draft.value?.status === 'draft' && mine.value)) return null
    const i = c.parts[0]!
    return { index: i, label: labelOf(i)!, section: stored.value[i]!, after: after.value[i]!.body.trim() }
  })
  const asVersion = computed(() => first.value || (changed.value && !asSection.value))

  // ── who approves ──────────────────────────────────────────────────────────────────────────
  const teams = computed(() => (doc.value?.department ? [doc.value.department.name] : doc.value?.team ? [doc.value.team] : []))
  const { preview } = useApprovalPreview(() => doc.value && editing.value ? {
    documentId: doc.value.id,
    documentOwnerId: doc.value.owner?.id ?? null,
    impactedTeams: teams.value,
    text: [form.title.trim(), form.rationale.trim(), asSection.value?.after ?? markdown.value].filter(Boolean).join('\n').slice(0, 20_000),
    changeType: form.changeType || null,
  } : null)

  const unfilled = computed(() => unfilledHeadings(markdown.value))
  const problems = computed(() => {
    const p: string[] = []
    if (!markdown.value.trim()) p.push('Write the document first.')
    else if (!first.value && !changed.value) p.push('Nothing has changed yet. Edit the document first.')
    if (unfilled.value.length) p.push(`Replace the template guidance under ${unfilled.value.length === 1 ? `“${unfilled.value[0]}”` : `${unfilled.value.length} headings`}.`)
    if (!first.value && form.title.trim().length < 3) p.push('Say what’s changing in a few words.')
    if (!form.changeType) p.push('Choose what kind of change this is.')
    if (!first.value && !form.rationale.trim()) p.push('Say why it’s changing, so approvers have context.')
    if (preview.value && !preview.value.stages.length) p.push('Nobody can approve this under the current rules.')
    return p
  })

  // ── saving a draft as you type ────────────────────────────────────────────────────────────
  const saveState = ref<SaveState>('saved')
  const saveError = ref('')
  let ready = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let inflight: Promise<void> | null = null

  watch([markdown, form], () => {
    if (!ready || !editing.value || !onServer.value) return
    saveState.value = 'dirty'
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void save(), 1500)
  }, { deep: true })

  async function save(): Promise<void> {
    if (timer) clearTimeout(timer)
    timer = null
    if (inflight) await inflight
    if (!onServer.value || (saveState.value !== 'dirty' && saveState.value !== 'error')) return
    saveState.value = 'saving'
    const snapshot = JSON.stringify([markdown.value, form])
    inflight = (async () => {
      const r = await sopee.saveDocumentDraft(doc.value!.id, {
        markdown: markdown.value, title: form.title.trim(), rationale: form.rationale.trim(), changeType: form.changeType || null, effectiveOn: form.effectiveOn,
      })
      if (r.error) {
        saveState.value = 'error'
        saveError.value = r.error
      } else {
        // Typing during the save leaves it dirty, and the watcher has already scheduled the next one
        saveState.value = JSON.stringify([markdown.value, form]) === snapshot ? 'saved' : 'dirty'
        saveError.value = ''
      }
    })()
    await inflight
    inflight = null
  }

  /** Becoming a new version: from here on the edit is kept as a draft on the server */
  let opening: Promise<boolean> | null = null
  function keepOnServer(): Promise<boolean> {
    if (onServer.value) return Promise.resolve(true)
    opening ??= (async () => {
      const r = await sopee.openDocumentDraft(doc.value!.id)
      if (r.error) {
        actionError.value = r.error
        return false
      }
      if (!r.data?.created && !mine.value) {
        actionError.value = `${draft.value?.proposedBy?.name ?? 'Someone else'} started a new version (${r.data?.ref}) while you were editing. Copy your edits, then add them to theirs.`
        return false
      }
      onServer.value = true
      saveState.value = 'dirty'
      await save()
      return true
    })().finally(() => (opening = null))
    return opening
  }
  watch(asVersion, (v) => {
    if (v && changed.value && editing.value && ready && !onServer.value) void keepOnServer()
  })

  // ── starting and stopping ─────────────────────────────────────────────────────────────────
  async function start(at: number | null = null) {
    const d = doc.value
    if (!d) return
    if (editing.value) {
      if (at != null) scope.value = at
      return
    }
    Object.assign(form, { title: '', rationale: '', changeType: '', effectiveOn: null })
    actionError.value = openError.value = ''
    tried.value = false
    ready = false
    editing.value = true
    loading.value = true
    scope.value = at
    try {
      // Tiptap is large: it loads the first time someone edits, not for every reader
      const { asEditorWrites } = await import('~/utils/document-schema')
      if (!draft.value && first.value) {
        const r = await sopee.openDocumentDraft(d.id)
        if (r.error) return void (openError.value = r.error)
      } else if (draft.value) {
        // Autosave doesn't reload the workspace, so fetch the draft as it was last saved
        await sopee.refresh()
      }
      const dr = draft.value
      if (dr) {
        onServer.value = true
        baseline.value = asEditorWrites(dr.before)
        markdown.value = asEditorWrites(dr.after)
        Object.assign(form, { title: dr.title, rationale: dr.summary, changeType: dr.changeType ?? '', effectiveOn: dr.effectiveOn ?? null })
      } else {
        onServer.value = false
        const r = await sopee.versionMarkdown(d.id, d.version)
        if (r.error) return void (openError.value = r.error)
        baseline.value = markdown.value = asEditorWrites(r.markdown)
      }
      // The stored sections and the editor's can differ (a heading level the editor doesn't keep): find the chosen one by its heading
      if (at != null && !stored.value) {
        const s = d.sections[at]
        const j = s ? before.value.findIndex((p) => ((s.depth ?? 2) === 0 ? p.level === 0 : bare(p.heading) === bare(s.heading))) : -1
        scope.value = j >= 0 ? j : null
      }
      opened.value++
      saveState.value = 'saved'
      // Let the autosave watcher see the loaded values first, so opening isn't an edit
      await nextTick()
      ready = true
    } finally {
      loading.value = false
    }
  }

  function stop() {
    if (timer) clearTimeout(timer)
    timer = null
    ready = false
    editing.value = false
    onServer.value = false
    scope.value = null
    markdown.value = baseline.value = ''
    saveState.value = 'saved'
  }

  /** Leaves editing. A draft on the server is saved first and stays, to pick up later. */
  async function close() {
    if (onServer.value) {
      await save()
      if (saveState.value === 'error') return
    }
    stop()
  }

  async function discard() {
    const d = doc.value!
    if (timer) clearTimeout(timer)
    saveState.value = 'saved'
    const r = await sopee.discardDocumentDraft(d.id)
    if (r.error) return void (actionError.value = r.error)
    stop()
    notify(r.data?.deletedDocument ? 'Draft document deleted' : 'Draft discarded')
    if (r.data?.deletedDocument) await navigateTo('/library')
  }

  // ── sending ───────────────────────────────────────────────────────────────────────────────
  const tried = ref(false)
  const sending = ref(false)
  const actionError = ref('')

  async function send() {
    tried.value = true
    actionError.value = ''
    if (sending.value) return
    // Already with approvers: edits save as you type, so finishing only needs the last one saved
    if (withApprovers.value) {
      await save()
      if (saveState.value === 'error') return void (actionError.value = saveError.value)
      const at = draft.value?.ref
      stop()
      await sopee.refresh()
      return navigateTo(`/review/${at}`)
    }
    if (problems.value.length) return
    sending.value = true
    try {
      const d = doc.value!
      const one = asSection.value
      if (one) {
        let r: { ref: string; stages: { label: string }[] }
        try {
          r = await api<{ ref: string; stages: { label: string }[] }>('/api/revisions', {
            orgId: sopee.orgId.value, sectionId: one.section.id, title: form.title.trim(), rationale: form.rationale.trim(), after: one.after, expectBefore: one.section.body,
            teams: teams.value, changeType: form.changeType, effectiveOn: form.effectiveOn,
          })
        } catch (e) {
          return void (actionError.value = apiError(e, 'Could not send the change. Try again.'))
        }
        // A draft that was only holding this edit isn't needed any more
        if (onServer.value) {
          if (timer) clearTimeout(timer)
          await sopee.discardDocumentDraft(d.id)
        }
        stop()
        await sopee.refresh()
        notify(`${r.ref} sent. Waiting on ${r.stages[0]?.label ?? 'approvers'}`)
        return navigateTo(`/review/${r.ref}`)
      }
      if (!(await keepOnServer())) return
      await save()
      if (saveState.value === 'error') return void (actionError.value = saveError.value)
      const r = await sopee.submitDocumentDraft(d.id)
      if (r.error) return void (actionError.value = r.error)
      stop()
      notify(`${r.data?.ref} sent for approval`)
      return navigateTo(`/review/${r.data?.ref}`)
    } finally {
      sending.value = false
    }
  }

  // ── leaving with edits ────────────────────────────────────────────────────────────────────
  const unsent = computed(() => editing.value && (onServer.value ? saveState.value !== 'saved' : changed.value))
  function beforeUnload(e: BeforeUnloadEvent) {
    if (!unsent.value) return
    if (onServer.value) void save()
    e.preventDefault()
  }
  onMounted(() => window.addEventListener('beforeunload', beforeUnload))
  onBeforeUnmount(() => {
    window.removeEventListener('beforeunload', beforeUnload)
    if (timer) clearTimeout(timer)
  })
  onBeforeRouteLeave(async () => {
    if (!editing.value) return true
    if (onServer.value) {
      await save()
      return saveState.value !== 'error' || window.confirm('Your latest edits could not be saved. Leave anyway?')
    }
    return !changed.value || window.confirm('Leave without sending? Your edits will be lost.')
  })

  return {
    editing, loading, openError, markdown, opened, scope, onServer, draft, first, withApprovers, canDiscard, form,
    changes, changed, asSection, asVersion, labelOf, preview, unfilled, problems, saveState, saveError, tried, sending, actionError,
    start, close, stop, discard, send,
  }
}
