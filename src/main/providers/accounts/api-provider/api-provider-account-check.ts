import {
  ApiProviderAccountError,
  type ApiProviderAgent
} from '#shared/agent-accounts/api-provider-account'
import {
  apiProviderHomeOf,
  type ApiProviderAccountRecord
} from '#shared/agent-accounts/api-provider-home'
import { apiProviderKeyStore } from './api-provider-key-store'
import { claudeApiProviderHomeMatches } from './claude-api-provider-home'
import {
  codexApiProviderHomeIntact,
  codexApiProviderHomeMatches,
  restoreCodexApiProviderConfig
} from './codex-api-provider-home'
import { assertCodexProtectsApiKey } from './codex-api-provider-version'

/** The home's files name exactly this account's address, model and key. Never throws. */
export function apiProviderHomeMatches(
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord
): boolean {
  try {
    return agent === 'claude'
      ? claudeApiProviderHomeMatches(home, account)
      : codexApiProviderHomeMatches(home, account)
  } catch {
    return false
  }
}

const KEY_CHECK_MS = 60_000
const keyChecks = new Map<string, { present: boolean; at: number }>()

async function hasApiProviderKey(keyAccount: string): Promise<boolean> {
  const present = await apiProviderKeyStore().has(keyAccount)
  keyChecks.set(keyAccount, { present, at: Date.now() })
  return present
}

/** Looks saved keys up for the next summaries, each at most once a minute. */
export async function checkApiProviderKeys(
  agent: ApiProviderAgent,
  accounts: readonly ApiProviderAccountRecord[]
): Promise<void> {
  if (!apiProviderKeyStore().supported()) {
    return
  }
  await Promise.all(
    accounts.flatMap((account) => {
      if (!account.apiProvider) {
        return []
      }
      const { keyAccount } = apiProviderHomeOf(agent, account)
      const checked = keyChecks.get(keyAccount)
      return checked && Date.now() - checked.at < KEY_CHECK_MS
        ? []
        : // A locked Keychain proves nothing about the key.
          [hasApiProviderKey(keyAccount).catch(() => undefined)]
    })
  )
}

/** Whether the account needs editing before it can run, as far as the last key check tells. */
export function isApiProviderAccountBroken(
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord
): boolean {
  if (!account.apiProvider) {
    return false
  }
  try {
    const { keyAccount } = apiProviderHomeOf(agent, account)
    return (
      !apiProviderKeyStore().supported() ||
      keyChecks.get(keyAccount)?.present === false ||
      !(agent === 'claude'
        ? claudeApiProviderHomeMatches(home, account)
        : codexApiProviderHomeIntact(home, account))
    )
  } catch {
    return true
  }
}

/** Does nothing for a login account; throws rather than letting an API account use another credential. */
export async function assertApiProviderAccountReady(
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord | undefined
): Promise<void> {
  if (!account?.apiProvider) {
    return
  }
  if (!apiProviderKeyStore().supported()) {
    throw new ApiProviderAccountError('host-unsupported')
  }
  if (agent === 'codex') {
    await assertCodexProtectsApiKey()
    restoreCodexApiProviderConfig(home, account)
  }
  const { keyAccount } = apiProviderHomeOf(agent, account)
  const ready =
    apiProviderHomeMatches(agent, home, account) &&
    (await hasApiProviderKey(keyAccount).catch(() => false))
  if (!ready) {
    throw new ApiProviderAccountError('account-broken')
  }
}

export const isApiProviderAccountReady = (
  ...args: Parameters<typeof assertApiProviderAccountReady>
): Promise<boolean> =>
  assertApiProviderAccountReady(...args).then(
    () => true,
    () => false
  )
