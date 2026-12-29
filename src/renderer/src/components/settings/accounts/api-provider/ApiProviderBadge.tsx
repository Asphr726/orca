import { useTranslate, type Translate } from '@/i18n/use-translate'
import { getApiProviderBadgeLabel } from '@/lib/provider-accounts/api-provider-account-copy'
import { Badge } from '../../../ui/badge'

export function ApiProviderBadge({ t }: { t?: Translate }): React.JSX.Element {
  const translate = useTranslate()
  return <Badge variant="accountRuntimeTag">{getApiProviderBadgeLabel(t ?? translate)}</Badge>
}
