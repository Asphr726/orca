import { CircleCheck, CircleX, TriangleAlert, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getApiProviderTestOutcome } from '@/lib/provider-accounts/api-provider-account-copy'
import { Button } from '../../../ui/button'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import type { ApiProviderTestState } from './api-provider-test-state'

const TONES = {
  success: { icon: CircleCheck, className: 'text-status-success' },
  warning: { icon: TriangleAlert, className: 'text-status-warning-text' },
  error: { icon: CircleX, className: 'text-destructive' }
} as const

/** One connection test's progress or answer, with the billed follow-up where the free check fell short. */
export function ApiProviderTestStatus({
  state,
  onSendTestMessage,
  onDismiss
}: {
  state: ApiProviderTestState
  onSendTestMessage: () => void
  onDismiss?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  if (state.phase === 'running') {
    return (
      <div role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <LoadingSpinner className="size-3.5" />
        {state.sendingMessage
          ? t('accounts.apiProvider.test.sending', 'Sending a test message…')
          : t('accounts.apiProvider.test.testing', 'Testing the connection…')}
      </div>
    )
  }
  const outcome =
    state.phase === 'failed'
      ? { tone: 'error' as const, message: state.message, offerTestMessage: false }
      : getApiProviderTestOutcome(state.result, t)
  const { icon: Icon, className } = TONES[outcome.tone]
  return (
    <div className="space-y-1.5">
      <div className="flex items-start gap-1.5">
        <p
          role="status"
          className={cn('flex min-w-0 flex-1 items-start gap-1.5 text-xs', className)}
        >
          <Icon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0 break-words">{outcome.message}</span>
        </p>
        {onDismiss ? (
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            className="-my-1"
            aria-label={t('accounts.apiProvider.test.dismiss', 'Dismiss test result')}
            onClick={onDismiss}
          >
            <X />
          </Button>
        ) : null}
      </div>
      {outcome.offerTestMessage ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Button type="button" variant="outline" size="xs" onClick={onSendTestMessage}>
            {t('accounts.apiProvider.test.send', 'Send test message')}
          </Button>
          {t(
            'accounts.apiProvider.test.sendCost',
            'Sends one short request. The provider may charge for it.'
          )}
        </div>
      ) : null}
    </div>
  )
}
