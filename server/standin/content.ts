/* What the stand-ins hold: a few SOPs as they'd sit in Google Docs and in Notion. */

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

export const GOOGLE_ACCOUNT = { emailAddress: 'ops.lead@example.com', displayName: 'Ops Lead' }

export const GOOGLE_DOCS = [
  {
    id: '1WhRcvStandInDoc000001', name: 'Warehouse Receiving Procedure', modifiedTime: hoursAgo(5),
    markdown: `# Purpose

Every inbound delivery is checked, recorded and put away the same day, so stock counts stay right.

# Scope

All deliveries to the Kansas City and Reno warehouses.

# Procedure

1. Check the carrier's paperwork against the purchase order before signing.
2. Count every carton and note damage on the delivery receipt.
3. Scan each pallet into the warehouse system within **two hours** of arrival.
4. Put stock away by the end of the shift.

![][image1]

# Discrepancies

Short or damaged deliveries go to the purchasing team by email the same day, with photos.

[image1]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==>
`,
  },
  {
    id: '1CustEscStandInDoc0002', name: 'Customer Escalation Policy', modifiedTime: hoursAgo(30),
    markdown: `# When to escalate

Escalate a ticket when a customer asks for a manager, threatens to leave, or has waited more than 48 hours.

# Who handles it

- Tier 2 support takes escalations during business hours.
- The on-call support lead takes them on weekends.

# Response time

Escalated customers hear back within **4 business hours**.
`,
  },
  {
    id: '1ItAccessStandInDoc003', name: 'IT Access Requests', modifiedTime: hoursAgo(80),
    markdown: `# Requesting access

Ask for access to any system through the IT help desk form. Your manager approves it.

# Removing access

IT removes a leaver's access on their last day.
`,
  },
]

const t = (plain_text: string, annotations: Record<string, boolean> = {}, href: string | null = null) => ({ type: 'text', plain_text, href, annotations })
let n = 0
const block = (type: string, value: Record<string, unknown>, children?: unknown[]) => ({
  object: 'block', id: `b0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, type, has_children: !!children?.length, [type]: value, ...(children ? { _children: children } : {}),
})

export const NOTION_WORKSPACE = { id: 'standin-notion-workspace', name: 'Demo Notion' }

export const NOTION_PAGES = [
  {
    id: '5e3f1a2b-0000-4000-8000-000000000001', title: 'Returns & Exchanges Playbook', last_edited_time: hoursAgo(3),
    blocks: [
      block('heading_1', { rich_text: [t('Purpose')] }),
      block('paragraph', { rich_text: [t('How store and online teams handle returns, so every customer gets the same answer.')] }),
      block('heading_1', { rich_text: [t('Eligibility')] }),
      block('bulleted_list_item', { rich_text: [t('Items can be returned within '), t('30 days', { bold: true }), t(' of purchase.')] }, [
        block('bulleted_list_item', { rich_text: [t('Sale items: 14 days.')] }),
      ]),
      block('bulleted_list_item', { rich_text: [t('A receipt or order number is required.')] }),
      block('heading_2', { rich_text: [t('Refund methods')] }),
      block('table', { table_width: 2, has_column_header: true, has_row_header: false }, [
        block('table_row', { cells: [[t('Paid with')], [t('Refunded to')]] }),
        block('table_row', { cells: [[t('Card')], [t('The same card')]] }),
        block('table_row', { cells: [[t('Gift card')], [t('A new gift card')]] }),
      ]),
      block('heading_1', { rich_text: [t('Steps')] }),
      block('to_do', { rich_text: [t('Check the item is unused and in its packaging')], checked: false }),
      block('to_do', { rich_text: [t('Issue the refund in the point-of-sale system')], checked: false }),
      block('callout', { rich_text: [t('Refunds over $500 need a manager’s approval.')], icon: { type: 'emoji', emoji: '⚠️' } }),
      block('image', { type: 'external', external: { url: 'https://example.com/returns-desk.png' } }),
      block('child_page', { title: 'Old returns notes' }),
    ],
  },
  {
    id: '5e3f1a2b-0000-4000-8000-000000000002', title: 'New Hire IT Setup', last_edited_time: hoursAgo(50),
    blocks: [
      block('heading_1', { rich_text: [t('Before day one')] }),
      block('numbered_list_item', { rich_text: [t('Order the laptop two weeks ahead.')] }),
      block('numbered_list_item', { rich_text: [t('Create the email account and add it to the team groups.')] }),
      block('heading_1', { rich_text: [t('On day one')] }),
      block('toggle', { rich_text: [t('Accounts to set up')] }, [
        block('bulleted_list_item', { rich_text: [t('Single sign-on, with two-step sign-in')] }),
        block('bulleted_list_item', { rich_text: [t('The help desk portal')] }),
      ]),
      block('paragraph', { rich_text: [t('Questions go to '), t('#it-help', { code: true }), t(' in Slack.')] }),
    ],
  },
]
