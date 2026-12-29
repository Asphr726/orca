import type { Translate } from '@/i18n/use-translate'
import {
  getApiProviderError,
  type ApiProviderField
} from '@/lib/provider-accounts/api-provider-account-copy'
import type {
  ApiProviderAgent,
  ApiProviderTestResult,
  TestApiProviderAccountInput
} from '../../../../../../shared/agent-accounts/api-provider-account'

export type ApiProviderTestState =
  | { phase: 'running'; sendingMessage: boolean }
  | { phase: 'answered'; result: ApiProviderTestResult }
  | { phase: 'failed'; message: string; field: ApiProviderField | null }

export function apiProviderAccountCalls(provider: ApiProviderAgent) {
  return provider === 'codex' ? window.api.codexAccounts : window.api.claudeAccounts
}

export async function testApiProviderAccount(
  provider: ApiProviderAgent,
  input: TestApiProviderAccountInput,
  t: Translate
): Promise<ApiProviderTestState> {
  try {
    const answer = await apiProviderAccountCalls(provider).testApiAccount(input)
    return answer.ok
      ? { phase: 'answered', result: answer.value }
      : { phase: 'failed', ...getApiProviderError(answer.code, t) }
  } catch {
    return {
      phase: 'failed',
      field: null,
      message: t('accounts.apiProvider.test.notRun', 'The connection test could not run.')
    }
  }
}
