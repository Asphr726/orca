import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import { claudeTranscriptConfigDir } from '#shared/agent-accounts/claude/claude-pane-account-folder'
import { claudeProfileHomeAccountId } from '../../../claude-accounts/profiles/claude-profile-paths'
import { getOrcaUserDataPath } from '../../../codex/configuration/homes/codex-home-paths'
import { startsPaidUse } from '../../../providers/accounts/unattended-paid-use'
import { peekTerminalPaneAccount } from '../../../pty/pane/terminal-pane-account-registry'
import type { OrcaRuntimeService } from '../../orca-runtime'

export type ResumedTerminal = {
  agent: TuiAgent
  paneKey: string
  /** The conversation's file as its last terminal reported it. */
  transcriptPath?: string
  /** The terminal it ran in before, when that is known. */
  previousPtyId?: string
}

/** Whether a resumed terminal came back on an API account it did not run on before, or may have. */
export function resumedTerminalStartsPaidUse(
  runtime: OrcaRuntimeService,
  { agent, paneKey, transcriptPath, previousPtyId }: ResumedTerminal
): boolean {
  const settings = runtime.parts.host.requireStore().getSettings()
  if (agent === 'claude') {
    // Claude resumes on the selected account; its hooks may still name the folder it left.
    const folder = claudeTranscriptConfigDir(transcriptPath)
    return startsPaidUse(settings, agent, {
      ranOn: folder && claudeProfileHomeAccountId(getOrcaUserDataPath(), folder)
    })
  }
  if (agent !== 'codex') {
    return false
  }
  const { adapters } = runtime.parts.usageLimits.getAutomaticSwitchRuntime()
  const terminal = adapters.get(agent)?.terminal
  const pane = terminal?.paneForKey?.(paneKey)
  const previous = previousPtyId ? peekTerminalPaneAccount(previousPtyId) : null
  return startsPaidUse(settings, agent, {
    runsOn: pane ? terminal?.paneAccount(pane) : undefined,
    ranOn: previous?.provider === agent ? previous.accountId : undefined
  })
}
