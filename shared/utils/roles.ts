import type { MemberRole } from '#shared/types/sopee'

/** Each access level as the app names it */
export const ACCESS_LABEL: Record<MemberRole, string> = { owner: 'Owner', admin: 'Admin', approver: 'Approver', viewer: 'Viewer' }
