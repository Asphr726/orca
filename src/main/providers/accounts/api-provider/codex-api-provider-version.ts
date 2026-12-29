import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { extractExecutableToken } from '#shared/agent-launch/installation/managed-agent-command-token'
import { parseCodexCliVersion } from '#shared/agent-launch/startup/codex-cli-installation'
import { hasReachedAppVersion } from '#shared/app-lifecycle/identity/app-version'
import { hasExplicitTuiLaunchCommand } from '#shared/agent-launch/startup/tui-agent-launch-command-override'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import { resolveExecutableCommandAsync } from '#shared/shell/command-resolution/node-cli-command-async-resolution'
import { resolveCodexCommandAsync } from '../../../codex-cli/command'

/** The first release that ignores a project's own `model_providers`, which could take the key. */
const MINIMUM_CODEX_VERSION = '0.129.0'

export type CodexCommandSettings = Partial<
  Pick<GlobalSettings, 'agentCmdOverrides' | 'agentDefaultEnv'>
>

type CodexInvocation = { command: string; prefixArgs: string[] }

async function launchedCodex(settings: CodexCommandSettings): Promise<CodexInvocation | null> {
  if (!hasExplicitTuiLaunchCommand(settings, 'codex')) {
    return { command: await resolveCodexCommandAsync(), prefixArgs: [] }
  }
  const { resolveStructuredAgentCommandAsync } =
    await import('../../../native-chat/agent-launch/structured-agent-command-resolution')
  try {
    return await resolveStructuredAgentCommandAsync('codex', settings)
  } catch {
    // A terminal also runs commands with shell syntax, which chats refuse.
    const program = extractExecutableToken(settings.agentCmdOverrides?.codex)
    const env = settings.agentDefaultEnv?.codex
    const command =
      program && (await resolveExecutableCommandAsync(program, { pathEnv: env?.PATH ?? env?.Path }))
    return command ? { command, prefixArgs: [] } : null
  }
}

/** Only a good answer is kept: a wrapper script can stay the same while its Codex is updated. */
let acceptedBinary: string | null = null

/** Refuses only a version known to be older; a missing or unreadable Codex may be installed later. */
export async function assertCodexProtectsApiKey(settings: CodexCommandSettings): Promise<void> {
  const { fingerprintCodex, probeCodexVersion } =
    await import('../../../codex/trust/hooks/codex-hook-trust-derivation')
  const launched = await launchedCodex(settings).catch(() => null)
  const fingerprint = launched && (await fingerprintCodex(launched.command))
  if (!fingerprint) {
    return
  }
  const binary = JSON.stringify([fingerprint, ...launched.prefixArgs])
  if (binary === acceptedBinary) {
    return
  }
  const version = parseCodexCliVersion(
    await probeCodexVersion(launched.command, launched.prefixArgs).catch(() => null)
  )
  if (!version) {
    return
  }
  if (!hasReachedAppVersion(version, MINIMUM_CODEX_VERSION)) {
    throw new ApiProviderAccountError('codex-too-old')
  }
  acceptedBinary = binary
}
