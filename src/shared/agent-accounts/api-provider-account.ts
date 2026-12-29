export type ApiProviderAgent = 'claude' | 'codex'

/** On the saved account record. `keyRevision` names the key's Keychain item and never leaves the host. */
export type ManagedAccountApiProvider = {
  baseUrl: string
  model: string
  keyRevision: string
}

export type ManagedAccountApiProviderSummary = Pick<ManagedAccountApiProvider, 'baseUrl' | 'model'>

export type AddApiProviderAccountInput = {
  name: string
  baseUrl: string
  model: string
  apiKey: string
}

/** Without `apiKey` the saved key is kept, which only a base URL on the same origin allows. */
export type UpdateApiProviderAccountInput = Omit<AddApiProviderAccountInput, 'apiKey'> & {
  accountId: string
  apiKey?: string
}

/** Tests a draft (`baseUrl`, `model`, `apiKey`) or, with `accountId` and no `apiKey`, a saved account. */
export type TestApiProviderAccountInput = {
  accountId?: string
  baseUrl?: string
  model?: string
  apiKey?: string
  /** Sends one minimal generation request, which the provider may charge for. */
  sendTestMessage?: boolean
}

export type ApiProviderTestResult =
  | { status: 'ok'; checked: 'models' | 'message' }
  | { status: 'model-not-listed' }
  | { status: 'auth-rejected'; httpStatus: number }
  | { status: 'unreachable'; reason: 'dns' | 'refused' | 'timeout' | 'tls' | 'network' }
  /** The host answered, but has no such endpoint, so the key was not checked. */
  | { status: 'key-not-verified'; httpStatus: number }
  /** Not followed: the key goes to the saved address only. */
  | { status: 'redirected'; httpStatus: number }
  | { status: 'failed'; httpStatus: number }

export type ApiProviderAccountErrorCode =
  | 'invalid-name'
  | 'invalid-model'
  | 'invalid-key'
  | 'base-url-invalid'
  | 'base-url-insecure'
  | 'base-url-not-plain'
  | 'key-required'
  | 'host-unsupported'
  | 'key-store-failed'
  | 'codex-too-old'
  | 'account-missing'
  | 'not-api-account'
  | 'account-broken'
  | 'launch-settings-unreadable'
  | 'save-failed'

export const API_PROVIDER_ACCOUNT_ERROR_MESSAGES: Record<ApiProviderAccountErrorCode, string> = {
  'invalid-name': 'Enter a name of up to 120 characters.',
  'invalid-model': 'Enter a model name of up to 200 characters.',
  'invalid-key':
    'Enter an API key of at most 1536 characters, without spaces or special characters.',
  'base-url-invalid': 'Enter a valid base URL, such as https://api.example.com.',
  'base-url-insecure': 'The base URL must use https. Only this computer may use http.',
  'base-url-not-plain': 'The base URL cannot contain a user name, password, query or fragment.',
  'key-required':
    'Enter the API key again: a saved key is only sent to the address it was saved for.',
  'host-unsupported':
    'API provider accounts are not supported on this host. They need the macOS Keychain.',
  'key-store-failed': 'The API key could not be saved in the macOS Keychain.',
  'codex-too-old': 'API provider accounts need Codex 0.129.0 or later. Update Codex and try again.',
  'account-missing': 'That account no longer exists.',
  'not-api-account': 'That account is not an API provider account.',
  'account-broken':
    'This API provider account is missing its key or its configuration. Edit and save it again in Settings > Accounts.',
  'launch-settings-unreadable':
    'The file passed to Claude with --settings could not be read, so it cannot be combined with this API provider account.',
  'save-failed': 'The API provider account could not be saved.'
}

export const API_PROVIDER_ACCOUNT_SIGN_IN_MESSAGE =
  'This account uses an API key and has no sign-in. Edit the account to change its key.'

export class ApiProviderAccountError extends Error {
  constructor(readonly code: ApiProviderAccountErrorCode) {
    super(API_PROVIDER_ACCOUNT_ERROR_MESSAGES[code])
    this.name = 'ApiProviderAccountError'
  }
}

/** Electron keeps only an error's text over IPC, so these calls answer with the code instead. */
export type ApiProviderAccountResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ApiProviderAccountErrorCode; message: string }

const CONTROL_CHARACTER = /[\p{Cc}\p{Cs}]/u
const PRINTABLE_ASCII = /^[\x21-\x7e]{1,1536}$/

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
}

/**
 * The base URL as the agent's CLI takes it. Claude appends `/v1/messages`, so a pasted `/v1` or
 * full endpoint is cut back to its parent. Codex appends `/responses`, so `/v1` stays.
 */
export function normalizeApiProviderBaseUrl(agent: ApiProviderAgent, value: string): string {
  const text = value.trim()
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new ApiProviderAccountError('base-url-invalid')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ApiProviderAccountError('base-url-invalid')
  }
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new ApiProviderAccountError('base-url-insecure')
  }
  if (url.username || url.password || /[?#]/.test(text)) {
    throw new ApiProviderAccountError('base-url-not-plain')
  }
  const endpoint = agent === 'claude' ? /\/v1(?:\/messages)?$/ : /\/responses$/
  const path = url.pathname.replace(/\/+$/, '').replace(endpoint, '').replace(/\/+$/, '')
  return `${url.origin}${path}`
}

export function parseApiProviderDetails(
  agent: ApiProviderAgent,
  input: { name: string; baseUrl: string; model: string }
): { name: string; baseUrl: string; model: string } {
  const name = input.name.trim()
  if (!name || name.length > 120 || CONTROL_CHARACTER.test(name)) {
    throw new ApiProviderAccountError('invalid-name')
  }
  return {
    name,
    baseUrl: normalizeApiProviderBaseUrl(agent, input.baseUrl),
    model: parseApiProviderModel(input.model)
  }
}

export function parseApiProviderModel(value: string): string {
  const model = value.trim()
  if (!model || model.length > 200 || CONTROL_CHARACTER.test(model)) {
    throw new ApiProviderAccountError('invalid-model')
  }
  return model
}

export function parseApiProviderKey(value: string): string {
  const key = value.trim()
  if (!PRINTABLE_ASCII.test(key)) {
    throw new ApiProviderAccountError('invalid-key')
  }
  return key
}

export function sameApiProviderOrigin(a: string, b: string): boolean {
  return new URL(a).origin === new URL(b).origin
}

export function apiProviderSummary(apiProvider: ManagedAccountApiProvider | undefined): {
  apiProvider?: ManagedAccountApiProviderSummary
} {
  return apiProvider
    ? { apiProvider: { baseUrl: apiProvider.baseUrl, model: apiProvider.model } }
    : {}
}
