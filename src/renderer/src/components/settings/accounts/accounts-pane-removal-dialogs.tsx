import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import {
  removeClaudeProviderAccount,
  removeCodexProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { Button } from '../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../ui/dialog'
import type { AccountsPaneSectionModel, RemoveAccountTarget } from './accounts-pane-types'
import { getProviderAccountInlineLabel } from '@/lib/agent-session/accounts/provider-account-inline-label'

type RemovableAccount = {
  id: string
  email: string
  displayName?: string
  apiProvider?: unknown
}

function removalAccount(
  accounts: readonly RemovableAccount[],
  target: RemoveAccountTarget | null
): RemovableAccount | undefined {
  return target ? accounts.find((entry) => entry.id === target.id) : undefined
}

function removalAccountLabel(
  accounts: readonly RemovableAccount[],
  target: RemoveAccountTarget | null
): string {
  const account = removalAccount(accounts, target)
  return account ? getProviderAccountInlineLabel(account) : ''
}

export function renderAccountsRemovalDialogs(
  model: AccountsPaneSectionModel,
  removeCodexTarget: RemoveAccountTarget | null,
  removeClaudeTarget: RemoveAccountTarget | null,
  t: Translate = translate
): React.JSX.Element {
  const {
    runClaudeAccountAction,
    runCodexAccountAction,
    setRemoveClaudeTarget,
    setRemoveCodexTarget,
    accountOwner,
    accountRuntimeSentenceLabel,
    claudeAccounts,
    codexAccounts
  } = model
  return (
    <>
      <Dialog
        open={removeCodexTarget !== null}
        onOpenChange={(open) => !open && setRemoveCodexTarget(null)}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {t('auto.components.settings.AccountsPane.0d47394635', 'Remove Codex Account?')}
            </DialogTitle>
            <DialogDescription>
              <span className="block font-medium text-foreground">
                {removalAccountLabel(codexAccounts.accounts, removeCodexTarget)}
              </span>
              {removalAccount(codexAccounts.accounts, removeCodexTarget)?.apiProvider
                ? t(
                    'accounts.apiProvider.codexRemove',
                    "Stop running agents first. They can keep using the old key and incur charges after removal. Orca deletes this account's saved API key from the Keychain and its Codex folder on {{host}}, including its MCP logins. This cannot be undone. If it is selected, the next Codex you start uses System default.",
                    { host: accountRuntimeSentenceLabel }
                  )
                : t(
                    'settings.accounts.codexRemoveHome',
                    "Orca deletes this account's Codex folder on {{host}}, including its sign-in and MCP logins. This cannot be undone. If it is selected, the next Codex you start uses the Codex CLI login.",
                    { host: accountRuntimeSentenceLabel }
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveCodexTarget(null)}>
              {t('auto.components.settings.AccountsPane.dbb9626ed1', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = removeCodexTarget
                if (!target) {
                  return
                }
                setRemoveCodexTarget(null)
                void runCodexAccountAction(
                  `remove:${target.id}`,
                  () => removeCodexProviderAccount(accountOwner, target.id),
                  target.runtime
                )
              }}
            >
              {t('auto.components.settings.AccountsPane.699680a328', 'Remove account')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={removeClaudeTarget !== null}
        onOpenChange={(open) => !open && setRemoveClaudeTarget(null)}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {t('auto.components.settings.AccountsPane.63843e37e2', 'Remove Claude Account?')}
            </DialogTitle>
            <DialogDescription>
              <span className="block font-medium text-foreground">
                {removalAccountLabel(claudeAccounts.accounts, removeClaudeTarget)}
              </span>
              {removalAccount(claudeAccounts.accounts, removeClaudeTarget)?.apiProvider
                ? t(
                    'accounts.apiProvider.claudeRemove',
                    "Stop running agents first. They can keep using the old key and incur charges after removal. Orca deletes this account's saved API key from the Keychain and its own Claude folder on {{host}}. Your System default login and chat history shared with it stay. If it is selected, the next Claude you start uses System default.",
                    { host: accountRuntimeSentenceLabel }
                  )
                : t(
                    'settings.accounts.claudeRemoveProfile',
                    "Orca deletes this account's own Claude folder and the sign-in saved in it on {{host}}. Your Claude CLI login and chat history shared with it stay. If it is selected, the next Claude you start uses the Claude CLI login.",
                    { host: accountRuntimeSentenceLabel }
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveClaudeTarget(null)}>
              {t('auto.components.settings.AccountsPane.dbb9626ed1', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = removeClaudeTarget
                if (!target) {
                  return
                }
                setRemoveClaudeTarget(null)
                void runClaudeAccountAction(
                  `remove:${target.id}`,
                  () => removeClaudeProviderAccount(accountOwner, target.id),
                  target.runtime
                )
              }}
            >
              {t('auto.components.settings.AccountsPane.699680a328', 'Remove account')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
