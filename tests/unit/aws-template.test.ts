import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// infra/aws.yaml is checked by cfn-lint and the Step Functions validator; these keep it in step with the app it calls
const root = resolve(__dirname, '../..')
const template = readFileSync(resolve(root, 'infra/aws.yaml'), 'utf8')
const jobs = readFileSync(resolve(root, 'server/services/jobs/index.ts'), 'utf8')

describe('the scheduled workflow', () => {
  it('calls only routes the app has', () => {
    const paths = [...template.matchAll(/\$\{AppUrl\}(\/api\/[a-z/]+)'/g)].map(m => m[1]!)
    expect(paths).toEqual(['/api/jobs/run', '/api/maintenance/retention'])
    for (const p of paths) expect(existsSync(resolve(root, `server${p}.post.ts`)), p).toBe(true)
  })

  it('reads only what a job run returns', () => {
    const returned = /interface RunResult \{([^}]*)\}/.exec(jobs)![1]!.match(/\w+(?=:)/g)!
    const read = [...template.matchAll(/\$\.ResponseBody\.(\w+)/g)].map(m => m[1]!)
    expect(read.length).toBeGreaterThan(0)
    for (const key of read) expect(returned, key).toContain(key)
  })

  it('asks for secrets as long as the routes require', () => {
    for (const route of ['server/api/jobs/run.post.ts', 'server/api/maintenance/retention.post.ts']) {
      expect(readFileSync(resolve(root, route), 'utf8'), route).toMatch(/length < 32/)
    }
    expect(template.match(/MinLength: 32/g)).toHaveLength(2)
  })
})
