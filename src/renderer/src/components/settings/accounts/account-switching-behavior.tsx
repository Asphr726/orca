import type { AutomaticAccountSwitchProvider } from '#shared/agent-accounts/automatic-switch-providers'
import { useTranslate } from '@/i18n/use-translate'
import { matchesSettingsSearch } from '../search/settings-search'
import type { AccountsPaneSectionModel } from './accounts-pane-types'
import {
  AutomaticAccountSwitchingSetting,
  AutomaticApiAccountSwitchingSetting,
  type useAutomaticAccountSwitching
} from './providers/AutomaticAccountSwitchingSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export function AccountSwitchingBehavior({
  model,
  automaticSwitching,
  rotates
}: {
  model: AccountsPaneSectionModel
  automaticSwitching: ReturnType<typeof useAutomaticAccountSwitching>
  rotates: (provider: AutomaticAccountSwitchProvider) => boolean
}) {
  const t = useTranslate()
  const title = t('accounts.automaticSwitch.title', 'Switch accounts automatically')
  const apiTitle = t(
    'accounts.apiProvider.autoSwitch.title',
    'Allow automatic switching to API accounts'
  )
  if (
    !automaticSwitching ||
    !matchesSettingsSearch(model.searchQuery, [{ title }, { title: apiTitle }])
  ) {
    return null
  }
  return (
    <SettingsGroup>
      <AutomaticAccountSwitchingSetting
        label={title}
        switching={automaticSwitching}
        rotates={rotates}
      />
      <AutomaticApiAccountSwitchingSetting label={apiTitle} switching={automaticSwitching} />
    </SettingsGroup>
  )
}
