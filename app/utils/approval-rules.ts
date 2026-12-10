import type { ApprovalRule, ChangeSource, ChangeType } from '#shared/workflow'
import { SOURCES } from '#shared/workflow'

const TYPE_PLURAL: Record<ChangeType, string> = { policy: 'Policy changes', procedure: 'Process changes', contact: 'Contact and tool changes', wording: 'Wording changes' }

/** The name a rule gets when it's left blank, from its first condition: "Finance changes". */
export function suggestedRuleName(r: ApprovalRule, documentTitle: (id: string) => string | undefined): string {
  const c = r.conditions[0]
  if (!c?.values.length) return ''
  const list = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs[0]} and ${xs.length - 1} more`)
  if (c.field === 'team') return `${list(c.values)} changes`
  if (c.field === 'document') return `Changes to ${list(c.values.map((v) => documentTitle(v) ?? 'a deleted SOP'))}`
  if (c.field === 'keyword') return `Mentions ${list(c.values.map((v) => `“${v}”`))}`
  if (c.field === 'source') return `From ${list(c.values.map((v) => SOURCES[v as ChangeSource] ?? v))}`
  if (c.field === 'change_type') return list(c.values.map((v) => TYPE_PLURAL[v as ChangeType] ?? v))
  return 'Needs a closer look'
}
