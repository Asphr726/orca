import type {
  ApiProviderAgent,
  ApiProviderTestResult
} from '#shared/agent-accounts/api-provider-account'
import { isPlainRecord } from '#shared/validation/plain-record'
import { cancelUnreadResponseBody } from '../../../lib/unread-response-body'
import { getMainHttpClient } from '../../../network/http-client'

const MODELS_TIMEOUT_MS = 15_000
const MESSAGE_TIMEOUT_MS = 60_000
const MAX_BODY_BYTES = 4 * 1024 * 1024

export type ApiProviderConnection = { baseUrl: string; model: string; key: string }

type UnreachableReason = Extract<ApiProviderTestResult, { status: 'unreachable' }>['reason']

const UNREACHABLE_PATTERNS: readonly [UnreachableReason, RegExp][] = [
  ['timeout', /TimeoutError|ETIMEDOUT|TIMED_OUT|UND_ERR_\w*TIMEOUT/i],
  ['dns', /ENOTFOUND|EAI_|NAME_NOT_RESOLVED|NAME_RESOLUTION/i],
  ['refused', /ECONNREFUSED|CONNECTION_REFUSED/i],
  ['tls', /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|EPROTO/i]
]

function unreachableReason(error: unknown): UnreachableReason {
  const parts: string[] = []
  for (let at: unknown = error, depth = 0; at instanceof Error && depth < 4; depth++) {
    parts.push(at.name, at.message, 'code' in at ? String(at.code) : '')
    at = at.cause
  }
  const text = parts.join(' ')
  return UNREACHABLE_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'network'
}

function authHeaders(agent: ApiProviderAgent, key: string): Record<string, string> {
  return {
    authorization: `Bearer ${key}`,
    ...(agent === 'claude' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : {})
  }
}

// Claude's own suffix for a larger context window; no provider lists it.
const listedModelName = (agent: ApiProviderAgent, model: string): string =>
  agent === 'claude' ? model.replace(/\[\w+\]$/, '') : model

function modelsRequest(agent: ApiProviderAgent, { baseUrl, key }: ApiProviderConnection) {
  return {
    url: agent === 'claude' ? `${baseUrl}/v1/models?limit=1000` : `${baseUrl}/models`,
    init: { headers: authHeaders(agent, key), signal: AbortSignal.timeout(MODELS_TIMEOUT_MS) }
  }
}

function messageRequest(agent: ApiProviderAgent, connection: ApiProviderConnection) {
  const model = listedModelName(agent, connection.model)
  const body =
    agent === 'claude'
      ? { model, max_tokens: 1, messages: [{ role: 'user', content: 'Hi' }] }
      : { model, input: 'Hi', max_output_tokens: 16, store: false }
  return {
    url: `${connection.baseUrl}${agent === 'claude' ? '/v1/messages' : '/responses'}`,
    init: {
      method: 'POST',
      headers: { ...authHeaders(agent, connection.key), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(MESSAGE_TIMEOUT_MS)
    }
  }
}

/** Null for a body that is too large or is not a JSON object. */
async function readJsonObject(response: Response): Promise<Record<string, unknown> | null> {
  const reader = response.body?.getReader()
  if (!reader) {
    return null
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    size += value.byteLength
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return isPlainRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function modelsResult(
  body: Record<string, unknown> | null,
  model: string,
  httpStatus: number
): ApiProviderTestResult {
  if (!Array.isArray(body?.data)) {
    return { status: 'key-not-verified', httpStatus }
  }
  return body.data.some((entry) => isPlainRecord(entry) && entry.id === model)
    ? { status: 'ok', checked: 'models' }
    : { status: 'model-not-listed' }
}

/** Answers with fixed words only: never the key, the response's text or an error's. */
export async function testApiProviderConnection(
  agent: ApiProviderAgent,
  connection: ApiProviderConnection,
  sendTestMessage: boolean
): Promise<ApiProviderTestResult> {
  const { url, init } = (sendTestMessage ? messageRequest : modelsRequest)(agent, connection)
  try {
    const response = await getMainHttpClient().fetch(url, { ...init, redirect: 'manual' })
    const { status: httpStatus } = response
    if (response.ok) {
      const body = await readJsonObject(response)
      if (!sendTestMessage) {
        return modelsResult(body, listedModelName(agent, connection.model), httpStatus)
      }
      return body && !body.error
        ? { status: 'ok', checked: 'message' }
        : { status: 'failed', httpStatus }
    }
    await cancelUnreadResponseBody(response)
    if (response.type === 'opaqueredirect' || (httpStatus >= 300 && httpStatus < 400)) {
      return { status: 'redirected', httpStatus }
    }
    if (httpStatus === 401 || httpStatus === 403) {
      return { status: 'auth-rejected', httpStatus }
    }
    // A generation endpoint also answers 404 for an unknown model, so only the list proves it absent.
    return !sendTestMessage && (httpStatus === 404 || httpStatus === 405)
      ? { status: 'key-not-verified', httpStatus }
      : { status: 'failed', httpStatus }
  } catch (error) {
    return { status: 'unreachable', reason: unreachableReason(error) }
  }
}
