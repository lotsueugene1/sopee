import { PhBooks, PhChartBar, PhChatCenteredText, PhChatsCircle, PhClock, PhCube, PhGearSix, PhGitPullRequest, PhGraduationCap, PhHouse, PhVideoCamera } from '@phosphor-icons/vue'
import type { Component } from 'vue'

export interface NavChild {
  label: string
  to: string
  /** Settings tab this child opens; matched against `?tab=` */
  tab: string
}

export interface NavEntry {
  label: string
  to: string
  /** Phosphor icon, drawn with the filled weight */
  icon: Component
  /** Library: documents waiting on you (to read, or yours to review); Training: your required training not finished */
  count?: 'decisions' | 'review' | 'meetings' | 'library' | 'training'
  children?: NavChild[]
}

export const PRIMARY_NAV: NavEntry[] = [
  { label: 'Home', to: '/', icon: PhHouse },
  { label: 'Assistant', to: '/assistant', icon: PhChatsCircle },
  { label: 'Meetings', to: '/meetings', icon: PhVideoCamera, count: 'meetings' },
  { label: 'Change requests', to: '/review', icon: PhGitPullRequest, count: 'review' },
  { label: 'Decisions', to: '/decisions', icon: PhChatCenteredText, count: 'decisions' },
  { label: 'Library', to: '/library', icon: PhBooks, count: 'library' },
  { label: 'Training', to: '/training', icon: PhGraduationCap, count: 'training' },
  { label: 'Analytics', to: '/analytics', icon: PhChartBar },
  { label: 'Audit log', to: '/audit', icon: PhClock },
]

export const SETTINGS_TABS: NavChild[] = [
  { label: 'Organization', to: '/settings?tab=organization', tab: 'organization' },
  { label: 'Approval rules', to: '/settings?tab=workflows', tab: 'workflows' },
  { label: 'Decision authority', to: '/settings?tab=authority', tab: 'authority' },
  { label: 'Members', to: '/settings?tab=members', tab: 'members' },
]

export const SECONDARY_NAV: NavEntry[] = [
  { label: 'Integrations', to: '/integrations', icon: PhCube },
  { label: 'Settings', to: '/settings', icon: PhGearSix, children: SETTINGS_TABS },
]
