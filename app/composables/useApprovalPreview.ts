import { explain, type RoutingContext } from '#shared/workflow'

export type PreviewInput = Omit<RoutingContext, 'proposerId' | 'confidence' | 'source'> & Partial<Pick<RoutingContext, 'confidence' | 'source'>>

/**
 * Runs the approval rules in the browser, exactly as the server will when the change is sent,
 * so people see who will be asked before they send it.
 */
export function useApprovalPreview(input: () => PreviewInput | null | undefined) {
  const { members, documents, policy, me } = useSopee()
  const memberById = computed(() => new Map(members.value.map((m) => [m.id, m])))
  const preview = computed(() => {
    const i = input()
    if (!i) return null
    const r = explain(policy.value, { ...i, confidence: i.confidence ?? 1, source: i.source ?? 'person', proposerId: me.value?.id ?? null }, {
      nameOf: (id) => memberById.value.get(id)?.name,
      documentTitle: (id) => documents.value.find((d) => d.id === id)?.title,
      canApprove: new Set(members.value.filter((m) => m.access !== 'viewer').map((m) => m.id)),
      admins: members.value.filter((m) => m.access === 'owner' || m.access === 'admin').map((m) => m.id),
    })
    return { ...r, index: r.rule ? policy.value.rules.indexOf(r.rule) + 1 : 0, reason: r.checks.find((c) => c.status === 'matched')?.reason }
  })
  return { preview, memberById }
}

export type ApprovalPreview = NonNullable<ReturnType<typeof useApprovalPreview>['preview']['value']>
