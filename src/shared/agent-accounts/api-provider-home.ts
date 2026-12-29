import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ApiProviderAccountError,
  type ApiProviderAgent,
  type ManagedAccountApiProvider
} from '#shared/agent-accounts/api-provider-account'
import { API_PROVIDER_ACCOUNT_FILE } from '#shared/agent-accounts/claude/claude-api-provider-files'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { parseWslUncPath } from '#shared/file-access/wsl-paths'
import { isPlainRecord } from '#shared/validation/plain-record'

export const API_PROVIDER_KEYCHAIN_SERVICE = 'Orca API Provider'

export function apiProviderKeyAccount(accountId: string, keyRevision: string): string {
  return `${accountId}.${keyRevision}`
}

/** In the home for config-sync workers, which know only home paths. The account record outranks it. */
export type ApiProviderHome = {
  version: 1
  agent: ApiProviderAgent
  name: string
  baseUrl: string
  model: string
  keyAccount: string
}

export type ApiProviderAccountRecord = {
  id: string
  email: string
  apiProvider?: ManagedAccountApiProvider
}

export function apiProviderHomeOf(
  agent: ApiProviderAgent,
  account: ApiProviderAccountRecord
): ApiProviderHome {
  if (!account.apiProvider) {
    throw new ApiProviderAccountError('not-api-account')
  }
  const { baseUrl, model, keyRevision } = account.apiProvider
  return {
    version: 1,
    agent,
    name: account.email,
    baseUrl,
    model,
    keyAccount: apiProviderKeyAccount(account.id, keyRevision)
  }
}

function isMarker(value: unknown): value is ApiProviderHome {
  return (
    isPlainRecord(value) &&
    value.version === 1 &&
    (value.agent === 'claude' || value.agent === 'codex') &&
    [value.name, value.baseUrl, value.model, value.keyAccount].every(
      (field) => typeof field === 'string' && field.length > 0
    )
  )
}

/** Null only when the home is proven not to be an API provider account's. */
export function readApiProviderHome(home: string): ApiProviderHome | null {
  let text: string
  try {
    text = readFileSync(join(home, API_PROVIDER_ACCOUNT_FILE), 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw new ApiProviderAccountError('account-broken')
  }
  try {
    const value: unknown = JSON.parse(text)
    if (isMarker(value)) {
      return value
    }
  } catch {}
  throw new ApiProviderAccountError('account-broken')
}

/** Changes with whatever a running agent took from the account; null for an ordinary home. */
export function apiProviderHomeRevision(home: string): string | null {
  try {
    const account = readApiProviderHome(home)
    return account && JSON.stringify([account.baseUrl, account.model, account.keyAccount])
  } catch {
    return 'unreadable'
  }
}

/** For reads that must not throw: an unreadable marker still means the home is not an ordinary one. */
export function isApiProviderHome(home: string | null | undefined): boolean {
  if (!home || parseWslUncPath(home)) {
    return false
  }
  try {
    return readApiProviderHome(home) !== null
  } catch {
    return true
  }
}
