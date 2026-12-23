/**
 * Demo visitors' guest accounts (server/utils/demo-copies.ts) use a domain that can never receive
 * mail, so Sopee never emails one, and the app can tell a visitor from someone who signed up.
 */
export const DEMO_GUEST_DOMAIN = 'visitors.sopee.invalid'

export const isDemoGuestEmail = (email: string | null | undefined) => !!email && email.trim().toLowerCase().endsWith(`@${DEMO_GUEST_DOMAIN}`)

/**
 * A meeting a demo visitor can add in one click, to watch the whole loop: Michael Osei, who runs
 * fulfilment, settles a refund rule for the Support team. The demo's decision authority rules don't
 * let him decide Support policy, so Sopee holds it until someone who may confirms it. Nothing in the
 * demo workspace decides this already, so it is always a new decision.
 */
export const DEMO_SAMPLE_TRANSCRIPT = {
  title: 'Returns huddle',
  text: [
    'Sarah Kim: Refunds for orders damaged in shipping are piling up. Agents wait for the customer to send a photo before they approve, and that adds two days.',
    'Michael Osei: The carrier already sends us a damage report for every one of those, so the photo tells us nothing new.',
    'Sarah Kim: So what should agents do instead?',
    'Michael Osei: Decision: starting Monday, agents approve refunds for items damaged in shipping up to $100 without asking for a photo. Anything over $100 still needs one.',
    'Sarah Kim: Understood. I will tell the team at standup tomorrow.',
  ].join('\n'),
}
