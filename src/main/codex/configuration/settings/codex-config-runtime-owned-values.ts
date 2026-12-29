import {
  applyCodexDaemonOverride,
  codexDaemonSocketPathExceedsLimit
} from '../shared-server/codex-daemon-socket-path-guard'
import {
  applyCodexSharedSqliteHome,
  readCodexSharedSqliteHome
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
  return applyCodexSharedSqliteHome(
    carryCodexApiProviderConfig(
      applyCodexDaemonOverride(config, runtimeHomePath, daemonSocketPathExceedsLimit),
      previousConfig ?? ''
    ),
    readCodexSharedSqliteHome(previousConfig ?? '')
  )
}
