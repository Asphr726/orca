import { isDeepStrictEqual } from 'node:util'
import { readApiProviderHome, type ApiProviderHome } from '#shared/agent-accounts/api-provider-home'
import {
  ApiProviderAccountError,
  normalizeApiProviderBaseUrl
} from '#shared/agent-accounts/api-provider-account'
import { requireApiProviderKeyStore } from './api-provider-key-store'
import { startCodexGoalHttp } from './codex-goal-http'

export async function openCodexGoalRoute(
  home: string,
  resolve: (path: string) => ApiProviderHome | undefined
) {
  const account = resolve(home)
  if (
    !account ||
    account.agent !== 'codex' ||
    !isDeepStrictEqual(account, await readApiProviderHome(home))
  ) {
    throw new ApiProviderAccountError('account-broken')
  }
  const current = () => isDeepStrictEqual(account, resolve(home))
  return startCodexGoalHttp({
    baseUrl: normalizeApiProviderBaseUrl('codex', account.baseUrl),
    readKey: async () => {
      if (!current()) {
        return null
      }
      const key = await requireApiProviderKeyStore().read(account.keyAccount)
      return current() ? key : null
    }
  })
}
