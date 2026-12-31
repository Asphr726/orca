import { Pencil } from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import { getApiProviderUsageReason } from '@/lib/provider-accounts/api-provider-account-copy'
import type {
  ApiProviderAgent,
  ManagedAccountApiProviderSummary
} from '#shared/agent-accounts/api-provider-account'
import { AccountUsageUnavailable } from '../../../status-bar/accounts/AccountUsageGauge'
import { Button } from '../../../ui/button'
import { AccountCardTag } from '../account-card'
import { AccountRowMoreMenu, type AccountRowMenuItems } from '../account-row-more-menu'
import { ApiProviderBadge } from './ApiProviderBadge'
import { ApiProviderTestStatus } from './ApiProviderTestStatus'
import type { ApiProviderAccountsControl } from './use-api-provider-accounts'

/** What an API account's card shows in place of a login's plan, quota and sign-in. */
export function apiProviderAccountCardParts({
  provider,
  accountId,
  apiProvider,
  broken,
  disabled,
  identity,
  control,
  menu,
  runtimeTag,
  selectElsewhereReason,
  t
}: {
  provider: ApiProviderAgent
  accountId: string
  apiProvider: ManagedAccountApiProviderSummary
  /** Its key or configuration is gone, so only saving it again makes it usable. */
  broken: boolean
  disabled: boolean
  identity: string
  control: ApiProviderAccountsControl | undefined
  menu: AccountRowMenuItems
  runtimeTag?: React.ReactNode
  selectElsewhereReason: string | null
  t: Translate
}) {
  const manageable = control !== undefined && control.unsupportedReason === undefined
  const test = control?.testState(provider, accountId)
  const editLabel = t('accounts.apiProvider.edit', 'Edit')
  const edit = (): void => control?.openDialog(provider, accountId)
  return {
    tags: (
      <>
        <ApiProviderBadge t={t} />
        {runtimeTag}
        {broken ? (
          <AccountCardTag>{t('accounts.apiProvider.needsEditing', 'Needs editing')}</AccountCardTag>
        ) : null}
      </>
    ),
    stateLabel: broken ? t('accounts.apiProvider.needsEditing', 'Needs editing') : undefined,
    info: (
      <div className="space-y-1">
        <div className="font-mono text-muted-foreground">{apiProvider.baseUrl}</div>
        <div className="font-mono text-muted-foreground">{apiProvider.model}</div>
        <div>{getApiProviderUsageReason(t)}</div>
      </div>
    ),
    usage: broken ? undefined : <AccountUsageUnavailable reason={getApiProviderUsageReason(t)} />,
    footer:
      test && control ? (
        <ApiProviderTestStatus
          state={test}
          onSendTestMessage={() => control.test(provider, accountId, true)}
          onDismiss={() => control.dismissTest(provider, accountId)}
        />
      ) : selectElsewhereReason ? (
        <p className="pl-6 text-xs text-muted-foreground">{selectElsewhereReason}</p>
      ) : undefined,
    stackActions: broken && manageable,
    action: undefined,
    offer: undefined,
    problem: null,
    menu: (
      <>
        {broken && manageable ? (
          <Button
            type="button"
            size="toolbar"
            variant="outline"
            aria-label={`${editLabel} · ${identity}`}
            disabled={disabled}
            onClick={(event) => {
              event.stopPropagation()
              edit()
            }}
          >
            <Pencil />
            {editLabel}
          </Button>
        ) : null}
        <AccountRowMoreMenu
          {...menu}
          t={t}
          edit={manageable ? { disabled, onEdit: edit } : undefined}
          test={
            manageable && !broken
              ? {
                  pending: test?.phase === 'running',
                  onTest: () => control.test(provider, accountId, false)
                }
              : undefined
          }
        />
      </>
    )
  }
}
