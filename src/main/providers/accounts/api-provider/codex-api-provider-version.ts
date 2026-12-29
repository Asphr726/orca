import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { parseCodexCliVersion } from '#shared/agent-launch/startup/codex-cli-installation'
import { hasReachedAppVersion } from '#shared/app-lifecycle/identity/app-version'
import { resolveCodexCommandAsync } from '../../../codex-cli/command'

/** The first release that ignores a project's own `model_providers`, which could take the key. */
const MINIMUM_CODEX_VERSION = '0.129.0'

/** Only a good answer is kept: a wrapper script can stay the same while its Codex is updated. */
let acceptedBinary: string | null = null

/** Refuses only a version known to be older; a missing or unreadable Codex may be installed later. */
export async function assertCodexProtectsApiKey(): Promise<void> {
  const { fingerprintCodex, probeCodexVersion } =
    await import('../../../codex/trust/hooks/codex-hook-trust-derivation')
  const command = await resolveCodexCommandAsync().catch(() => null)
  const binary = command && (await fingerprintCodex(command))
  if (!binary || binary === acceptedBinary) {
    return
  }
  const version = parseCodexCliVersion(await probeCodexVersion(command).catch(() => null))
  if (!version) {
    return
  }
  if (!hasReachedAppVersion(version, MINIMUM_CODEX_VERSION)) {
    throw new ApiProviderAccountError('codex-too-old')
  }
  acceptedBinary = binary
}
