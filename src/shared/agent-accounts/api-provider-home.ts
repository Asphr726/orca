import { readFile } from 'node:fs/promises'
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
export async function readApiProviderHome(home: string): Promise<ApiProviderHome | null> {
  let text: string
  try {
    text = await readFile(join(home, API_PROVIDER_ACCOUNT_FILE), 'utf8')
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

const revisionOf = (account: ApiProviderHome): string =>
  JSON.stringify([account.keyAccount, account.baseUrl, account.model])

/** Changes with whatever a running agent took from the account; null for an ordinary home. */
export async function apiProviderHomeRevision(home: string): Promise<string | null> {
  try {
    const account = await readApiProviderHome(home)
    return account && revisionOf(account)
  } catch {
    return 'unreadable'
  }
}

/** Agents run in the process that edits accounts, so its own edits are all a running one can miss. */
const editedRevisions = new Map<string, string | null>()

/** `account` is null once the account is removed. */
export function noteApiProviderAccountEdit(
  accountId: string,
  account: ApiProviderHome | null
): void {
  editedRevisions.set(accountId, account && revisionOf(account))
}

export function isApiProviderRevisionOutdated(launched: string): boolean {
  const accountId = /^\["([^."]+)\./.exec(launched)?.[1]
  const edited = accountId === undefined ? undefined : editedRevisions.get(accountId)
  return edited !== undefined && edited !== launched
}

/** For reads that must not throw: an unreadable marker still means the home is not an ordinary one. */
export async function isApiProviderHome(home: string | null | undefined): Promise<boolean> {
  if (!home || parseWslUncPath(home)) {
    return false
  }
  try {
    return (await readApiProviderHome(home)) !== null
  } catch {
    return true
  }
}
