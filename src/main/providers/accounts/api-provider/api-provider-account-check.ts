import {
  ApiProviderAccountError,
  type ApiProviderAgent
} from '#shared/agent-accounts/api-provider-account'
import { apiProviderHomeOf, type ApiProviderAccountRecord } from './api-provider-home-marker'
import { apiProviderKeyStore } from './api-provider-key-store'
import { claudeApiProviderHomeMatches } from './claude-api-provider-home'
import {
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
    (await apiProviderKeyStore()
      .has(keyAccount)
      .catch(() => false))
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
