/*
 * The services Sopee connects to, in one place for the Integrations page and the server's
 * OAuth routes. `env` lists the deployment variables a provider needs before anyone can
 * connect it; the server reports which are missing, never their values.
 */
export type IntegrationProvider = 'slack' | 'notetaker'
export type IntegrationGroup = 'conversations' | 'sops'

export interface ProviderInfo {
  id: IntegrationProvider
  name: string
  group: IntegrationGroup
  /** Brand logo key, or null for Sopee's own meeting notetaker */
  logo: 'slack' | null
  summary: string
  reads: string[]
  writes: string[]
  /** built_in: run by this Sopee deployment (the notetaker); a workspace admin just switches it on */
  auth: 'oauth' | 'built_in'
  /** Deployment variables. The notetaker's depend on its recording provider, so the server asks that instead */
  env: string[]
  /** Where an admin registers the app and pastes the callback URL */
  consoleUrl?: string
  consoleName?: string
}

export const GROUPS: { id: IntegrationGroup; label: string; hint: string }[] = [
  { id: 'conversations', label: 'Conversations', hint: 'Where decisions are made. Sopee reads only the channels and meetings you choose.' },
  { id: 'sops', label: 'SOPs you already have', hint: 'Bring them into the library, where approved changes are published as new versions.' },
]

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'slack', name: 'Slack', group: 'conversations', logo: 'slack', auth: 'oauth',
    summary: 'Reads messages in the channels you switch on and spots decisions that change a procedure.',
    reads: ['Messages in channels you switch on', 'Channel names', 'Member names and emails, to credit decisions'],
    writes: ['Nothing'],
    env: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'], consoleUrl: 'https://api.slack.com/apps', consoleName: 'Slack API: Your Apps',
  },
  {
    id: 'notetaker', name: 'Meeting notetaker', group: 'conversations', logo: null, auth: 'built_in',
    summary: 'A bot that joins Zoom, Google Meet and Teams calls when you paste a link, says it is recording, and transcribes.',
    reads: ['Audio and transcript of meetings you send it to', 'The meeting chat, so anyone can type “stop recording”'],
    writes: ['A message in the meeting chat saying it is recording and how to stop it'],
    env: [],
  },
]

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id)
export const isProvider = (id: string): id is IntegrationProvider => PROVIDERS.some((p) => p.id === id)
