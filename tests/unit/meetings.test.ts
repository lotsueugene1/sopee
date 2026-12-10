import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  clockOffset, durationLabel, isStopRequest, meetingPlatform, notetakerAnnouncement, retentionLabel, speakerShares, stillLeaving, transcriptToMessages,
} from '#shared/meetings'
import { parseRecallWebhook, recallSegmentsToUtterances, recallStatusChange, verifySignature } from '../../server/meeting-providers/recall'

describe('meetingPlatform', () => {
  it('recognises the three platforms’ meeting links', () => {
    expect(meetingPlatform('https://us02web.zoom.us/j/81234567890?pwd=abc')).toBe('zoom')
    expect(meetingPlatform('https://zoom.us/my/acme.room')).toBe('zoom')
    expect(meetingPlatform('https://meet.google.com/abc-defg-hij')).toBe('google_meet')
    expect(meetingPlatform('https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d')).toBe('teams')
    expect(meetingPlatform('https://teams.live.com/meet/9876543210')).toBe('teams')
  })
  it('refuses anything else, so the bot can’t be sent somewhere odd', () => {
    expect(meetingPlatform('http://zoom.us/j/1')).toBeNull() // not https
    expect(meetingPlatform('https://zoom.us.evil.example/j/1')).toBeNull()
    expect(meetingPlatform('https://evilzoom.us/j/1')).toBeNull()
    expect(meetingPlatform('https://user:pw@zoom.us/j/1')).toBeNull()
    expect(meetingPlatform('https://zoom.us/pricing')).toBeNull()
    expect(meetingPlatform('https://meet.google.com/landing')).toBeNull()
    expect(meetingPlatform('not a link')).toBeNull()
  })
})

describe('isStopRequest', () => {
  it.each([
    'stop recording', 'Stop recording please', 'STOP', '/stop', 'please stop the recording!', 'I don’t want to be recorded',
    'do not record me', 'I do not consent to being recorded', 'opt out', '<p>stop recording</p>',
  ])('stops for “%s”', (text) => expect(isStopRequest(text)).toBe(true))
  it.each([
    'can you stop sharing your screen', 'we should stop the rollout', 'recording the decision in the SOP', 'stopwatch', '', 'non-stop',
  ])('ignores “%s”', (text) => expect(isStopRequest(text)).toBe(false))
})

describe('notetakerAnnouncement', () => {
  it('names the workspace, says how to stop it, and fits Google Meet’s 500-character chat limit', () => {
    const text = notetakerAnnouncement('A'.repeat(200))
    expect(text.length).toBeLessThanOrEqual(500)
    expect(text).toContain('recording')
    expect(text).toContain('stop recording')
    expect(notetakerAnnouncement('  ')).toContain('this workspace')
  })
})

describe('stillLeaving', () => {
  it('is true only for a discarded meeting the bot hasn’t confirmed leaving', () => {
    expect(stillLeaving({ status: 'cancelled', ended_at: null })).toBe(true)
    expect(stillLeaving({ status: 'cancelled', ended_at: '2026-12-09T10:00:00Z' })).toBe(false)
    expect(stillLeaving({ status: 'recording', ended_at: null })).toBe(false)
  })
})

describe('transcriptToMessages', () => {
  it('merges consecutive turns, names unnamed speakers in order, and dates each turn', () => {
    const msgs = transcriptToMessages([
      { speakerId: '1', speakerName: 'Dana Ruiz', text: 'Morning all .', at: null, offsetSec: 0 },
      { speakerId: '1', speakerName: 'Dana Ruiz', text: 'Two things today.', at: null, offsetSec: 4 },
      { speakerId: '7', speakerName: null, text: 'Go ahead', at: null, offsetSec: 9.5 },
      { speakerId: '8', speakerName: '', text: '   ', at: null, offsetSec: 11 },
      { speakerId: '1', speakerName: 'Dana Ruiz', text: 'Refunds first', at: '2026-12-09T15:00:30Z', offsetSec: 30 },
    ], '2026-12-09T15:00:00Z')
    expect(msgs.map((m) => [m.author_name, m.body, m.sent_at])).toEqual([
      ['Dana Ruiz', 'Morning all. Two things today.', '2026-12-09T15:00:00.000Z'],
      ['Speaker 2', 'Go ahead', '2026-12-09T15:00:09.500Z'],
      ['Dana Ruiz', 'Refunds first', '2026-12-09T15:00:30.000Z'],
    ])
    expect(msgs[1]!.author_external_id).toBe('7')
  })
})

describe('summaries', () => {
  it('speakerShares counts words per speaker, largest first', () => {
    const s = speakerShares([{ author: 'A', text: 'one two three' }, { author: 'B', text: 'four' }, { author: 'A', text: ' ' }])
    expect(s.map((x) => [x.name, x.words])).toEqual([['A', 3], ['B', 1]])
    expect(s[0]!.share).toBeCloseTo(0.75)
  })
  it('formats offsets, lengths and retention', () => {
    expect([clockOffset(42), clockOffset(725), clockOffset(3723), clockOffset(-5)]).toEqual(['0:42', '12:05', '1:02:03', '0:00'])
    expect([durationLabel(20_000), durationLabel(31 * 60_000), durationLabel(65 * 60_000), durationLabel(120 * 60_000)]).toEqual(['under a minute', '31 min', '1 h 5 min', '2 h'])
    expect([retentionLabel(null), retentionLabel(1), retentionLabel(30), retentionLabel(365), retentionLabel(730)]).toEqual(['Until deleted', '1 day', '30 days', '1 year', '2 years'])
  })
})

describe('Recall adapter', () => {
  it('turns Recall transcript segments into utterances', () => {
    const u = recallSegmentsToUtterances([
      { participant: { id: 3, name: 'Sam' }, words: [{ text: 'Hello', start_timestamp: { relative: 1.5, absolute: '2026-12-09T15:00:01.5Z' } }, { text: 'there' }] },
      { participant: null, words: [{ text: ' ' }] },
    ])
    expect(u).toEqual([{ speakerId: '3', speakerName: 'Sam', text: 'Hello there', at: '2026-12-09T15:00:01.5Z', offsetSec: 1.5 }])
  })

  it('maps bot status codes, and leaves unknown ones alone', () => {
    expect(recallStatusChange('in_call_recording', null)).toEqual({ status: 'recording', detail: null })
    expect(recallStatusChange('recording_permission_denied', 'zoom_local_recording_disabled').detail).toContain('zoom local recording disabled')
    expect(recallStatusChange('fatal', 'meeting_not_found')).toEqual({ status: 'failed', detail: 'Meeting not found' })
    expect(recallStatusChange('some_future_code', null)).toEqual({})
  })

  it('translates webhooks into provider-neutral events', () => {
    const bot = { id: 'bot_1', metadata: {} }
    expect(parseRecallWebhook({ event: 'bot.done', data: { data: { code: 'done' }, bot } })).toEqual({ kind: 'finished', externalId: 'bot_1' })
    expect(parseRecallWebhook({ event: 'transcript.done', data: { bot } })).toEqual({ kind: 'transcript_ready', externalId: 'bot_1' })
    expect(parseRecallWebhook({ event: 'participant_events.chat_message', data: { data: { participant: { name: 'Lee' }, data: { text: 'stop recording', to: 'everyone' } }, bot } }))
      .toEqual({ kind: 'chat', externalId: 'bot_1', from: 'Lee', text: 'stop recording' })
    expect(parseRecallWebhook({ event: 'bot.call_ended', data: { data: { code: 'call_ended', sub_code: null, updated_at: '2026-12-09T16:00:00Z' }, bot } }))
      .toMatchObject({ kind: 'status', status: 'processing', callEnded: true, recordingStarted: false, at: '2026-12-09T16:00:00Z' })
    expect(parseRecallWebhook({ event: 'bot.done', data: {} }).kind).toBe('ignored')
    expect(parseRecallWebhook({ event: 'calendar.update', data: { bot } }).kind).toBe('ignored')
  })

  it('verifies Standard Webhooks signatures and refuses tampered or stale ones', () => {
    const key = Buffer.from('sopee-test-secret-0123456789abcdef')
    const secret = `whsec_${key.toString('base64')}`
    const body = '{"event":"bot.done"}'
    const now = Date.parse('2026-12-09T16:00:00Z')
    const ts = String(Math.floor(now / 1000))
    const sig = createHmac('sha256', key).update(`msg_1.${ts}.${body}`).digest('base64')
    const h = { id: 'msg_1', timestamp: ts, signature: `v1,${sig}` }
    expect(verifySignature(h, body, secret, now)).toEqual({ id: 'msg_1' })
    expect(verifySignature({ ...h, signature: `v1,bm9wZQ== v1,${sig}` }, body, secret, now)).toEqual({ id: 'msg_1' }) // rotated secrets
    expect(verifySignature(h, body.replace('done', 'fatal'), secret, now)).toBeNull()
    expect(verifySignature({ ...h, id: 'msg_2' }, body, secret, now)).toBeNull()
    expect(verifySignature(h, body, secret, now + 6 * 60_000)).toBeNull() // replayed later
    expect(verifySignature({ ...h, signature: `v2,${sig}` }, body, secret, now)).toBeNull()
    expect(verifySignature(h, body, 'not-a-whsec', now)).toBeNull()
  })
})
