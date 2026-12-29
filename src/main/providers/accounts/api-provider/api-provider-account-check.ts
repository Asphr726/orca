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
import { assertCodexProtectsApiKey, type CodexCommandSettings } from './codex-api-provider-version'

/** The home's files name exactly this account's address, model and key. Never throws. */
export const apiProviderHomeMatches = (
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord
): Promise<boolean> =>
  (agent === 'claude' ? claudeApiProviderHomeMatches : codexApiProviderHomeMatches)(
    home,
    account
  ).catch(() => false)

const homeChecks = new Map<string, boolean>()

/** What no launch restores by itself, remembered for the summaries, which cannot wait for files. */
async function checkApiProviderHome(
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord
): Promise<void> {
  const intact = await (
    agent === 'claude' ? claudeApiProviderHomeMatches : codexApiProviderHomeIntact
  )(home, account).catch(() => false)
  homeChecks.set(apiProviderHomeOf(agent, account).keyAccount, intact)
}

const KEY_CHECK_MS = 60_000
const keyChecks = new Map<string, { present: boolean; at: number }>()

async function hasApiProviderKey(keyAccount: string): Promise<boolean> {
  const present = await apiProviderKeyStore().has(keyAccount)
  keyChecks.set(keyAccount, { present, at: Date.now() })
  return present
}

/** Checks accounts for the next summaries; each saved key is looked up at most once a minute. */
export async function checkApiProviderAccounts<Account extends ApiProviderAccountRecord>(
  agent: ApiProviderAgent,
  accounts: readonly Account[],
  homeOf: (account: Account) => string
): Promise<void> {
  if (!apiProviderKeyStore().supported()) {
    return
  }
  await Promise.all(
    accounts.map(async (account) => {
      if (!account.apiProvider) {
        return
      }
      await checkApiProviderHome(agent, homeOf(account), account)
      const { keyAccount } = apiProviderHomeOf(agent, account)
      const checked = keyChecks.get(keyAccount)
      if (!checked || Date.now() - checked.at >= KEY_CHECK_MS) {
        // A locked Keychain proves nothing about the key.
        await hasApiProviderKey(keyAccount).catch(() => undefined)
      }
    })
  )
}

export const isApiProviderHomeIntact = (
  agent: ApiProviderAgent,
  account: ApiProviderAccountRecord
): boolean => homeChecks.get(apiProviderHomeOf(agent, account).keyAccount) !== false

/** Whether the account needs editing before it can run, as far as the last check tells. */
export function isApiProviderAccountBroken(
  agent: ApiProviderAgent,
  account: ApiProviderAccountRecord
): boolean {
  if (!account.apiProvider) {
    return false
  }
  const { keyAccount } = apiProviderHomeOf(agent, account)
  return (
    !apiProviderKeyStore().supported() ||
    keyChecks.get(keyAccount)?.present === false ||
    !isApiProviderHomeIntact(agent, account)
  )
}

/** Does nothing for a login account; throws rather than letting an API account use another credential. */
export async function assertApiProviderAccountReady(
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord | undefined,
  settings: CodexCommandSettings
): Promise<void> {
  if (!account?.apiProvider) {
    return
  }
  if (!apiProviderKeyStore().supported()) {
    throw new ApiProviderAccountError('host-unsupported')
  }
  if (agent === 'codex') {
    await assertCodexProtectsApiKey(settings)
    // The check below refuses whatever could not be restored.
    await restoreCodexApiProviderConfig(home).catch(() => undefined)
  }
  const { keyAccount } = apiProviderHomeOf(agent, account)
  const ready =
    (await apiProviderHomeMatches(agent, home, account)) &&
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
