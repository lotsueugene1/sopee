/*
 * The services Sopee connects to, in one place for the Integrations page and the server's
 * OAuth routes. `env` lists the deployment variables a provider needs before anyone can
 * connect it; the server reports which are missing, never their values.
 */
export type IntegrationProvider = 'slack' | 'teams' | 'notetaker' | 'google_docs' | 'notion' | 'confluence' | 'sharepoint' | 'google_calendar'
export type IntegrationGroup = 'conversations' | 'sops' | 'calendars'

export interface ProviderInfo {
  id: IntegrationProvider
  name: string
  group: IntegrationGroup
  /** Brand logo key, or null for Sopee's own meeting notetaker */
  logo: 'slack' | 'teams' | 'notion' | 'confluence' | 'google_docs' | 'sharepoint' | 'google_calendar' | null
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
  { id: 'sops', label: 'SOP sources', hint: 'Where your procedures live. Approved changes are written back to the original.' },
  { id: 'calendars', label: 'Calendars', hint: 'Lets the notetaker find meeting links and attendees for recap emails.' },
]

export const PROVIDERS: ProviderInfo[] = [
  {
    id: 'slack', name: 'Slack', group: 'conversations', logo: 'slack', auth: 'oauth',
    summary: 'Reads messages in the channels you switch on and spots decisions that change a procedure.',
    reads: ['Messages in channels you switch on', 'Channel names', 'Member names and emails, to credit decisions'],
    writes: ['Nothing. Sopee never posts unless you turn on notifications later'],
    env: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'], consoleUrl: 'https://api.slack.com/apps', consoleName: 'Slack API: Your Apps',
  },
  {
    id: 'teams', name: 'Microsoft Teams', group: 'conversations', logo: 'teams', auth: 'oauth',
    summary: 'Reads channel messages through Microsoft Graph in the channels you switch on.',
    reads: ['Messages in channels you switch on', 'Team and channel names'],
    writes: ['Nothing'],
    env: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'], consoleUrl: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps', consoleName: 'Microsoft Entra: App registrations',
  },
  {
    id: 'notetaker', name: 'Meeting notetaker', group: 'conversations', logo: null, auth: 'built_in',
    summary: 'A bot that joins Zoom, Google Meet and Teams calls when you paste a link, says it is recording, and transcribes.',
    reads: ['Audio and transcript of meetings you send it to', 'The meeting chat, so anyone can type “stop recording”'],
    writes: ['A message in the meeting chat saying it is recording and how to stop it'],
    env: [],
  },
  {
    id: 'google_docs', name: 'Google Docs', group: 'sops', logo: 'google_docs', auth: 'oauth',
    summary: 'Imports SOPs you pick from Google Drive and writes approved changes back into the same document.',
    reads: ['Documents you choose to import'],
    writes: ['The changed section of an imported document, after approval'],
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], consoleUrl: 'https://console.cloud.google.com/apis/credentials', consoleName: 'Google Cloud: Credentials',
  },
  {
    id: 'notion', name: 'Notion', group: 'sops', logo: 'notion', auth: 'oauth',
    summary: 'Imports pages you share with Sopee and updates the changed blocks after approval.',
    reads: ['Pages you share with the Sopee integration'],
    writes: ['The changed blocks of an imported page, after approval'],
    env: ['NOTION_CLIENT_ID', 'NOTION_CLIENT_SECRET'], consoleUrl: 'https://www.notion.so/profile/integrations', consoleName: 'Notion: My integrations',
  },
  {
    id: 'confluence', name: 'Confluence', group: 'sops', logo: 'confluence', auth: 'oauth',
    summary: 'Imports pages from the spaces you choose and publishes approved changes as a new page version.',
    reads: ['Pages in spaces you choose'],
    writes: ['A new version of an imported page, after approval'],
    env: ['ATLASSIAN_CLIENT_ID', 'ATLASSIAN_CLIENT_SECRET'], consoleUrl: 'https://developer.atlassian.com/console/myapps/', consoleName: 'Atlassian developer console',
  },
  {
    id: 'sharepoint', name: 'SharePoint and Word', group: 'sops', logo: 'sharepoint', auth: 'oauth',
    summary: 'Imports Word documents from SharePoint or OneDrive and saves approved changes as a new file version.',
    reads: ['Word documents you choose to import'],
    writes: ['A new version of an imported document, after approval'],
    env: ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'], consoleUrl: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps', consoleName: 'Microsoft Entra: App registrations',
  },
  {
    id: 'google_calendar', name: 'Google Calendar', group: 'calendars', logo: 'google_calendar', auth: 'oauth',
    summary: 'Finds meeting links and attendee emails so the notetaker can join and send recaps to the right people.',
    reads: ['Your upcoming events: title, time, meeting link and attendees'],
    writes: ['Nothing'],
    env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'], consoleUrl: 'https://console.cloud.google.com/apis/credentials', consoleName: 'Google Cloud: Credentials',
  },
]

export const providerById = (id: string) => PROVIDERS.find((p) => p.id === id)
export const isProvider = (id: string): id is IntegrationProvider => PROVIDERS.some((p) => p.id === id)
