import { ApiProviderRefusalError } from '#shared/agent-accounts/api-provider-account'
import type { RpcContext } from '../../core'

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
    throw new ApiProviderRefusalError('paid-account-remote')
  }
}
