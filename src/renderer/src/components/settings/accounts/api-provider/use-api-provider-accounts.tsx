import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { appStoreActions } from '@/store/actions'
import type {
  ClaudeRateLimitAccountsState,
  CodexRateLimitAccountsState
} from '../../../../../../shared/agent-accounts/managed-account-types'
import type {
  AddApiProviderAccountInput,
  ApiProviderAccountResult,
  ApiProviderAgent
} from '../../../../../../shared/agent-accounts/api-provider-account'
import { getManagedAccountPrimaryLabel } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import {
  ApiProviderAccountDialog,
  type ApiProviderDialogInput,
  type ApiProviderDialogTarget
} from './ApiProviderAccountDialog'
import { testApiProviderAccount, type ApiProviderTestState } from './api-provider-test-state'

export type ApiProviderAccountsControl = {
  /** Set where API accounts can't be added, edited or tested from this view. */
  unsupportedReason?: string
  /** Null adds an account. */
  openDialog: (provider: ApiProviderAgent, accountId: string | null) => void
  testState: (provider: ApiProviderAgent, accountId: string) => ApiProviderTestState | undefined
  test: (provider: ApiProviderAgent, accountId: string, sendTestMessage: boolean) => void
  dismissTest: (provider: ApiProviderAgent, accountId: string) => void
}

type AccountCalls<State> = {
  addApiAccount: (input: AddApiProviderAccountInput) => Promise<ApiProviderAccountResult<State>>
  updateApiAccount: (
    input: ApiProviderDialogInput & { accountId: string }
  ) => Promise<ApiProviderAccountResult<State>>
}

function saveApiAccount<State>(
  calls: AccountCalls<State>,
  accountId: string | undefined,
  input: ApiProviderDialogInput
): Promise<ApiProviderAccountResult<State>> {
  return accountId
    ? calls.updateApiAccount({ accountId, ...input })
    : calls.addApiAccount({ ...input, apiKey: input.apiKey ?? '' })
}

export function useApiProviderAccounts({
  unsupportedReason,
  claudeAccounts,
  codexAccounts,
  onClaudeAccountsSaved,
  onCodexAccountsSaved
}: {
  unsupportedReason: string | undefined
  claudeAccounts: ClaudeRateLimitAccountsState
  codexAccounts: CodexRateLimitAccountsState
  onClaudeAccountsSaved: (next: ClaudeRateLimitAccountsState) => void
  onCodexAccountsSaved: (next: CodexRateLimitAccountsState) => void
}): { control: ApiProviderAccountsControl; dialog: React.ReactNode } {
  const t = useTranslate()
  const [session, setSession] = useState<{
    id: number
    open: boolean
    target: ApiProviderDialogTarget
  } | null>(null)
  const [tests, setTests] = useState<Record<string, ApiProviderTestState | undefined>>({})
  const testRuns = useRef(new Map<string, number>())

  const setTest = (key: string, state: ApiProviderTestState | undefined): void =>
    setTests((current) => ({ ...current, [key]: state }))
  /** Drops a shown result and any answer still on its way. */
  const forgetTest = (key: string): number => {
    const run = (testRuns.current.get(key) ?? 0) + 1
    testRuns.current.set(key, run)
    setTest(key, undefined)
    return run
  }

  const openDialog = (provider: ApiProviderAgent, accountId: string | null): void => {
    const accounts = provider === 'codex' ? codexAccounts.accounts : claudeAccounts.accounts
    const saved = accountId ? accounts.find((entry) => entry.id === accountId) : undefined
    if (accountId && !saved?.apiProvider) {
      return
    }
    setSession((current) => ({
      id: (current?.id ?? 0) + 1,
      open: true,
      target: {
        provider,
        account: saved?.apiProvider
          ? { id: saved.id, name: getManagedAccountPrimaryLabel(saved), ...saved.apiProvider }
          : null
      }
    }))
  }

  const save = async (
    { provider, account }: ApiProviderDialogTarget,
    input: ApiProviderDialogInput
  ): Promise<ApiProviderAccountResult<unknown>> => {
    let result: ApiProviderAccountResult<unknown>
    if (provider === 'codex') {
      const saved = await saveApiAccount(window.api.codexAccounts, account?.id, input)
      if (saved.ok) {
        onCodexAccountsSaved(saved.value)
      }
      result = saved
    } else {
      const saved = await saveApiAccount(window.api.claudeAccounts, account?.id, input)
      if (saved.ok) {
        onClaudeAccountsSaved(saved.value)
      }
      result = saved
    }
    if (result.ok) {
      if (account) {
        forgetTest(`${provider}:${account.id}`)
      }
      appStoreActions.recordFeatureInteraction(`${provider}-account-switching`)
      const agent = getAgentLabel(provider)
      toast.success(
        account
          ? t(
              'accounts.apiProvider.saved',
              'API account saved. The next {{agent}} you start uses the new settings.',
              { agent }
            )
          : t(
              'accounts.apiProvider.added',
              'API account added. Select it to use it for the next {{agent}} you start.',
              { agent }
            )
      )
    }
    return result
  }

  const control: ApiProviderAccountsControl = {
    unsupportedReason,
    openDialog,
    testState: (provider, accountId) => tests[`${provider}:${accountId}`],
    test: (provider, accountId, sendTestMessage) => {
      const key = `${provider}:${accountId}`
      const run = forgetTest(key)
      setTest(key, { phase: 'running', sendingMessage: sendTestMessage })
      void testApiProviderAccount(provider, { accountId, sendTestMessage }, t).then((state) => {
        if (testRuns.current.get(key) === run) {
          setTest(key, state)
        }
      })
    },
    dismissTest: (provider, accountId) => void forgetTest(`${provider}:${accountId}`)
  }
  const dialog = session ? (
    <ApiProviderAccountDialog
      key={session.id}
      open={session.open}
      target={session.target}
      onClose={() => setSession((current) => current && { ...current, open: false })}
      onSave={(input) => save(session.target, input)}
    />
  ) : null
  return { control, dialog }
}
