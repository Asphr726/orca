import { join } from 'node:path'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { withManagedAccountDisplayName } from '#shared/agent-accounts/managed-account-display-names'
import type { CodexManagedAccount } from '#shared/agent-accounts/managed-account-types'
import { parseCodexCliVersion } from '#shared/agent-launch/startup/codex-cli-installation'
import { hasReachedAppVersion } from '#shared/app-lifecycle/identity/app-version'
import type { CodexAccountSelection } from '../../../codex-accounts/account-management/codex-account-selection'
import type { CodexConfigMirror } from '../../../codex-accounts/managed-homes/codex-config-mirror'
import type { CodexManagedHomeLifecycle } from '../../../codex-accounts/managed-homes/codex-managed-home-lifecycle'
import type { CodexManagedHomePath } from '../../../codex-accounts/managed-homes/codex-managed-home-path'
import { resolveCodexCommandAsync } from '../../../codex-cli/command'
import type { Store } from '../../../persistence/loading-store/store'
import type { ApiProviderAccountHost } from './api-provider-account-operations'
import { writeCodexApiProviderHome } from './codex-api-provider-home'

/** The first release that reads a provider's key from a command. */
const MINIMUM_CODEX_VERSION = '0.118.0'

/** Refuses only a version known to be older; a missing or unreadable Codex may be installed later. */
async function assertCodexReadsKeyFromCommand(): Promise<void> {
  const { probeCodexVersion } =
    await import('../../../codex/trust/hooks/codex-hook-trust-derivation')
  const output = await resolveCodexCommandAsync()
    .then(probeCodexVersion)
    .catch(() => null)
  const version = parseCodexCliVersion(output)
  if (version && !hasReachedAppVersion(version, MINIMUM_CODEX_VERSION)) {
    throw new ApiProviderAccountError('codex-too-old')
  }
}

export function codexApiProviderAccountHost(deps: {
  store: Pick<Store, 'getSettings' | 'flushPendingOrThrowAsync'>
  selection: Pick<CodexAccountSelection, 'saveSettings'>
  configMirror: Pick<CodexConfigMirror, 'safeSyncIntoManagedHome'>
  managedHomePaths: Pick<CodexManagedHomePath, 'ensureForReauthentication' | 'getRoot'>
  managedHomes: Pick<CodexManagedHomeLifecycle, 'create' | 'safeRemove'>
}): ApiProviderAccountHost {
  const find = (id: string): CodexManagedAccount | undefined =>
    deps.store.getSettings().codexManagedAccounts.find((entry) => entry.id === id)
  return {
    agent: 'codex',
    find,
    assertSupported: assertCodexReadsKeyFromCommand,
    prepareHome: async (id) => {
      const saved = find(id)
      return saved
        ? await deps.managedHomePaths.ensureForReauthentication(saved)
        : (await deps.managedHomes.create(id, { runtime: 'host' })).managedHomePath
    },
    removeHome: (id) =>
      deps.managedHomes.safeRemove(join(deps.managedHomePaths.getRoot(), id, 'home'), id),
    flush: () =>
      deps.store.flushPendingOrThrowAsync({ drainToStableGeneration: false, trackedOnly: true }),
    writeHome: async (home, account) => {
      // Before the sync, which would otherwise treat this as an ordinary account's home.
      writeCodexApiProviderHome(home, account)
      await deps.configMirror.safeSyncIntoManagedHome(home, undefined, account.id)
    },
    commit: ({ id, email, apiProvider }, home) => {
      const settings = deps.store.getSettings()
      const now = Date.now()
      const saved = find(id)
      const account: CodexManagedAccount = {
        id,
        email,
        apiProvider,
        // Keep the saved spelling: running panes are matched to their account by it.
        managedHomePath: saved?.managedHomePath ?? home,
        managedHomeRuntime: 'host',
        wslDistro: null,
        wslLinuxHomePath: null,
        providerAccountId: null,
        workspaceLabel: null,
        workspaceAccountId: null,
        createdAt: saved?.createdAt ?? now,
        updatedAt: now,
        lastAuthenticatedAt: now
      }
      // The name in the form replaces an earlier rename.
      const names = withManagedAccountDisplayName(
        settings.managedAccountDisplayNames,
        'codex',
        id,
        null
      )
      deps.selection.saveSettings({
        codexManagedAccounts: saved
          ? settings.codexManagedAccounts.map((entry) => (entry === saved ? account : entry))
          : [...settings.codexManagedAccounts, account],
        ...(names ? { managedAccountDisplayNames: names } : {})
      })
    }
  }
}
