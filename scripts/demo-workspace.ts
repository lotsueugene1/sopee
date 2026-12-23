// The demo workspace's people and decision authority rules, shared by the seed (scripts/seed-demo.ts)
// and the detection eval (eval/), so the eval scores against the rules the demo runs.
import type { AuthorityRule } from '../shared/authority.ts'

type Fixtures = ReturnType<typeof import('../app/fixtures/index.ts').fixturesAt>
export type MemberRole = 'owner' | 'admin' | 'approver' | 'viewer'
export interface DemoPerson { name: string; title: string; team: string; role: MemberRole }

/** Everyone in the demo workspace, by key. `me` is the workspace owner (the demo account). */
export function demoPeople(fx: Fixtures): Record<string, DemoPerson> {
  return {
    me: { name: fx.currentUser.name, title: fx.currentUser.role!, team: 'Operations', role: 'owner' },
    linda: { name: fx.people.linda.name, title: fx.people.linda.role!, team: 'Operations', role: 'admin' },
    james: { name: fx.people.james.name, title: fx.people.james.role!, team: 'Operations', role: 'admin' },
    sarah: { name: fx.people.sarah.name, title: fx.people.sarah.role!, team: 'Support', role: 'approver' },
    michael: { name: fx.people.michael.name, title: fx.people.michael.role!, team: 'Operations', role: 'approver' },
    priya: { name: fx.people.priya.name, title: fx.people.priya.role!, team: 'Finance', role: 'approver' },
    daniel: { name: fx.people.daniel.name, title: fx.people.daniel.role!, team: 'Legal', role: 'approver' },
    aisha: { name: fx.people.aisha.name, title: fx.people.aisha.role!, team: 'People', role: 'approver' },
    tom: { name: fx.people.tom.name, title: fx.people.tom.role!, team: 'Engineering', role: 'approver' },
  }
}

/** The workspace's teams: one per team the SOPs belong to, plus Operations. */
export function demoTeams(fx: Fixtures): string[] {
  return [...new Set([...fx.documents.map((d) => d.tags[0] || 'Operations'), 'Operations'])]
}

/** Who may decide what in the demo workspace, given each person's user id by key. Michael Osei matches none of them. */
export function demoAuthority(u: Record<string, string>): AuthorityRule[] {
  return [
    { id: 'owners', who: { people: [], titles: [], teams: [], roles: ['owner'] }, scope: { teams: [], changeTypes: [] }, note: 'The workspace owner can decide any change.' },
    { id: 'head-of-ops', who: { people: [u.james!], titles: [], teams: [], roles: [] }, scope: { teams: [], changeTypes: [] }, note: 'Head of Operations: decides any change, for any team.' },
    { id: 'operations-manager', who: { people: [u.linda!], titles: [], teams: [], roles: [] }, scope: { teams: ['Operations'], changeTypes: [] }, note: 'Runs day-to-day Operations.' },
    { id: 'support-lead', who: { people: [], titles: ['Support Lead'], teams: [], roles: [] }, scope: { teams: ['Support'], changeTypes: ['procedure', 'contact', 'wording'] }, note: 'Runs the support process; policy changes go to the Head of Operations.' },
    { id: 'finance', who: { people: [u.priya!], titles: [], teams: [], roles: [] }, scope: { teams: ['Finance'], changeTypes: [] } },
    { id: 'legal', who: { people: [u.daniel!], titles: [], teams: [], roles: [] }, scope: { teams: ['Legal'], changeTypes: [] } },
    { id: 'sre', who: { people: [], titles: ['SRE Lead'], teams: [], roles: [] }, scope: { teams: ['Engineering', 'Security'], changeTypes: [] }, note: 'Runs Engineering and Security.' },
    { id: 'admins-wording', who: { people: [], titles: [], teams: [], roles: ['admin'] }, scope: { teams: [], changeTypes: ['wording'] }, note: 'Admins can fix wording anywhere.' },
  ]
}
