import { UNCONTROLLED, controlRows, type ControlledCopy } from './controlled-copy'

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, '<br>')

/** A controlled copy as Markdown: the control table, the text as written, then the revision history. */
export function toMarkdown(c: ControlledCopy): string {
  return [
    `# ${c.title}`,
    '| | |\n|---|---|\n' + controlRows(c).map(([k, v]) => `| **${k}** | ${cell(v)} |`).join('\n'),
    `> ${UNCONTROLLED} Controlled copy: ${c.url}`,
    c.markdown.trim(),
    '## Revision history',
    '| Version | Effective | Change | Signed |\n|---|---|---|---|\n' + c.history.map((h) => `| ${cell(h.label)} | ${cell(h.effectiveOn)} | ${cell(h.summary)} | ${cell(h.signatures)} |`).join('\n'),
  ].join('\n\n') + '\n'
}
