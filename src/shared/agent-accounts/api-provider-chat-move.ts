import {
  isLegacyAgentSessionAccountHome,
  type AgentSessionAccountHome
} from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import { isApiProviderHome, readApiProviderHome } from '#shared/agent-accounts/api-provider-home'

export type ApiProviderChatLaunch = {
  /** The model of the API account this launch runs on. */
  apiModel?: string
  /** The chat last ran on another account and one of the two is an API account. */
  changesProvider?: true
}

function pathOf(home: AgentSessionAccountHome): string | null {
  return isLegacyAgentSessionAccountHome(home) ? home.path : null
}

export async function apiProviderChatLaunch(
  record: Pick<AgentSessionRecord, 'accountHome' | 'launchedAccount' | 'providerHandleChain'>,
  home: string
): Promise<ApiProviderChatLaunch> {
  const apiModel = (await isApiProviderHome(home))
    ? (await readApiProviderHome(home))?.model
    : undefined
  const launched = record.launchedAccount
  const last = pathOf(launched?.accountHome ?? record.accountHome)
  const same =
    last !== null &&
    normalizeRuntimePathForComparison(last) === normalizeRuntimePathForComparison(home)
  const ranBefore = launched !== undefined || record.providerHandleChain.length > 0
  // The saved flag outlives a removed account's home.
  const wasApi = launched?.apiProvider === true || (await isApiProviderHome(last))
  return {
    ...(apiModel ? { apiModel } : {}),
    ...(ranBefore && !same && (apiModel !== undefined || wasApi)
      ? { changesProvider: true as const }
      : {})
  }
}
