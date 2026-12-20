import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk'
import { betaRefusalFallbackMiddleware } from '@anthropic-ai/sdk'

/*
 * Claude on Amazon Bedrock, through the Anthropic SDK's Bedrock client (bedrock-runtime). Credentials
 * come from the AWS provider chain: the app's role when deployed (an Amplify Gen 3 Bedrock
 * integration grants it), your AWS profile or SSO login locally. No API key anywhere.
 *
 * Models are cross-region inference profile ids. BEDROCK_MODEL_ID is set by an integration pinned
 * to one model (--arn); AI_MODEL_ID chooses one per environment. The default is the Claude model
 * this AWS account can call today; set AI_MODEL_ID=us.anthropic.claude-opus-5-5 once Bedrock
 * grants the account access to it (no code change).
 */
export const ASSISTANT_MODEL = () => process.env.BEDROCK_MODEL_ID || process.env.AI_MODEL_ID || 'us.anthropic.claude-sonnet-4-6'

let client: AnthropicBedrock | undefined
export function claude() {
  // Optional: re-run a turn on another model if the main one declines it (a safety classifier false
  // positive). Only for models that have the fallback mechanism and an account that can call both.
  const fallback = process.env.AI_FALLBACK_MODEL_ID
  client ??= new AnthropicBedrock({
    awsRegion: process.env.BEDROCK_REGION || process.env.AWS_REGION || 'us-east-2',
    maxRetries: 2,
    ...(fallback ? { middleware: [betaRefusalFallbackMiddleware([{ model: fallback }])] } : {}),
  })
  return client
}

/** Records a model call's token counts (never its content) for the workspace's usage and limits. */
export async function recordUsage(
  orgId: string, userId: string | null,
  msg: { model?: string; stop_reason?: string | null; usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } },
  purpose: 'assistant' | 'suggest' | 'detect' | 'impact' | 'draft' | 'quiz',
) {
  const { error } = await admin().from('assistant_usage').insert({
    org_id: orgId, user_id: userId, purpose, model: msg.model || ASSISTANT_MODEL(), stop_reason: msg.stop_reason ?? null,
    input_tokens: msg.usage.input_tokens, output_tokens: msg.usage.output_tokens,
    cache_read_tokens: msg.usage.cache_read_input_tokens ?? 0, cache_write_tokens: msg.usage.cache_creation_input_tokens ?? 0,
  })
  if (error) console.warn('[usage] insert failed', error.code, error.message)
}
