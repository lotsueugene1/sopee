// Renders the notetaker's camera images (what people see in its video tile) to
// server/assets/notetaker/*.jpg. Uses the running dev server for the app's fonts:
//   node scripts/notetaker-tiles.mjs [http://localhost:3000]
// Recall's guidance: JPEG, 16:9, made large then downscaled to 1280x720, bold text >= 50px,
// solid colours, important content inside the central safe zone.
import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:3000'
const out = new URL('../server/assets/notetaker/', import.meta.url).pathname

const tile = ({ dot, status, line1, line2 }) => `
<div style="position:fixed;inset:0;background:#111214;display:grid;place-items:center;font-family:Geist,system-ui,sans-serif;color:#f4f4f5;-webkit-font-smoothing:antialiased">
  <div style="display:flex;flex-direction:column;align-items:center;gap:30px;text-align:center;max-width:900px">
    <div style="display:inline-flex;align-items:center;gap:16px;padding:12px 28px 12px 22px;border-radius:999px;background:${dot === 'live' ? '#3a1416' : '#26272b'};font-size:44px;font-weight:600;letter-spacing:-0.01em;color:${dot === 'live' ? '#ff6b6b' : '#c4c4c8'}">
      <span style="width:26px;height:26px;border-radius:50%;background:${dot === 'live' ? '#ff3b3b' : '#8a8a90'}"></span>${status}
    </div>
    <div style="font-size:84px;font-weight:600;letter-spacing:-0.03em;line-height:1.05">Sopee Notetaker</div>
    <div style="font-size:52px;font-weight:600;letter-spacing:-0.015em;line-height:1.2;color:#d4d4d8">${line1}</div>
    <div style="font-size:52px;font-weight:600;letter-spacing:-0.015em;line-height:1.2;color:#a1a1aa">${line2}</div>
  </div>
</div>`

const TILES = {
  recording: { dot: 'live', status: 'Recording', line1: 'This meeting is being recorded<br>and transcribed.', line2: 'Type “stop recording” in the chat<br>to remove me.' },
  'not-recording': { dot: 'idle', status: 'Not recording', line1: 'I’ll record and transcribe this<br>meeting once recording is allowed.', line2: 'Type “stop recording” in the chat<br>to remove me.' },
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })
await page.goto(`${base}/login`, { waitUntil: 'networkidle' })
const dir = mkdtempSync(join(tmpdir(), 'tiles-'))
for (const [name, t] of Object.entries(TILES)) {
  await page.evaluate((html) => { document.body.innerHTML = html }, tile(t))
  await page.evaluate(() => document.fonts.ready)
  const png = join(dir, `${name}.png`)
  await page.screenshot({ path: png })
  // 2560x1440 → 1280x720 JPEG, quality 90
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', '-z', '720', '1280', png, '--out', join(out, `${name}.jpg`)], { stdio: 'ignore' })
  console.log('wrote', join(out, `${name}.jpg`))
}
await browser.close()
