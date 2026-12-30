import { isLegacySharedCodexHome } from '#shared/ai-vault/resume/ai-vault-resume-preparation'
import {
  applyCodexDaemonOverride,
  codexDaemonSocketPathExceedsLimit,
  stripCodexDaemonOverride
} from '../shared-server/codex-daemon-socket-path-guard'
import {
  applyCodexManagedAuthStore,
  stripCodexManagedAuthStore
} from '../toml/config-toml-managed-auth-store'
import {
  applyCodexSharedSqliteHome,
  readCodexSharedSqliteHome,
  stripCodexSharedSqliteHome
} from '../toml/config-toml-shared-sqlite-home'
import { carryCodexApiProviderConfig } from '../../../providers/accounts/api-provider/codex-api-provider-config'

/**
 * Values the managed home owns: never mirrored from, or promoted to, the user's own config.
 * A mirror only carries forward the history link pass's sqlite_home and an API account's provider.
 */
export function applyRuntimeOwnedConfig(
  config: string,
  runtimeHomePath: string,
  previousConfig: string | null
): string {
  return applyMeasuredRuntimeOwnedConfig(
    config,
    runtimeHomePath,
    previousConfig,
    codexDaemonSocketPathExceedsLimit(runtimeHomePath)
  )
}

/** `applyRuntimeOwnedConfig` for a caller that already measured the home's daemon socket path. */
export function applyMeasuredRuntimeOwnedConfig(
  config: string,
  runtimeHomePath: string,
  previousConfig: string | null,
  daemonSocketPathExceedsLimit: boolean
): string {
  // The shared home runs on the user's own login, so it keeps the store the user chose; every other target is an account home.
  const ownAuthStore = isLegacySharedCodexHome(runtimeHomePath)
    ? stripCodexManagedAuthStore
    : applyCodexManagedAuthStore
  return applyCodexSharedSqliteHome(
    carryCodexApiProviderConfig(
      ownAuthStore(applyCodexDaemonOverride(config, runtimeHomePath, daemonSocketPathExceedsLimit)),
      previousConfig ?? ''
    ),
    readCodexSharedSqliteHome(previousConfig ?? '')
  )
}

/** True when removing every Orca-owned guard line leaves no user settings behind. */
export function isOnlyCodexRuntimeOwnedConfig(config: string): boolean {
  return (
    stripCodexSharedSqliteHome(
      stripCodexManagedAuthStore(stripCodexDaemonOverride(config))
    ).trim() === ''
  )
}
