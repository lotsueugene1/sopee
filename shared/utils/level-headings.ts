/**
 * Markdown from elsewhere, with its headings at Sopee's levels, as Word imports have: the highest
 * section heading becomes ## (a section), the next ### and so on. One leading # is the document's
 * title and comes out of the text. Headings inside code blocks are left alone.
 */
export function levelHeadings(source: string): { markdown: string; title: string | null } {
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const heads: { i: number; level: number; text: string }[] = []
  let fenced = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const m = fenced ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (m) heads.push({ i, level: m[1]!.length, text: m[2]! })
  })
  const first = lines.findIndex((l) => l.trim())
  const titleFirst = heads.filter((h) => h.level === 1).length === 1 && heads[0]?.level === 1 && heads[0].i === first
  const sections = titleFirst ? heads.slice(1) : heads
  const top = sections.length ? Math.min(...sections.map((h) => h.level)) : 2
  for (const h of sections) lines[h.i] = `${'#'.repeat(Math.min(6, Math.max(2, h.level - top + 2)))} ${h.text}`
  if (titleFirst) lines.splice(heads[0]!.i, 1)
  return { markdown: lines.join('\n').replace(/^\n+/, ''), title: titleFirst ? heads[0]!.text : null }
}
