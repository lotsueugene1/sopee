import { timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'

/**
 * Whether a request comes from Sopee's own AWS workflows (infra/aws.yaml), which present
 * `Authorization: Bearer <CRON_SECRET>`. False when the secret isn't set or is shorter than 32 characters.
 */
export function fromWorkflow(event: H3Event) {
  const secret = process.env.CRON_SECRET ?? ''
  const header = getHeader(event, 'authorization')
  if (secret.length < 32 || !header?.startsWith('Bearer ')) return false
  const given = Buffer.from(header.slice(7))
  const want = Buffer.from(secret)
  return given.length === want.length && timingSafeEqual(given, want)
}
