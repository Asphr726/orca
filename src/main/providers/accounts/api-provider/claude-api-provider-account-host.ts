import type {
  ClaudeAccountRuntime,
  ClaudeAccountSelection,
  ClaudeAccountStore
} from '../../../claude-accounts/selection/claude-account-selection'
import { withManagedAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import type { ClaudeManagedAccount } from '#shared/agent-accounts/managed-account-types'
import type { ApiProviderAccountHost } from './api-provider-account-operations'
import { writeClaudeApiProviderHome } from './claude-api-provider-home'

const HOST = { runtime: 'host' } as const

export function claudeApiProviderAccountHost(deps: {
  store: ClaudeAccountStore
  runtimeAuth: Pick<ClaudeAccountRuntime, 'prepareAccountFolder' | 'removeAccountFolder'>
  selection: Pick<ClaudeAccountSelection, 'findAccount' | 'saveSettings'>
}): ApiProviderAccountHost {
  return {
    agent: 'claude',
    find: (id) => deps.selection.findAccount(id),
    prepareHome: async (id) => (await deps.runtimeAuth.prepareAccountFolder(id, HOST)).readPath,
    removeHome: (id) => deps.runtimeAuth.removeAccountFolder(id, HOST),
    writeHome: writeClaudeApiProviderHome,
    flush: async () =>
      deps.store.flushPendingOrThrowAsync?.({ drainToStableGeneration: false, trackedOnly: true }),
    commit: ({ id, email, apiProvider }, home) => {
      const settings = deps.store.getSettings()
      const now = Date.now()
      const saved = settings.claudeManagedAccounts.find((entry) => entry.id === id)
      const account: ClaudeManagedAccount = {
        id,
        email,
        apiProvider,
        managedAuthPath: home,
        managedAuthRuntime: 'host',
        wslDistro: null,
        wslLinuxAuthPath: null,
        // Released phone apps reject the whole list for any other value.
        authMethod: 'unknown',
        organizationUuid: null,
        organizationName: null,
        createdAt: saved?.createdAt ?? now,
        updatedAt: now,
        lastAuthenticatedAt: now
      }
      // The name in the form replaces an earlier rename.
      const names = withManagedAccountDisplayName(
        settings.managedAccountDisplayNames,
        'claude',
        id,
        null
      )
      deps.selection.saveSettings({
        claudeManagedAccounts: saved
          ? settings.claudeManagedAccounts.map((entry) => (entry === saved ? account : entry))
          : [...settings.claudeManagedAccounts, account],
        ...(names ? { managedAccountDisplayNames: names } : {})
      })
    }
  }
}
