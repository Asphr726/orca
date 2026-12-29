import type { ClaudeRateLimitAccountsState } from '../../../../../../shared/agent-accounts/managed-account-types'
import { getManagedAccountPrimaryLabel } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import type { Translate } from '@/i18n/use-translate'
import {
  formatClaudeMismatchedLogin,
  getClaudeAccountOrganizationLabel
} from '@/lib/provider-accounts/claude-account-label'
import { getProviderAccountRuntime } from '../../../provider-accounts/provider-account-visibility'
import {
  apiProviderDetail,
  isBrokenApiProviderAccount
} from '@/lib/provider-accounts/api-provider-account-copy'
import {
  formatLastSignedIn,
  getClaudeAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'

export function claudeAccountRowCopy({
  account,
  plan,
  scopeRuntimeLabel,
  isRemoteScope,
  t,
  intlLocale
}: {
  account: ClaudeRateLimitAccountsState['accounts'][number]
  plan: string | null
  scopeRuntimeLabel: string
  isRemoteScope: boolean
  t: Translate
  intlLocale?: string
}) {
  const isWsl = getProviderAccountRuntime(account).runtime === 'wsl'
  const name = getManagedAccountPrimaryLabel(account)
  // A named row keeps its sign-in email visible, most of all when it needs signing in.
  const namedEmail = account.displayName && !account.apiProvider ? account.email : null
  const organization = getClaudeAccountOrganizationLabel(account, t)
  const runtimeLabel = getClaudeAccountRuntimeLabel(account, scopeRuntimeLabel)
  const mismatchedLogin = account.mismatchedLogin
    ? formatClaudeMismatchedLogin(account.mismatchedLogin, t)
    : null
  const apiDetail = account.apiProvider ? apiProviderDetail(account.apiProvider) : null
  const status = mismatchedLogin
    ? t(
        'accounts.claude.signedInAsOther',
        'Signed in as {{value0}} instead. Sign in again to use this account',
        { value0: mismatchedLogin }
      )
    : account.apiProvider
      ? isBrokenApiProviderAccount(account)
        ? t(
            'accounts.apiProvider.brokenHint',
            'Missing its key or configuration. Edit and save it again.'
          )
        : null
      : account.needsSignIn
        ? t('accounts.claude.signInRequired', 'Sign in again to use this account')
        : plan
  const identity = joinAccountDetails([
    'Claude',
    name,
    namedEmail,
    organization,
    apiDetail,
    isRemoteScope && isWsl ? scopeRuntimeLabel : null,
    runtimeLabel
  ])
  return {
    name,
    subtitle: joinAccountDetails([namedEmail, organization, apiDetail, status]),
    identity,
    menuLabel: account.displayName || isWsl || organization || apiDetail ? identity : name,
    runtimeLabel,
    mismatchedLogin,
    lastSignedIn: formatLastSignedIn(account.lastAuthenticatedAt, t, intlLocale)
  }
}
