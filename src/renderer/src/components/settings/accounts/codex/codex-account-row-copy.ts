import type { CodexRateLimitAccountsState } from '#shared/agent-accounts/managed-account-types'
import { getCodexAccountDisplayDetail } from '#shared/agent-accounts/codex-account-display-label'
import { getManagedAccountPrimaryLabel } from '#shared/agent-accounts/managed-account-display-names'
import type { Translate } from '@/i18n/use-translate'
import { getProviderAccountRuntime } from '../../../provider-accounts/provider-account-visibility'
import { apiProviderDetail } from '@/lib/provider-accounts/api-provider-account-copy'
import {
  accountFacts,
  formatLastSignedIn,
  getCodexAccountRuntimeLabel,
  joinAccountDetails
} from '../scope/accounts-pane-runtime'

export function codexAccountRowCopy({
  account,
  accounts,
  plan,
  scopeRuntimeLabel,
  isRemoteScope,
  t,
  intlLocale
}: {
  account: CodexRateLimitAccountsState['accounts'][number]
  accounts: CodexRateLimitAccountsState['accounts']
  plan: string | null
  scopeRuntimeLabel: string
  isRemoteScope: boolean
  t: Translate
  intlLocale?: string
}) {
  const isWsl = getProviderAccountRuntime(account).runtime === 'wsl'
  const name = getManagedAccountPrimaryLabel(account)
  const namedEmail = account.displayName && !account.apiProvider ? account.email : null
  // An API account is told apart by where it sends requests, not by a workspace.
  const detail = account.apiProvider
    ? apiProviderDetail(account.apiProvider)
    : getCodexAccountDisplayDetail(account, accounts)
  const runtimeLabel = getCodexAccountRuntimeLabel(account, scopeRuntimeLabel)
  const identity = joinAccountDetails([
    'Codex',
    name,
    namedEmail,
    detail,
    isRemoteScope && isWsl ? scopeRuntimeLabel : null,
    runtimeLabel
  ])
  return {
    name,
    facts: accountFacts([detail, plan]),
    email: namedEmail,
    identity,
    menuLabel: account.displayName || isWsl || detail ? identity : name,
    runtimeLabel,
    lastSignedIn: formatLastSignedIn(account.lastAuthenticatedAt, t, intlLocale)
  }
}
