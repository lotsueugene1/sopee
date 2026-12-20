import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  audioFormat, clockOffset, durationLabel, isStopRequest, meetingPlatform, notetakerAnnouncement, parseTranscript, recordingKey, recordingOf, retentionLabel, speakerShares,
  stillLeaving, transcribeOutputKey, transcribeToUtterances, transcriptToMessages, transcriptTooLong,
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
    expect(text).toContain('answer questions in Sopee')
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

describe('parseTranscript', () => {
  const turns = (raw: string) => parseTranscript(raw).map((u) => [u.speakerName, u.text, u.offsetSec])

  it('reads WebVTT captions with voice tags, the way Teams saves them', () => {
    const vtt = `WEBVTT

NOTE saved from the meeting

1
00:00:03.120 --> 00:00:06.480
<v Maria Lopez>From Monday refunds over $500 need a manager.</v>

2
00:00:07.000 --> 00:00:09.250
<v Maria Lopez>That includes gift cards.</v>

3
00:00:10.500 --> 00:00:12.000
<v.loud James Chen>Agreed &amp; I’ll tell support.</v>`
    expect(turns(vtt)).toEqual([
      ['Maria Lopez', 'From Monday refunds over $500 need a manager.', 0],
      ['Maria Lopez', 'That includes gift cards.', 3.88],
      ['James Chen', 'Agreed & I’ll tell support.', 7.38],
    ])
  })

  it('reads captions that name the speaker before a colon, and keeps them on until the next name', () => {
    const vtt = 'WEBVTT\n\n00:01.000 --> 00:04.000\nPriya Nair: Let’s move the cutoff to 3pm.\n\n00:04.500 --> 00:06.000\nStarting next week.\n\n00:07.000 --> 00:08.000\nTom: Fine by me.'
    expect(turns(vtt)).toEqual([
      ['Priya Nair', 'Let’s move the cutoff to 3pm.', 0],
      ['Priya Nair', 'Starting next week.', 3.5],
      ['Tom', 'Fine by me.', 6],
    ])
  })

  it('reads SubRip captions', () => {
    const srt = '1\r\n00:00:01,500 --> 00:00:03,000\r\nAna: Hello\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nBen: Hi Ana\r\n'
    expect(turns(srt)).toEqual([['Ana', 'Hello', 0], ['Ben', 'Hi Ana', 2.5]])
  })

  it('reads one turn per line, with continuation lines, timestamp lines and a preamble', () => {
    const text = `Weekly ops sync (Dec 18) - Transcript
Attendees
Maria Lopez, James Chen

00:00:00
Maria Lopez: Refunds over $500 now need a manager.
That starts Monday.
James Chen: Okay.
00:05:00
[00:05:12] Maria Lopez: One more thing: the 3pm cutoff stays.`
    expect(turns(text)).toEqual([
      ['Maria Lopez', 'Refunds over $500 now need a manager. That starts Monday.', 0],
      ['James Chen', 'Okay.', 4],
      ['Maria Lopez', 'One more thing: the 3pm cutoff stays.', 312],
    ])
  })

  it('reads a heading per turn, with the time beside the name', () => {
    const otter = 'Maria Lopez  0:03\nRefunds over $500 need a manager.\n\nJames Chen  0:09\nAgreed.\nI’ll tell support.'
    expect(turns(otter)).toEqual([
      ['Maria Lopez', 'Refunds over $500 need a manager.', 0],
      ['James Chen', 'Agreed. I’ll tell support.', 6],
    ])
    const zoom = '[Maria Lopez] 14:03:22\nHello everyone\n[James Chen] 14:03:30\nHi'
    expect(turns(zoom)).toEqual([['Maria Lopez', 'Hello everyone', 0], ['James Chen', 'Hi', 8]])
  })

  it('places turns without times after the turn before, so the order holds', () => {
    const out = parseTranscript('Ana: one two three four five\nBen: six\nAna: seven')
    expect(out.map((u) => u.offsetSec)).toEqual([0, 2, 2.4])
    const stamped = parseTranscript('00:10 Ana: a\n00:05 Ben: b')
    expect(stamped[1]!.offsetSec).toBeGreaterThan(stamped[0]!.offsetSec!)
  })

  it('finds no turns where nobody is named, or in ordinary prose', () => {
    expect(parseTranscript('We agreed refunds over $500 need a manager.\n\nStarting Monday.')).toEqual([])
    expect(parseTranscript('WEBVTT\n\n00:01.000 --> 00:02.000\njust captions')).toEqual([])
    expect(parseTranscript('See https://example.com for details at 10:30 today.')).toEqual([])
    expect(parseTranscript('This sentence is far too long to be anyone’s name at all: really')).toEqual([])
  })

  it('becomes messages that keep the speakers and their order', () => {
    const messages = transcriptToMessages(parseTranscript('Ana: one\nAna: two\nBen: three'), '2026-12-18T15:00:00Z')
    expect(messages.map((m) => [m.author_name, m.body])).toEqual([['Ana', 'one two'], ['Ben', 'three']])
    expect(messages[1]!.sent_at > messages[0]!.sent_at).toBe(true)
  })
})

describe('transcriptTooLong', () => {
  it('lets through what detection reads, and says why a longer one is refused', () => {
    expect(transcriptTooLong([{ author_name: 'Ana', body: 'hello' }])).toBeNull()
    expect(transcriptTooLong(Array.from({ length: 401 }, () => ({ author_name: 'Ana', body: 'hi' })))).toMatch(/401 speaker turns/)
    expect(transcriptTooLong([{ author_name: 'Ana', body: 'x'.repeat(130_000) }])).toMatch(/two hours/)
  })
})

describe('meeting recordings', () => {
  it('knows a recording’s format by its name, then its type', () => {
    expect(audioFormat('Weekly sync.MP3', '')).toBe('mp3')
    expect(audioFormat('call.opus', '')).toBe('ogg')
    expect(audioFormat('call.aac', '')).toBe('m4a')
    expect(audioFormat('recording', 'audio/x-m4a')).toBe('m4a')
    expect(audioFormat('recording', 'audio/webm;codecs=opus')).toBe('webm')
    expect(audioFormat('notes.txt', 'text/plain')).toBeNull()
    expect(audioFormat('clip.mov', 'video/quicktime')).toBeNull()
  })

  it('finds the meeting from the recording’s key, and nothing from any other key', () => {
    const id = '7f0c3a52-1e4b-4c8e-9a51-2b7d0e6f4c11'
    expect(recordingOf(recordingKey(id, 'wav'))).toEqual({ meetingId: id, format: 'wav' })
    expect(recordingOf(transcribeOutputKey(id))).toBeNull()
    expect(recordingOf(`audio/${id}.exe`)).toBeNull()
    expect(recordingOf(`audio/../${id}.mp3`)).toBeNull()
  })
})

describe('transcribeToUtterances', () => {
  const word = (content: string, start: string, speaker?: string) => ({ type: 'pronunciation', start_time: start, ...(speaker ? { speaker_label: speaker } : {}), alternatives: [{ content }] })
  const mark = (content: string) => ({ type: 'punctuation', alternatives: [{ content }] })

  it('starts a turn each time the speaker changes, with punctuation kept', () => {
    const output = { results: { items: [
      word('Refunds', '0.4', 'spk_0'), word('over', '0.8', 'spk_0'), word('$500', '1.1', 'spk_0'), word('need', '1.6', 'spk_0'), word('a', '1.8', 'spk_0'), word('manager', '1.9', 'spk_0'), mark('.'),
      word('Agreed', '3.2', 'spk_1'), mark(','), word('from', '3.9', 'spk_1'), word('Monday', '4.1', 'spk_1'), mark('.'),
      word('Thanks', '5.0', 'spk_0'), mark('.'),
    ] } }
    expect(transcribeToUtterances(output)).toEqual([
      { speakerId: 'spk_0', speakerName: null, text: 'Refunds over $500 need a manager.', at: null, offsetSec: 0.4 },
      { speakerId: 'spk_1', speakerName: null, text: 'Agreed, from Monday.', at: null, offsetSec: 3.2 },
      { speakerId: 'spk_0', speakerName: null, text: 'Thanks.', at: null, offsetSec: 5 },
    ])
    // and they read as Speaker 1 and Speaker 2
    const messages = transcriptToMessages(transcribeToUtterances(output), '2026-12-20T15:00:00.000Z')
    expect(messages.map((m) => [m.author_name, m.sent_at])).toEqual([
      ['Speaker 1', '2026-12-20T15:00:00.400Z'], ['Speaker 2', '2026-12-20T15:00:03.200Z'], ['Speaker 1', '2026-12-20T15:00:05.000Z'],
    ])
  })

  it('reads speakers from speaker_labels in older outputs', () => {
    const output = { results: {
      items: [word('Hello', '0.5'), word('there', '0.9'), mark('.'), word('Hi', '2.0')],
      speaker_labels: { segments: [
        { items: [{ start_time: '0.5', speaker_label: 'spk_0' }, { start_time: '0.9', speaker_label: 'spk_0' }] },
        { items: [{ start_time: '2.0', speaker_label: 'spk_1' }] },
      ] },
    } }
    expect(transcribeToUtterances(output).map((u) => [u.speakerId, u.text])).toEqual([['spk_0', 'Hello there.'], ['spk_1', 'Hi']])
  })

  it('is one speaker without labels, and nothing for anything else', () => {
    expect(transcribeToUtterances({ results: { items: [word('Just', '0'), word('me', '0.3')] } })).toEqual([
      { speakerId: null, speakerName: null, text: 'Just me', at: null, offsetSec: 0 },
    ])
    expect(transcribeToUtterances(null)).toEqual([])
    expect(transcribeToUtterances({ results: {} })).toEqual([])
    expect(transcribeToUtterances('not json')).toEqual([])
  })
})
