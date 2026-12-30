import { ApiProviderRefusalError } from '#shared/agent-accounts/api-provider-account'
import { InvalidArgumentError, type RpcContext } from '../../core'

const CONSENT_NEEDED =
  'This account is billed by its API provider for every use. If the person who pays agreed to that, run the command again with --allow-billed.'

/**
 * A phone or paired client cannot show that an API account's use is billed, so it may not pick one.
 * The local CLI also serves agents, so it must say that the person paying agreed.
 */
export function refusePaidAccountSelection(
  { clientKind, runtime }: Pick<RpcContext, 'clientKind' | 'runtime'>,
  provider: 'claude' | 'codex',
  { accountId, allowBilled }: { accountId: string | null; allowBilled?: true }
): void {
  if (accountId === null || (clientKind === undefined && allowBilled)) {
    return
  }
  const settings = runtime.parts.host.requireStore().getSettings()
  const accounts =
    provider === 'claude' ? settings.claudeManagedAccounts : settings.codexManagedAccounts
  if (accounts?.find((account) => account.id === accountId)?.apiProvider) {
    throw clientKind === undefined
      ? new InvalidArgumentError(CONSENT_NEEDED)
      : new ApiProviderRefusalError('paid-account-remote')
  }
}
