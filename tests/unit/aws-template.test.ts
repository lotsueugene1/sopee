import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { recordingKey, transcribeOutputKey } from '#shared/meetings'

// infra/aws.yaml is checked by cfn-lint and the Step Functions validator; these keep it in step with the app it calls
const root = resolve(__dirname, '../..')
const template = readFileSync(resolve(root, 'infra/aws.yaml'), 'utf8')
const jobs = readFileSync(resolve(root, 'server/services/jobs/index.ts'), 'utf8')
const callback = readFileSync(resolve(root, 'server/api/meetings/audio/transcribed.post.ts'), 'utf8')

describe('the workflows', () => {
  it('has no null values, which CloudFormation refuses', () => {
    const values = template.split('\n').filter((line) => !/^\s*#/.test(line)).filter((line) => /:\s*(null|~)\s*$/.test(line))
    expect(values).toEqual([])
  })

  it('calls only routes the app has', () => {
    const paths = [...template.matchAll(/\$\{AppUrl\}(\/api\/[a-z/]+)'/g)].map(m => m[1]!)
    expect(paths).toEqual(['/api/jobs/run', '/api/maintenance/retention', '/api/meetings/audio/transcribed'])
    for (const p of paths) expect(existsSync(resolve(root, `server${p}.post.ts`)), p).toBe(true)
  })

  it('reads only what a job run returns', () => {
    const returned = /interface RunResult \{([^}]*)\}/.exec(jobs)![1]!.match(/\w+(?=:)/g)!
    const read = [...template.matchAll(/\$\.ResponseBody\.(\w+)/g)].map(m => m[1]!)
    expect(read.length).toBeGreaterThan(0)
    for (const key of read) expect(returned, key).toContain(key)
  })

  it('asks for secrets as long as the app requires', () => {
    for (const file of ['server/utils/workflow.ts', 'server/api/maintenance/retention.post.ts']) {
      expect(readFileSync(resolve(root, file), 'utf8'), file).toMatch(/length < 32/)
    }
    expect(callback).toMatch(/fromWorkflow\(event\)/)
    expect(template.match(/MinLength: 32/g)).toHaveLength(2)
  })

  it('sends the transcription callback what it reads', () => {
    const fields = /const Body = z\.object\(\{([\s\S]*?)\}\)/.exec(callback)![1]!.match(/^\s*(\w+):/gm)!.map((f) => f.trim().slice(0, -1))
    const bodies = [...template.matchAll(/RequestBody:\n((?:\s{16}\S.*\n)+)/g)].map((m) => m[1]!.match(/^\s*(\w+)(?:\.\$)?:/gm)!.map((f) => f.trim().replace(/(\.\$)?:$/, '')))
    expect(bodies).toEqual([['key', 'status'], ['key', 'status', 'reason']])
    for (const b of bodies) for (const f of b) expect(fields, f).toContain(f)
  })

  it('looks for recordings and writes transcripts where the app keeps them', () => {
    const id = '7f0c3a52-1e4b-4c8e-9a51-2b7d0e6f4c11'
    expect(recordingKey(id, 'mp3').startsWith('audio/')).toBe(true)
    expect(template).toMatch(/key: \[\{ prefix: audio\/ \}\]/)
    expect(transcribeOutputKey(id)).toBe(`transcripts/${id}.json`)
    expect(template).toContain("OutputKey.$: States.Format('transcripts/{}.json', $.meeting)")
    // the workflow reads the meeting and format from the key the way the app writes it
    const [, meeting, format] = recordingKey(id, 'mp3').split(/[/.]/)
    expect([meeting, format]).toEqual([id, 'mp3'])
    expect(template).toContain("States.StringSplit($.detail.object.key, '/.')")
  })
})
