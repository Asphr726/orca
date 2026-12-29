import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  ApiProviderAccountError,
  normalizeApiProviderBaseUrl,
  parseApiProviderDetails,
  parseApiProviderKey,
  parseApiProviderModel,
  sameApiProviderOrigin,
  type AddApiProviderAccountInput,
  type ApiProviderAccountResult,
  type ApiProviderAgent,
  type ApiProviderTestResult,
  type ManagedAccountApiProvider,
  type TestApiProviderAccountInput,
  type UpdateApiProviderAccountInput
} from '#shared/agent-accounts/api-provider-account'
import { apiProviderHomeMatches } from './api-provider-account-check'
import {
  apiProviderKeyAccount,
  noteApiProviderAccountEdit,
  type ApiProviderAccountRecord
} from '#shared/agent-accounts/api-provider-home'
import {
  apiProviderKeyStore,
  forgetApiProviderKey,
  requireApiProviderKeyStore,
  saveApiProviderKey
} from './api-provider-key-store'
import { testApiProviderConnection } from './api-provider-connection-test'

export type SavedApiProviderAccount = ApiProviderAccountRecord & {
  apiProvider: ManagedAccountApiProvider
}

/** What one agent's accounts service supplies; everything else is the same for both agents. */
export type ApiProviderAccountHost = {
  agent: ApiProviderAgent
  find: (accountId: string) => ApiProviderAccountRecord | undefined
  assertSupported?: () => Promise<void>
  /** Creates the account's home, or restores a missing one. */
  prepareHome: (accountId: string) => Promise<string>
  removeHome: (accountId: string) => Promise<void>
  writeHome: (home: string, account: ApiProviderAccountRecord) => void | Promise<void>
  /** Saves the record, adding it when it is new. */
  commit: (account: SavedApiProviderAccount, home: string) => void
  /** Resolves once saved records are on disk; absent when the store cannot say. */
  flush?: () => Promise<void>
}

const keyAccountOf = ({ id, apiProvider }: SavedApiProviderAccount): string =>
  apiProviderKeyAccount(id, apiProvider.keyRevision)

function requireApiAccount(
  host: Pick<ApiProviderAccountHost, 'find'>,
  id: string
): SavedApiProviderAccount {
  const account = host.find(id)
  if (!account) {
    throw new ApiProviderAccountError('account-missing')
  }
  const { apiProvider } = account
  if (!apiProvider) {
    throw new ApiProviderAccountError('not-api-account')
  }
  return { ...account, apiProvider }
}

async function writeCheckedHome(
  host: ApiProviderAccountHost,
  home: string,
  account: SavedApiProviderAccount
): Promise<void> {
  await host.writeHome(home, account)
  if (!(await apiProviderHomeMatches(host.agent, home, account))) {
    throw new ApiProviderAccountError('save-failed')
  }
}

function commitAccount(
  host: ApiProviderAccountHost,
  home: string,
  account: SavedApiProviderAccount
): void {
  try {
    host.commit(account, home)
  } catch (error) {
    // Settings can commit before a listener throws; undoing files then would strand the record.
    const saved = host.find(account.id)
    if (
      saved?.email !== account.email ||
      !isDeepStrictEqual(saved.apiProvider, account.apiProvider)
    ) {
      throw error
    }
    console.warn('[api-provider] A settings listener failed after the account was saved:', error)
  }
}

/** A crash must not leave a record on disk that names an item already removed. */
async function savedOnDisk(host: ApiProviderAccountHost): Promise<boolean> {
  try {
    await host.flush?.()
    return true
  } catch (error) {
    console.warn('[api-provider] The account is not on disk yet:', error)
    return false
  }
}

export async function addApiProviderAccount(
  host: ApiProviderAccountHost,
  input: AddApiProviderAccountInput
): Promise<void> {
  const { name, ...endpoint } = parseApiProviderDetails(host.agent, input)
  const key = parseApiProviderKey(input.apiKey)
  requireApiProviderKeyStore()
  await host.assertSupported?.()
  const account: SavedApiProviderAccount = {
    id: randomUUID(),
    email: name,
    apiProvider: { ...endpoint, keyRevision: randomUUID() }
  }
  await saveApiProviderKey(keyAccountOf(account), key)
  try {
    const home = await host.prepareHome(account.id)
    await writeCheckedHome(host, home, account)
    commitAccount(host, home, account)
  } catch (error) {
    await host
      .removeHome(account.id)
      .catch(() => console.warn('[api-provider] An unfinished account folder was not removed.'))
    await forgetApiProviderKey(keyAccountOf(account))
    throw error
  }
  await savedOnDisk(host)
}

/** Agents cache a key by the command that reads it, so a new address always gets a new item.
 *  True when running agents hold an outdated configuration. */
export async function updateApiProviderAccount(
  host: ApiProviderAccountHost,
  input: UpdateApiProviderAccountInput
): Promise<boolean> {
  const previous = requireApiAccount(host, input.accountId)
  const { name, ...endpoint } = parseApiProviderDetails(host.agent, input)
  const newKey = input.apiKey === undefined ? null : parseApiProviderKey(input.apiKey)
  if (!newKey && !sameApiProviderOrigin(endpoint.baseUrl, previous.apiProvider.baseUrl)) {
    throw new ApiProviderAccountError('key-required')
  }
  const store = requireApiProviderKeyStore()
  await host.assertSupported?.()
  const key = newKey ?? (await readSavedKey(store.read, previous))
  const keepsItem = !newKey && endpoint.baseUrl === previous.apiProvider.baseUrl
  const next: SavedApiProviderAccount = {
    id: previous.id,
    email: name,
    apiProvider: {
      ...endpoint,
      keyRevision: keepsItem ? previous.apiProvider.keyRevision : randomUUID()
    }
  }
  if (!keepsItem) {
    await saveApiProviderKey(keyAccountOf(next), key)
  }
  let home: string | null = null
  try {
    home = await host.prepareHome(previous.id)
    await writeCheckedHome(host, home, next)
    commitAccount(host, home, next)
  } catch (error) {
    try {
      if (home !== null) {
        await host.writeHome(home, previous)
      }
    } catch {
      // A half-restored home fails its launch check, so it cannot run on a mixed account.
      console.warn('[api-provider] The account folder could not be restored.')
    }
    if (!keepsItem) {
      await forgetApiProviderKey(keyAccountOf(next))
    }
    throw error
  }
  if ((await savedOnDisk(host)) && !keepsItem) {
    await forgetApiProviderKey(keyAccountOf(previous))
  }
  return !isDeepStrictEqual(next.apiProvider, previous.apiProvider)
}

async function readSavedKey(
  read: (keyAccount: string) => Promise<string | null>,
  account: SavedApiProviderAccount
): Promise<string> {
  const key = await read(keyAccountOf(account)).catch(() => {
    throw new ApiProviderAccountError('key-store-failed')
  })
  if (!key) {
    throw new ApiProviderAccountError('key-required')
  }
  return key
}

/** A saved key goes to its own saved address only; anything else needs the key typed again. */
export async function testApiProviderAccount(
  host: Pick<ApiProviderAccountHost, 'agent' | 'find'>,
  input: TestApiProviderAccountInput
): Promise<ApiProviderTestResult> {
  const account = input.accountId ? requireApiAccount(host, input.accountId) : null
  const baseUrl = normalizeApiProviderBaseUrl(
    host.agent,
    input.baseUrl ?? account?.apiProvider.baseUrl ?? ''
  )
  const model = parseApiProviderModel(input.model ?? account?.apiProvider.model ?? '')
  let key: string
  if (input.apiKey !== undefined) {
    key = parseApiProviderKey(input.apiKey)
  } else if (account && baseUrl === account.apiProvider.baseUrl) {
    key = await readSavedKey(apiProviderKeyStore().read, account)
  } else {
    throw new ApiProviderAccountError('key-required')
  }
  return testApiProviderConnection(
    host.agent,
    { baseUrl, model, key },
    input.sendTestMessage === true
  )
}

export async function removeApiProviderKeyOf(
  account: ApiProviderAccountRecord | undefined
): Promise<void> {
  if (account?.apiProvider) {
    noteApiProviderAccountEdit(account.id, null)
    await forgetApiProviderKey(apiProviderKeyAccount(account.id, account.apiProvider.keyRevision))
  }
}

/** IPC carries an error's text only, so callers get the code as a value. */
export async function apiProviderAccountResult<T>(
  operation: () => Promise<T>
): Promise<ApiProviderAccountResult<T>> {
  try {
    return { ok: true, value: await operation() }
  } catch (error) {
    const known =
      error instanceof ApiProviderAccountError ? error : new ApiProviderAccountError('save-failed')
    if (known !== error) {
      console.warn('[api-provider] An account change failed:', error)
    }
    return { ok: false, code: known.code, message: known.message }
  }
}
