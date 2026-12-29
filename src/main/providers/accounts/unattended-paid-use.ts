import { switchesToApiAccounts } from '#shared/agent-accounts/switch-destination'
import type { AgentSessionRecord } from '#shared/agent-session/lifecycle/agent-session-record'
import type { AccountSwitchSettings } from './automatic-switch-reason'
import { hostSelectionId } from './host-account-mutation-queue'

type PaidUseSettings = Pick<
  AccountSwitchSettings,
  | 'automaticAccountSwitching'
  | 'automaticSwitchingToApiAccounts'
  | 'claudeManagedAccounts'
  | 'codexManagedAccounts'
> &
  Parameters<typeof hostSelectionId>[1]

/** Picking an API account agrees to new work and a person's own messages. Work Orca continues,
 *  retries or restores by itself needs both opt-ins, unless it already ran on that account. */
export function startsPaidUse(
  settings: PaidUseSettings,
  provider: string,
  account: { ranOn: string | null | undefined; runsOn?: string | null }
): boolean {
  if ((provider !== 'claude' && provider !== 'codex') || switchesToApiAccounts(settings)) {
    return false
  }
  const runsOn = account.runsOn === undefined ? hostSelectionId(provider, settings) : account.runsOn
  const accounts =
    provider === 'claude' ? settings.claudeManagedAccounts : settings.codexManagedAccounts
  return (
    runsOn !== account.ranOn && accounts?.find(({ id }) => id === runsOn)?.apiProvider !== undefined
  )
}

/** Whether the next turn of this chat would be the first one that an API account bills. */
export const chatStartsPaidUse = (
  settings: PaidUseSettings,
  { provider, location, launchedAccount }: AgentSessionRecord
): boolean =>
  location.wslDistro === null &&
  startsPaidUse(settings, provider, {
    ranOn: launchedAccount?.apiProvider ? launchedAccount.accountId : undefined
  })
