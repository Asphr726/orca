import { isMacUserAgent } from '@/app-shell/platform/user-agent-platform'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import type { Translate } from '@/i18n/use-translate'
import type { AccountsPaneSectionModel } from '../accounts-pane-types'

/** Why API accounts can't be added, edited or tested from this view; undefined where they can.
 *  Their keys stay in this Mac's Keychain, so no other host or client may handle one. */
export function getApiAccountUnsupportedReason(
  {
    isRemoteAccountScope,
    accountRuntime
  }: Pick<AccountsPaneSectionModel, 'isRemoteAccountScope' | 'accountRuntime'>,
  t: Translate
): string | undefined {
  if (isWebClientLocation()) {
    return t(
      'accounts.apiProvider.unsupported.webClient',
      'Manage API accounts in the Orca app on the computer that runs your agents.'
    )
  }
  if (isRemoteAccountScope) {
    return t(
      'accounts.apiProvider.unsupported.remoteHost',
      'Manage API accounts in Orca on that server.'
    )
  }
  if (accountRuntime.runtime === 'wsl') {
    return t('accounts.apiProvider.unsupported.wsl', 'API accounts are not supported in WSL.')
  }
  return isMacUserAgent()
    ? undefined
    : t(
        'accounts.apiProvider.unsupported.platform',
        'API accounts need macOS, where the key is kept in the Keychain.'
      )
}

/** Why an API account can't be picked from here, or null. Hosts refuse paid selections from paired clients. */
export function getApiAccountSelectElsewhereReason(
  isRemoteAccountScope: boolean,
  t: Translate
): string | null {
  return isRemoteAccountScope || isWebClientLocation()
    ? t('accounts.apiProvider.selectOnHost', 'Select it on the computer that runs Orca.')
    : null
}
