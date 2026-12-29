import type { RpcContext } from '../../core'

export const PAID_ACCOUNT_SELECTED_REMOTELY_MESSAGE =
  'This account is billed by its API provider. Select it on the computer that runs Orca.'

/** A phone or paired client cannot show that an API account's use is billed, so it may not pick one. */
export function refusePaidAccountSelection(
  { clientKind, runtime }: Pick<RpcContext, 'clientKind' | 'runtime'>,
  provider: 'claude' | 'codex',
  accountId: string | null
): void {
  if (clientKind === undefined || accountId === null) {
    return
  }
  const settings = runtime.requireStore().getSettings()
  const accounts =
    provider === 'claude' ? settings.claudeManagedAccounts : settings.codexManagedAccounts
  if (accounts?.find((account) => account.id === accountId)?.apiProvider) {
    throw new Error(PAID_ACCOUNT_SELECTED_REMOTELY_MESSAGE)
  }
}
