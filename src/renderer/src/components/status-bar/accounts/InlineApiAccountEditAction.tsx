import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'

/** A broken API account's row action: it has no sign-in, only settings to save again. */
export function InlineApiAccountEditAction({
  accountLabel,
  onEdit
}: {
  accountLabel: string
  onEdit: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('accounts.apiProvider.edit', 'Edit')
  return (
    <DropdownMenuItem asChild onSelect={onEdit} variant="account-row-action">
      <Button
        type="button"
        variant="theme-accent-link"
        size="xs"
        aria-label={`${label}: ${accountLabel}`}
      >
        {label}
      </Button>
    </DropdownMenuItem>
  )
}
