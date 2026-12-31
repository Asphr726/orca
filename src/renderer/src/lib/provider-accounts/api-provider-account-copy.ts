import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  API_PROVIDER_REFUSAL_MESSAGES,
  API_PROVIDER_USAGE_MESSAGE,
  readApiProviderRefusalCode,
  type ApiProviderRefusalCode,
  type ApiProviderTestResult,
  type ManagedAccountApiProviderSummary
} from '#shared/agent-accounts/api-provider-account'

export function apiProviderHost(baseUrl: string): string {
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl
  }
}

/** What an API account's row shows where a login shows its email or plan. */
export function apiProviderDetail({ baseUrl, model }: ManagedAccountApiProviderSummary): string {
  return `${apiProviderHost(baseUrl)} · ${model}`
}

export function getApiProviderBadgeLabel(t: Translate = translate): string {
  return t('accounts.apiProvider.badge', 'API')
}

/** A summary's own flag, or a Claude account folder that no longer holds the account. */
export function isBrokenApiProviderAccount(account: {
  apiProvider?: ManagedAccountApiProviderSummary
  needsSignIn?: boolean
}): boolean {
  return (
    account.apiProvider !== undefined &&
    (account.apiProvider.broken === true || account.needsSignIn === true)
  )
}

export function getApiProviderUsageReason(t: Translate = translate): string {
  return t('accounts.apiProvider.usageReason', API_PROVIDER_USAGE_MESSAGE)
}

/** The host's usage reading for an API account, shown in the UI language. */
export function localizeApiProviderUsageReason(message: string, t: Translate = translate): string {
  return message === API_PROVIDER_USAGE_MESSAGE ? getApiProviderUsageReason(t) : message
}

export type ApiProviderField = 'name' | 'baseUrl' | 'model' | 'apiKey'

export type ApiProviderError = { field: ApiProviderField | null; message: string }

const ERROR_FIELDS: Partial<Record<ApiProviderRefusalCode, ApiProviderField>> = {
  'invalid-name': 'name',
  'invalid-model': 'model',
  'invalid-key': 'apiKey',
  'key-required': 'apiKey',
  'base-url-invalid': 'baseUrl',
  'base-url-insecure': 'baseUrl',
  'base-url-not-plain': 'baseUrl'
}

function getApiProviderRefusalText(code: ApiProviderRefusalCode, t: Translate): string {
  switch (code) {
    case 'invalid-name':
      return t('accounts.apiProvider.error.name', 'Enter a name of up to 120 characters.')
    case 'invalid-model':
      return t('accounts.apiProvider.error.model', 'Enter a model name of up to 200 characters.')
    case 'invalid-key':
      return t(
        'accounts.apiProvider.error.key',
        'Enter an API key of at most 1536 characters, without spaces or special characters.'
      )
    case 'key-required':
      return t(
        'accounts.apiProvider.error.keyRequired',
        'Enter the API key again: a saved key is only sent to the address it was saved for.'
      )
    case 'base-url-invalid':
      return t(
        'accounts.apiProvider.error.urlInvalid',
        'Enter a valid base URL, such as https://api.example.com.'
      )
    case 'base-url-insecure':
      return t(
        'accounts.apiProvider.error.urlInsecure',
        'The base URL must use https. Only this computer may use http.'
      )
    case 'base-url-not-plain':
      return t(
        'accounts.apiProvider.error.urlNotPlain',
        'The base URL cannot contain a user name, password, query or fragment.'
      )
    case 'host-unsupported':
      return t(
        'accounts.apiProvider.error.hostUnsupported',
        'API provider accounts are not supported on this host. They need the macOS Keychain.'
      )
    case 'key-store-failed':
      return t(
        'accounts.apiProvider.error.keyStore',
        'The API key could not be saved in the macOS Keychain.'
      )
    case 'codex-too-old':
      return t(
        'accounts.apiProvider.error.codexTooOld',
        'API provider accounts need Codex 0.129.0 or later. Update Codex and try again.'
      )
    case 'account-missing':
      return t('accounts.apiProvider.error.missing', 'That account no longer exists.')
    case 'not-api-account':
      return t('accounts.apiProvider.error.notApi', 'That account is not an API provider account.')
    case 'account-broken':
      return t(
        'accounts.apiProvider.error.broken',
        'This API provider account is missing its key or its configuration. Edit and save it again in Settings > Accounts.'
      )
    case 'launch-settings-unreadable':
      return t(
        'accounts.apiProvider.error.launchSettings',
        'The file passed to Claude with --settings could not be read, so it cannot be combined with this API provider account.'
      )
    case 'save-failed':
      return t(
        'accounts.apiProvider.error.saveFailed',
        'The API provider account could not be saved.'
      )
    case 'no-sign-in':
      return t(
        'accounts.apiProvider.error.noSignIn',
        'This account uses an API key and has no sign-in. Edit the account to change its key.'
      )
    case 'paid-account-remote':
      return t(
        'accounts.apiProvider.error.paidAccountRemote',
        'This account is billed by its API provider. Select it on the computer that runs Orca.'
      )
    case 'thread-account-gone':
      return t(
        'accounts.apiProvider.error.threadAccountGone',
        'This Codex session ran on an API provider account that is no longer in Orca, so it was not resumed on another account.'
      )
    case 'account-move-refused':
      return t(
        'components.native-chat.codexAccountMove.refused',
        "Codex couldn't continue this chat on the selected account, so nothing was sent. Select the account it ran on before to continue it."
      )
  }
}

export function getApiProviderError(
  code: ApiProviderRefusalCode,
  t: Translate = translate
): ApiProviderError {
  return { field: ERROR_FIELDS[code] ?? null, message: getApiProviderRefusalText(code, t) }
}

/** A host refusal in the UI language; null for any other error. */
export function apiProviderRefusalText(error: unknown, t: Translate = translate): string | null {
  const code = readApiProviderRefusalCode(error)
  return code ? getApiProviderRefusalText(code, t) : null
}

/** Replaces a refusal's English inside a longer host message, such as a failed terminal spawn. */
export function localizeApiProviderRefusalIn(message: string, t: Translate = translate): string {
  const code = readApiProviderRefusalCode(message)
  return code
    ? message.replace(API_PROVIDER_REFUSAL_MESSAGES[code], () => getApiProviderRefusalText(code, t))
    : message
}

export type ApiProviderTestOutcome = {
  tone: 'success' | 'warning' | 'error'
  message: string
  /** The free check could not verify the key, so only a billed request can. */
  offerTestMessage: boolean
}

function unreachableMessage(
  reason: Extract<ApiProviderTestResult, { status: 'unreachable' }>['reason'],
  t: Translate
): string {
  switch (reason) {
    case 'dns':
      return t('accounts.apiProvider.test.dns', 'Could not find that host. Check the base URL.')
    case 'refused':
      return t(
        'accounts.apiProvider.test.refused',
        'The server refused the connection. Check that it is running and that the port is right.'
      )
    case 'timeout':
      return t('accounts.apiProvider.test.timeout', 'The server did not answer in time.')
    case 'tls':
      return t(
        'accounts.apiProvider.test.tls',
        'Could not make a secure connection. Check the server’s certificate.'
      )
    case 'network':
      return t(
        'accounts.apiProvider.test.network',
        'Could not reach the server. Check your network connection.'
      )
  }
}

export function getApiProviderTestOutcome(
  result: ApiProviderTestResult,
  t: Translate = translate
): ApiProviderTestOutcome {
  const outcome = (
    tone: ApiProviderTestOutcome['tone'],
    message: string,
    offerTestMessage = false
  ): ApiProviderTestOutcome => ({ tone, message, offerTestMessage })
  switch (result.status) {
    case 'ok':
      return result.checked === 'models'
        ? outcome(
            'success',
            t(
              'accounts.apiProvider.test.okModels',
              'Connection works. The key was accepted and the model is listed.'
            )
          )
        : outcome(
            'success',
            t(
              'accounts.apiProvider.test.okMessage',
              'Connection works. The provider answered the test message.'
            )
          )
    case 'model-not-listed':
      return outcome(
        'warning',
        t(
          'accounts.apiProvider.test.modelNotListed',
          'The key was accepted, but the provider does not list this model. Check the model name.'
        )
      )
    case 'key-not-verified':
      return outcome(
        'warning',
        t(
          'accounts.apiProvider.test.keyNotVerified',
          'The server answered without a model list (HTTP {{status}}), so the key and model were not checked.',
          { status: result.httpStatus }
        ),
        true
      )
    case 'auth-rejected':
      return outcome(
        'error',
        t(
          'accounts.apiProvider.test.authRejected',
          'The provider rejected the API key (HTTP {{status}}).',
          { status: result.httpStatus }
        )
      )
    case 'redirected':
      return outcome(
        'error',
        t(
          'accounts.apiProvider.test.redirected',
          'This address redirects elsewhere (HTTP {{status}}). Orca does not send your key after a redirect, so enter the final address.',
          { status: result.httpStatus }
        )
      )
    case 'failed':
      return outcome(
        'error',
        t(
          'accounts.apiProvider.test.failed',
          'The request failed (HTTP {{status}}). Check the base URL and model, or try again later.',
          { status: result.httpStatus }
        )
      )
    case 'unreachable':
      return outcome('error', unreachableMessage(result.reason, t))
  }
}
