import { parseWslUncPath } from '../file-access/wsl-paths'

export type SwitchDestinationAccount = {
  id: string
  managedAuthRuntime?: 'host' | 'wsl'
  managedHomeRuntime?: 'host' | 'wsl'
  managedHomePath?: string
  apiProvider?: unknown
}

/** API accounts are billed per use, so automatic switching needs its own opt-in to move onto one. */
export const switchesToApiAccounts = (settings: {
  automaticAccountSwitching?: boolean
  automaticSwitchingToApiAccounts?: boolean
}): boolean =>
  settings.automaticAccountSwitching === true && settings.automaticSwitchingToApiAccounts === true

export const AUTOMATIC_API_SWITCH_OFF_MESSAGE = 'Automatic switching to API accounts is off.'

/** Why automatic switching may not move this host onto a saved account; undefined when it may.
 *  Every automatic picker and every "a switch is possible" hint asks this one question. */
export function switchDestinationBlock(
  account: SwitchDestinationAccount,
  paused: ReadonlySet<string>,
  apiAllowed = false
): 'other-runtime' | 'api-provider' | 'paused' | undefined {
  if (
    (account.managedAuthRuntime ?? account.managedHomeRuntime) === 'wsl' ||
    (account.managedHomePath !== undefined && parseWslUncPath(account.managedHomePath))
  ) {
    return 'other-runtime'
  }
  if (account.apiProvider && !apiAllowed) {
    return 'api-provider'
  }
  return paused.has(account.id) ? 'paused' : undefined
}

/** Whether any saved account other than the active one may take over. A paused active account
 *  can still be switched away from; it only stops being a destination. */
export function hasSwitchDestination(
  accounts: readonly SwitchDestinationAccount[],
  activeId: string | null | undefined,
  paused: ReadonlySet<string>,
  apiAllowed = false
): boolean {
  return accounts.some((a) => a.id !== activeId && !switchDestinationBlock(a, paused, apiAllowed))
}
