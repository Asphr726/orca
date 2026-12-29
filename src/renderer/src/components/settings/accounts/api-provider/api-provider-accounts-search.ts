import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { searchKeywords } from '../../search/settings-search-keywords'
import type { SettingsSearchEntry } from '../../search/settings-search'

const keywords = (): string[] =>
  searchKeywords([
    ['accounts.apiProvider.search.apiKey', 'api key'],
    ['accounts.apiProvider.search.baseUrl', 'base url'],
    ['accounts.apiProvider.search.endpoint', 'endpoint'],
    ['accounts.apiProvider.search.thirdParty', 'third party'],
    ['accounts.apiProvider.search.model', 'model']
  ])

const description = (): string =>
  translate(
    'accounts.apiProvider.search.description',
    'Use an API key with a base URL and a default model.'
  )

export const getClaudeApiAccountSearchEntries = createLocalizedCatalog(
  (): SettingsSearchEntry[] => [
    {
      targetSectionId: 'accounts-claude',
      title: translate('accounts.apiProvider.search.claudeTitle', 'Claude API accounts'),
      description: description(),
      keywords: keywords()
    }
  ]
)

export const getCodexApiAccountSearchEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  {
    targetSectionId: 'accounts-codex',
    title: translate('accounts.apiProvider.search.codexTitle', 'Codex API accounts'),
    description: description(),
    keywords: keywords()
  }
])

export const getApiAccountSwitchingSearchEntries = createLocalizedCatalog(
  (): SettingsSearchEntry[] => [
    {
      targetSectionId: 'accounts-automatic-switch',
      title: translate(
        'accounts.apiProvider.autoSwitch.title',
        'Allow automatic switching to API accounts'
      ),
      description: translate(
        'accounts.apiProvider.autoSwitch.description',
        'After your subscriptions, automatic switching may move work to an API account, which the provider bills. Turning this off does not change an account you selected yourself.'
      ),
      keywords: keywords()
    }
  ]
)
