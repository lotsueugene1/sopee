import { Marked, type Tokens } from 'marked'

/*
 * Documents are written by members, so their Markdown is rendered with raw HTML escaped, only
 * http(s), mailto and in-page links, and images only from https. GitHub-style tables, task lists
 * and strikethrough render; "> [!NOTE]" style alerts render as callouts.
 */
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const safeHref = (href: string) => /^(https?:|mailto:|#|\/(?!\/))/i.test(href.trim())

const ALERTS: Record<string, string> = { NOTE: 'Note', TIP: 'Tip', IMPORTANT: 'Important', WARNING: 'Warning', CAUTION: 'Caution' }

const md = new Marked({ gfm: true, breaks: false })
md.use({
  renderer: {
    html: (t: Tokens.HTML | Tokens.Tag) => escape(t.text),
    link(this: any, t: Tokens.Link) {
      const text = this.parser.parseInline(t.tokens)
      if (!safeHref(t.href)) return text
      const external = /^https?:/i.test(t.href)
      return `<a href="${escape(t.href)}"${t.title ? ` title="${escape(t.title)}"` : ''}${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${text}</a>`
    },
    image: (t: Tokens.Image) => (/^https:\/\//i.test(t.href) ? `<img src="${escape(t.href)}" alt="${escape(t.text)}" loading="lazy">` : `<span class="sp-md-missing">[Image: ${escape(t.text || 'not shown')}]</span>`),
    blockquote(this: any, t: Tokens.Blockquote) {
      const body = this.parser.parse(t.tokens) as string
      const alert = /^<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/.exec(body)
      if (!alert) return `<blockquote>${body}</blockquote>`
      return `<div class="sp-callout" data-kind="${alert[1]!.toLowerCase()}"><p class="sp-callout-title">${ALERTS[alert[1]!]}</p>${body.replace(alert[0], '<p>').replace(/<p>\s*<\/p>/, '')}</div>`
    },
    checkbox: ({ checked }: Tokens.Checkbox) => `<input type="checkbox" disabled${checked ? ' checked' : ''} aria-label="${checked ? 'Done' : 'Not done'}"> `,
  },
})

export function renderMarkdown(source: string): string {
  return md.parse(source, { async: false }) as string
}
