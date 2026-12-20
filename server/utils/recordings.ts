import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { AUDIO_FORMATS, AUDIO_MAX_BYTES, recordingKey, transcribeOutputKey, type AudioFormat } from '#shared/meetings'

/*
 * Meeting recordings people upload, kept in the S3 bucket infra/aws.yaml creates and connected to
 * the app as an Amplify S3 integration (BUCKET_NAME, BUCKET_REGION). The browser uploads straight
 * to the bucket; a new recording starts the transcription workflow, which runs Amazon Transcribe
 * and then calls POST /api/meetings/audio/transcribed with CRON_SECRET. Sopee deletes the
 * recording and Transcribe's output as soon as it has the text; the bucket deletes anything left
 * after a day.
 */

/** Whether this deployment can transcribe recordings: the bucket is connected and the workflow can call back */
export const recordingsConfigured = () =>
  !!process.env.BUCKET_NAME && !!process.env.BUCKET_REGION && (process.env.CRON_SECRET ?? '').length >= 32

let client: S3Client | undefined
const s3 = () => (client ??= new S3Client({ region: process.env.BUCKET_REGION }))
const Bucket = () => process.env.BUCKET_NAME!

/** A form the browser posts the recording to, good for 15 minutes, for one key, one type and at most AUDIO_MAX_BYTES */
export async function recordingUploadForm(meetingId: string, format: AudioFormat) {
  const type = AUDIO_FORMATS[format].type
  return createPresignedPost(s3(), {
    Bucket: Bucket(),
    Key: recordingKey(meetingId, format),
    Fields: { 'Content-Type': type },
    Conditions: [['content-length-range', 1, AUDIO_MAX_BYTES], ['eq', '$Content-Type', type]],
    Expires: 900,
  })
}

/** Whether the recording has arrived in the bucket */
export async function recordingUploaded(meetingId: string, format: AudioFormat) {
  const key = recordingKey(meetingId, format)
  const { Contents } = await s3().send(new ListObjectsV2Command({ Bucket: Bucket(), Prefix: key, MaxKeys: 1 }))
  return !!Contents?.some((o) => o.Key === key)
}

/** Transcribe's output for a meeting, or null if there is none */
export async function readTranscribeOutput(meetingId: string): Promise<unknown> {
  try {
    const r = await s3().send(new GetObjectCommand({ Bucket: Bucket(), Key: transcribeOutputKey(meetingId) }))
    return JSON.parse(await r.Body!.transformToString('utf8'))
  } catch (e) {
    if ((e as { name?: string }).name === 'NoSuchKey') return null
    throw e
  }
}

/** Deletes a meeting's recording and Transcribe's output. True once nothing of it is left. */
export async function deleteRecording(meetingId: string): Promise<boolean> {
  const keys = [transcribeOutputKey(meetingId)]
  const { Contents } = await s3().send(new ListObjectsV2Command({ Bucket: Bucket(), Prefix: `audio/${meetingId}.` }))
  for (const o of Contents ?? []) if (o.Key) keys.push(o.Key)
  const r = await s3().send(new DeleteObjectsCommand({ Bucket: Bucket(), Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }))
  return !r.Errors?.length
}
