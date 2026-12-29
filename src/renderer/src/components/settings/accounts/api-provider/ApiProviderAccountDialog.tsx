import { useId, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import {
  getApiProviderError,
  getApiProviderSaveFailedMessage,
  type ApiProviderError,
  type ApiProviderField
} from '@/lib/provider-accounts/api-provider-account-copy'
import { Button } from '../../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../../ui/dialog'
import { DialogCancel, DialogError } from '../../../ui/dialog-parts'
import { useFieldError } from '../../../ui/field-error'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { LoadingSpinner } from '../../../ui/LoadingSpinner'
import {
  sameApiProviderOrigin,
  type ApiProviderAccountResult,
  type ApiProviderAgent
} from '../../../../../../shared/agent-accounts/api-provider-account'
import { ApiProviderTestStatus } from './ApiProviderTestStatus'
import { testApiProviderAccount, type ApiProviderTestState } from './api-provider-test-state'

// Example addresses, not words to translate.
const BASE_URL_PLACEHOLDER: Record<ApiProviderAgent, string> = {
  claude: 'https://api.example.com',
  codex: 'https://api.example.com/v1'
}

export type ApiProviderDialogTarget = {
  provider: ApiProviderAgent
  /** Null when adding. */
  account: { id: string; name: string; baseUrl: string; model: string } | null
}

export type ApiProviderDialogInput = {
  name: string
  baseUrl: string
  model: string
  /** Absent to keep the saved key. */
  apiKey?: string
}

function isAnotherOrigin(draft: string, saved: string): boolean {
  try {
    return !sameApiProviderOrigin(draft.trim(), saved)
  } catch {
    return false
  }
}

/** Adds or edits one API account. Mount a new one per opening: the key lives only in its state. */
export function ApiProviderAccountDialog({
  open,
  target: { provider, account },
  onClose,
  onSave
}: {
  open: boolean
  target: ApiProviderDialogTarget
  onClose: () => void
  onSave: (input: ApiProviderDialogInput) => Promise<ApiProviderAccountResult<unknown>>
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [name, setName] = useState(account?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(account?.baseUrl ?? '')
  const [model, setModel] = useState(account?.model ?? '')
  const [apiKey, setApiKey] = useState('')
  const [error, setError] = useState<ApiProviderError | null>(null)
  const [saving, setSaving] = useState(false)
  const [test, setTest] = useState<ApiProviderTestState | null>(null)
  const testRef = useRef(0)

  const needsNewKey = account !== null && isAnotherOrigin(baseUrl, account.baseUrl)
  const fieldError = (field: ApiProviderField): string | null => {
    if (error?.field === field) {
      return error.message
    }
    return test?.phase === 'failed' && test.field === field ? test.message : null
  }
  const nameError = useFieldError(fieldError('name'))
  const baseUrlError = useFieldError(fieldError('baseUrl'))
  const keyError = useFieldError(fieldError('apiKey'))
  const modelError = useFieldError(fieldError('model'))

  const edit = (set: (value: string) => void) => (event: React.ChangeEvent<HTMLInputElement>) => {
    set(event.target.value)
    setError(null)
    // An answer about other values must not stay beside these.
    testRef.current += 1
    setTest(null)
  }
  const close = (): void => {
    setApiKey('')
    testRef.current += 1
    onClose()
  }

  const runTest = async (sendTestMessage: boolean): Promise<void> => {
    const run = ++testRef.current
    setError(null)
    setTest({ phase: 'running', sendingMessage: sendTestMessage })
    const next = await testApiProviderAccount(
      provider,
      {
        ...(account ? { accountId: account.id } : {}),
        baseUrl,
        model,
        ...(apiKey ? { apiKey } : {}),
        sendTestMessage
      },
      t
    )
    if (testRef.current === run) {
      setTest(next)
    }
  }

  // Empty fields are answered here in form order; the host validates what was typed.
  const firstEmptyField = (): ApiProviderError | null => {
    if (!name.trim()) {
      return getApiProviderError('invalid-name', t)
    }
    if (!baseUrl.trim()) {
      return getApiProviderError('base-url-invalid', t)
    }
    if (!apiKey.trim() && (!account || needsNewKey)) {
      return needsNewKey
        ? getApiProviderError('key-required', t)
        : {
            field: 'apiKey',
            message: t('accounts.apiProvider.error.keyMissing', 'Enter an API key.')
          }
    }
    return model.trim() ? null : getApiProviderError('invalid-model', t)
  }

  const save = async (): Promise<void> => {
    if (saving) {
      return
    }
    const missing = firstEmptyField()
    if (missing) {
      setError(missing)
      return
    }
    setSaving(true)
    setError(null)
    try {
      const result = await onSave({ name, baseUrl, model, ...(apiKey ? { apiKey } : {}) })
      if (result.ok) {
        close()
      } else {
        setError(getApiProviderError(result.code, t))
      }
    } catch {
      setError({ field: null, message: getApiProviderSaveFailedMessage(t) })
    }
    setSaving(false)
  }

  const agent = getAgentLabel(provider)
  const testing = test?.phase === 'running'
  const help = 'text-xs text-muted-foreground'
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && close()}>
      <DialogContent size="form" scrollable busy={saving}>
        <DialogHeader>
          <DialogTitle>
            {account
              ? t('accounts.apiProvider.dialog.editTitle', 'Edit {{agent}} API account', { agent })
              : t('accounts.apiProvider.dialog.addTitle', 'Add {{agent}} API account', { agent })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'accounts.apiProvider.dialog.description',
              'Your API provider bills this account’s usage and Orca cannot show its limits.'
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label variant="dialog-field" htmlFor={`${id}-name`}>
              {t('accounts.apiProvider.dialog.name', 'Name')}
            </Label>
            <Input
              id={`${id}-name`}
              value={name}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              onChange={edit(setName)}
              {...nameError.props}
            />
            {nameError.hint}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label variant="dialog-field" htmlFor={`${id}-url`}>
              {t('accounts.apiProvider.dialog.baseUrl', 'Base URL')}
            </Label>
            <Input
              id={`${id}-url`}
              variant="code"
              value={baseUrl}
              placeholder={BASE_URL_PLACEHOLDER[provider]}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              onChange={edit(setBaseUrl)}
              {...baseUrlError.props}
            />
            {baseUrlError.hint ?? (
              <p className={help}>
                {provider === 'codex'
                  ? t(
                      'accounts.apiProvider.dialog.codexUrlHelp',
                      'A provider that supports the OpenAI Responses API. Codex adds /responses to this address.'
                    )
                  : t(
                      'accounts.apiProvider.dialog.claudeUrlHelp',
                      'An Anthropic-compatible address. Claude adds /v1/messages to it.'
                    )}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label variant="dialog-field" htmlFor={`${id}-key`}>
              {t('accounts.apiProvider.dialog.apiKey', 'API key')}
            </Label>
            <Input
              id={`${id}-key`}
              type="password"
              variant="code"
              value={apiKey}
              placeholder={
                account && !needsNewKey
                  ? t('accounts.apiProvider.dialog.keepKey', 'Leave empty to keep the saved key')
                  : undefined
              }
              aria-required={!account || needsNewKey}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              onChange={edit(setApiKey)}
              {...keyError.props}
            />
            {keyError.hint ?? (
              <p className={help}>
                {needsNewKey
                  ? t(
                      'accounts.apiProvider.dialog.newOrigin',
                      'This address is on another server, so enter the key for it.'
                    )
                  : t(
                      'accounts.apiProvider.dialog.keyStorage',
                      'Saved in this Mac’s Keychain and never shown again.'
                    )}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label variant="dialog-field" htmlFor={`${id}-model`}>
              {t('accounts.apiProvider.dialog.model', 'Default model')}
            </Label>
            <Input
              id={`${id}-model`}
              variant="code"
              value={model}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              onChange={edit(setModel)}
              {...modelError.props}
            />
            {modelError.hint ?? (
              <p className={help}>
                {t(
                  'accounts.apiProvider.dialog.modelHelp',
                  'The model name exactly as your provider spells it.'
                )}
              </p>
            )}
          </div>
          {test && !(test.phase === 'failed' && test.field) ? (
            <ApiProviderTestStatus state={test} onSendTestMessage={() => void runTest(true)} />
          ) : null}
          {error && !error.field ? <DialogError>{error.message}</DialogError> : null}
          <DialogFooter
            start={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving || testing}
                onClick={() => void runTest(false)}
              >
                {t('accounts.apiProvider.dialog.test', 'Test connection')}
              </Button>
            }
          >
            <DialogCancel />
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <LoadingSpinner className="size-3.5" /> : null}
              {account
                ? t('accounts.apiProvider.dialog.save', 'Save')
                : t('accounts.apiProvider.dialog.add', 'Add account')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
