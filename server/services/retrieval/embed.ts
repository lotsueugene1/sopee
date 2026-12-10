import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime'

/*
 * Embeddings from Cohere Embed v4 on Amazon Bedrock, at 1024 dimensions (the index's column size).
 * Passages and questions are embedded differently (input_type), which is what makes a short
 * question land near the passage that answers it. Vectors come back normalized, so cosine
 * distance ranks them.
 */

export const EMBEDDING_MODEL = () => process.env.EMBEDDING_MODEL_ID || 'us.cohere.embed-v4:0'
export const EMBEDDING_DIMENSIONS = 1024
/** Cohere's limit per request */
const BATCH = 96

let client: BedrockRuntimeClient | undefined
const bedrock = () => (client ??= new BedrockRuntimeClient({
  region: process.env.BEDROCK_REGION || process.env.AWS_REGION || 'us-east-2',
  maxAttempts: 4,
}))

async function embedBatch(texts: string[], inputType: 'search_document' | 'search_query', signal?: AbortSignal): Promise<number[][]> {
  const res = await bedrock().send(new InvokeModelCommand({
    modelId: EMBEDDING_MODEL(),
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify({ texts, input_type: inputType, embedding_types: ['float'], output_dimension: EMBEDDING_DIMENSIONS, truncate: 'END' }),
  }), { abortSignal: signal })
  const json = JSON.parse(new TextDecoder().decode(res.body)) as { embeddings?: { float?: number[][] } }
  const vectors = json.embeddings?.float
  if (!vectors || vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
    throw new Error(`unexpected embedding response (${vectors?.length ?? 0} vectors for ${texts.length} texts)`)
  }
  return vectors
}

/** Embeds passages for the index, in batches, a few at a time. */
export async function embedPassages(texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const batches: string[][] = []
  for (let i = 0; i < texts.length; i += BATCH) batches.push(texts.slice(i, i + BATCH))
  const out: number[][][] = new Array(batches.length)
  for (let i = 0; i < batches.length; i += 4) {
    await Promise.all(batches.slice(i, i + 4).map(async (b, j) => { out[i + j] = await embedBatch(b, 'search_document', signal) }))
  }
  return out.flat()
}

/** Embeds a question. */
export async function embedQuery(text: string, signal?: AbortSignal): Promise<number[]> {
  return (await embedBatch([text], 'search_query', signal))[0]!
}
