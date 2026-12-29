import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  API_PROVIDER_ACCOUNT_ERROR_MESSAGES,
  API_PROVIDER_ACCOUNT_SIGN_IN_MESSAGE,
  type ApiProviderAccountErrorCode,
  type ApiProviderTestResult,
  type ManagedAccountApiProviderSummary
} from '../../../../shared/agent-accounts/api-provider-account'
import {
  getManagedAccountInlineLabel,
  getManagedAccountPrimaryLabel
} from '../../../../shared/agent-accounts/managed-account-display-names'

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

/** An API account's `email` is only its name, so a rename replaces it instead of joining it. */
export function getProviderAccountInlineLabel(account: {
  email: string
  displayName?: string
  apiProvider?: unknown
}): string {
  return account.apiProvider
    ? getManagedAccountPrimaryLabel(account)
    : getManagedAccountInlineLabel(account)
}

/** The host's usage reading for an API account, matched to show it in the UI language. */
const HOST_USAGE_REASON = 'Billed by the API provider, which reports no usage limits.'

export function getApiProviderUsageReason(t: Translate = translate): string {
  return t(
    'accounts.apiProvider.usageReason',
    'Billed by the API provider, which reports no usage limits.'
  )
}

export function localizeApiProviderUsageReason(message: string, t: Translate = translate): string {
  return message === HOST_USAGE_REASON ? getApiProviderUsageReason(t) : message
}

export type ApiProviderField = 'name' | 'baseUrl' | 'model' | 'apiKey'

export type ApiProviderError = { field: ApiProviderField | null; message: string }

export function getApiProviderError(
  code: ApiProviderAccountErrorCode,
  t: Translate = translate
): ApiProviderError {
  switch (code) {
    case 'invalid-name':
      return {
        field: 'name',
        message: t('accounts.apiProvider.error.name', 'Enter a name of up to 120 characters.')
      }
    case 'invalid-model':
      return {
        field: 'model',
        message: t(
          'accounts.apiProvider.error.model',
          'Enter a model name of up to 200 characters.'
        )
      }
    case 'invalid-key':
      return {
        field: 'apiKey',
        message: t(
          'accounts.apiProvider.error.key',
          'Enter an API key of at most 1536 characters, without spaces or special characters.'
        )
      }
    case 'key-required':
      return {
        field: 'apiKey',
        message: t(
          'accounts.apiProvider.error.keyRequired',
          'Enter the API key again: a saved key is only sent to the address it was saved for.'
        )
      }
    case 'base-url-invalid':
      return {
        field: 'baseUrl',
        message: t(
          'accounts.apiProvider.error.urlInvalid',
          'Enter a valid base URL, such as https://api.example.com.'
        )
      }
    case 'base-url-insecure':
      return {
        field: 'baseUrl',
        message: t(
          'accounts.apiProvider.error.urlInsecure',
          'The base URL must use https. Only this computer may use http.'
        )
      }
    case 'base-url-not-plain':
      return {
        field: 'baseUrl',
        message: t(
          'accounts.apiProvider.error.urlNotPlain',
          'The base URL cannot contain a user name, password, query or fragment.'
        )
      }
    case 'host-unsupported':
      return {
        field: null,
        message: t(
          'accounts.apiProvider.error.hostUnsupported',
          'API provider accounts are not supported on this host. They need the macOS Keychain.'
        )
      }
    case 'key-store-failed':
      return {
        field: null,
        message: t(
          'accounts.apiProvider.error.keyStore',
          'The API key could not be saved in the macOS Keychain.'
        )
      }
    case 'codex-too-old':
      return {
        field: null,
        message: t(
          'accounts.apiProvider.error.codexTooOld',
          'API provider accounts need Codex 0.129.0 or later. Update Codex and try again.'
        )
      }
    case 'account-missing':
      return {
        field: null,
        message: t('accounts.apiProvider.error.missing', 'That account no longer exists.')
      }
    case 'not-api-account':
      return {
        field: null,
        message: t(
          'accounts.apiProvider.error.notApi',
          'That account is not an API provider account.'
        )
      }
    case 'account-broken':
      return {
        field: null,
        message: t(
          'accounts.apiProvider.error.broken',
          'This account is missing its key or its configuration. Edit and save it again.'
        )
      }
    case 'launch-settings-unreadable':
      return {
        field: null,
        message: t(
          'accounts.apiProvider.error.launchSettings',
          'The file passed to Claude with --settings could not be read, so it cannot be combined with this API provider account.'
        )
      }
    case 'save-failed':
      return { field: null, message: getApiProviderSaveFailedMessage(t) }
  }
}

export function getApiProviderSaveFailedMessage(t: Translate = translate): string {
  return t('accounts.apiProvider.error.saveFailed', 'The API provider account could not be saved.')
}

/** A refusal the host sent as fixed English, in the UI language; null for any other message. */
export function apiProviderRefusalText(message: string, t: Translate = translate): string | null {
  if (message === API_PROVIDER_ACCOUNT_SIGN_IN_MESSAGE) {
    return t(
      'accounts.apiProvider.error.noSignIn',
      'This account uses an API key and has no sign-in. Edit the account to change its key.'
    )
  }
  const code = (
    Object.keys(API_PROVIDER_ACCOUNT_ERROR_MESSAGES) as ApiProviderAccountErrorCode[]
  ).find((entry) => API_PROVIDER_ACCOUNT_ERROR_MESSAGES[entry] === message)
  return code ? getApiProviderError(code, t).message : null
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
