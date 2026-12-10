// Generates app/components/brand/logos.generated.ts from each vendor's own published brand mark.
//   node scripts/build-brand-logos.mjs
// Every file in scripts/brand-assets/ is the vendor's file, unmodified; SOURCES records where it
// came from. Nothing here is redrawn or traced. Trademarks belong to their owners; Sopee shows
// them only to identify the service an integration connects to (see brand-assets/SOURCES.md).
import { readFileSync, writeFileSync } from 'node:fs'

const GSTATIC = 'https://www.gstatic.com/images/branding/productlogos'
const SOURCES = {
  slack: { file: 'slack.svg', source: 'https://a.slack-edge.com/1f40066/marketing/img/nav/logo.svg (slack.com)' },
  teams: { file: 'teams.svg', source: 'Microsoft Teams 2025 icon, microsoft.com/microsoft-365 via commons.wikimedia.org/wiki/File:Microsoft_Office_Teams_(2025–present).svg' },
  notion: { file: 'notion.svg', source: 'https://www.notion.com/front-static/shared/logos/block-sticker.svg (notion.com)' },
  confluence: { file: 'confluence.svg', source: '@atlaskit/logo 23.3.3, confluence/icon (Atlassian, Apache-2.0)' },
  google_drive: { file: 'google-drive.svg', source: `${GSTATIC}/drive_2026/v2/web/192px.svg` },
  google_meet: { file: 'google-meet.svg', source: `${GSTATIC}/meet_2026/v2/web/192px.svg` },
  google_calendar: { file: 'google-calendar.svg', source: `${GSTATIC}/calendar_2026/v2/web/192px.svg` },
  google_docs: { file: 'google-docs.svg', source: `${GSTATIC}/docs_2026/v2/web/192px.svg` },
  // Zoom publishes its "zm" app icon only as a raster; this is the 128px frame of its own favicon.
  zoom: { file: 'zoom.png', source: 'https://developers.zoom.us/favicon.ico, 128px frame (zoom.us)' },
  sharepoint: { file: 'sharepoint.svg', source: 'Microsoft SharePoint 2025 icon, microsoft.com/microsoft-365 via commons.wikimedia.org/wiki/File:Microsoft_Office_SharePoint_(2025–present).svg' },
  word: { file: 'word.svg', source: 'Microsoft Word 2025 icon, microsoft.com/microsoft-365 via commons.wikimedia.org/wiki/File:Microsoft_Office_Word_(2025–present).svg' },
}

const UNSAFE = /<script|<foreignObject|<image|javascript:|\son[a-z]+\s*=|(?:xlink:)?href\s*=\s*"(?!#)/i
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Rewrites every id (and its references) to __ID{n}__ so each rendered instance can make them unique. */
function placeholderIds(body) {
  const ids = [...new Set([...body.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))]
  ids.forEach((id, n) => {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    body = body
      .replace(new RegExp(`\\bid="${esc}"`, 'g'), `id="__ID${n}__"`)
      .replace(new RegExp(`url\\(#${esc}\\)`, 'g'), `url(#__ID${n}__)`)
      .replace(new RegExp(`href="#${esc}"`, 'g'), `href="#__ID${n}__"`)
  })
  return body
}

function fromSvgFile(svg) {
  if (UNSAFE.test(svg)) throw new Error('unsafe SVG content')
  svg = svg.replace(/<\?xml[^>]*\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<title>[\s\S]*?<\/title>/g, '').replace(/<metadata>[\s\S]*?<\/metadata>/g, '')
  // Inline <style> class rules (they would otherwise apply to the whole page).
  const rules = {}
  svg = svg.replace(/<style[^>]*>([\s\S]*?)<\/style>/g, (_, css) => {
    for (const [, cls, decl] of css.matchAll(/\.([\w-]+)\s*\{([^}]*)\}/g)) rules[cls] = decl.trim()
    return ''
  })
  svg = svg.replace(/class="([\w-]+)"/g, (m, cls) => {
    const fill = /fill:\s*([^;]+)/.exec(rules[cls] ?? '')
    return fill ? `fill="${fill[1].trim()}"` : ''
  })
  const root = /<svg\b([^>]*)>([\s\S]*)<\/svg>/.exec(svg)
  if (!root) throw new Error('no <svg> root')
  const attr = (name) => new RegExp(`\\s${name}="([^"]+)"`).exec(root[1])?.[1]
  // Some vendor files size themselves with width/height only; their user space is then 0 0 w h.
  const viewBox = attr('viewBox') ?? (attr('width') && attr('height') ? `0 0 ${parseFloat(attr('width'))} ${parseFloat(attr('height'))}` : undefined)
  if (!viewBox) throw new Error('no viewBox')
  const body = root[2].replace(/\s(?:id="Layer_[^"]*"|xml:space="[^"]*")/g, '').replace(/>\s+</g, '><').trim()
  return { viewBox, body }
}

/** A vendor raster, embedded as-is (the bytes are checked to be a PNG, so the data URL can't carry anything else). */
function fromPngFile(buf) {
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) throw new Error('not a PNG')
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  return { viewBox: `0 0 ${width} ${height}`, body: `<image width="${width}" height="${height}" href="data:image/png;base64,${buf.toString('base64')}"/>` }
}

const out = {}
for (const [key, { file, source }] of Object.entries(SOURCES)) {
  const bytes = readFileSync(new URL(`./brand-assets/${file}`, import.meta.url))
  const { viewBox, body } = file.endsWith('.png') ? fromPngFile(bytes) : fromSvgFile(bytes.toString('utf8'))
  out[key] = { viewBox, body: placeholderIds(body), source }
}

const lines = Object.entries(out).map(([k, v]) => `  // ${v.source}\n  ${k}: { viewBox: ${JSON.stringify(v.viewBox)}, body: ${JSON.stringify(v.body)} },`)
writeFileSync(
  new URL('../app/components/brand/logos.generated.ts', import.meta.url),
  `// Generated by scripts/build-brand-logos.mjs from the vendors' own files. Do not edit by hand.\n// Trademarks belong to their owners; shown only to identify the service an integration connects to.\n// zoom embeds a PNG data URL: a Content-Security-Policy, if one is added, needs img-src data:.\n\nexport const LOGOS = {\n${lines.join('\n')}\n} as const satisfies Record<string, { viewBox: string; body: string }>\n\nexport type LogoName = keyof typeof LOGOS\n`,
)
console.log('wrote', Object.keys(out).length, 'logos')
