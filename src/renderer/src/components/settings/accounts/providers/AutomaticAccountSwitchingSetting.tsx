import type { HostSettingsReply } from '#shared/rpc-contract/client-ui/client-settings-rpc-results'
import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { onAutomaticAccountSwitchChanged } from '@/runtime/rpc/subscriptions/runtime-client-events'
import { errorMessage } from '../../../../../../shared/errors/error-message'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  hostAcceptsSettingWrite,
  readHostOwnedSetting,
  type AutomaticAccountSwitchProvider
} from '../../../../../../shared/settings/host-owned-settings'
import type { PausedAccounts } from '../../../../../../shared/settings/paused-accounts'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useServerSettingValue } from '../../host-scope/use-host-setting'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SettingsTitleWithBadge } from '../../form-controls/SettingsTitleWithBadge'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import type { AccountsPanePaused, AccountsPaneSectionModel } from '../accounts-pane-types'

const EMPTY_PAUSED_ACCOUNTS: PausedAccounts = {}

type HostAutomaticSwitchState = {
  enabled: boolean
  /** Undefined where the host has no such setting, or this client may not write it. */
  apiAccounts?: boolean
  pausedAccounts?: PausedAccounts
}

const readSetting = (settings: HostSettingsReply): HostAutomaticSwitchState | undefined => {
  const enabled = readHostOwnedSetting(settings, 'automaticAccountSwitching')
  if (enabled === undefined) {
    return undefined
  }
  return {
    enabled,
    apiAccounts: hostAcceptsSettingWrite(settings, 'automaticSwitchingToApiAccounts')
      ? readHostOwnedSetting(settings, 'automaticSwitchingToApiAccounts')
      : undefined,
    pausedAccounts: hostAcceptsSettingWrite(settings, 'pausedAccounts')
      ? readHostOwnedSetting(settings, 'pausedAccounts')
      : undefined
  }
}

export function useAutomaticAccountSwitching({
  available,
  environmentId,
  settings,
  updateSettingsOrThrow
}: {
  available: boolean
  environmentId: string | null
} & Pick<AccountsPaneSectionModel, 'settings' | 'updateSettingsOrThrow'>) {
  const t = useTranslate()
  const owner = available ? environmentId : null
  const updateFailedMessage = t(
    'accounts.automaticSwitch.saveFailed',
    'Could not save automatic account switching'
  )
  const { setting, retry, update } = useServerSettingValue({
    environmentId: owner,
    read: readSetting,
    updateFailedMessage
  })
  useEffect(
    () =>
      owner ? onAutomaticAccountSwitchChanged(retry, toRuntimeExecutionHostId(owner)) : undefined,
    [owner, retry]
  )
  const [localPendingPaused, setLocalPendingPaused] = useState<PausedAccounts | null>(null)
  const localGenerationRef = useRef(0)

  if (!available || (owner && setting.state !== 'ready')) {
    return null
  }
  const enabled = owner
    ? setting.state === 'ready' && setting.value.enabled
    : settings.automaticAccountSwitching === true
  const pausedValue = owner
    ? setting.state === 'ready'
      ? setting.value.pausedAccounts
      : undefined
    : (localPendingPaused ?? settings.pausedAccounts ?? EMPTY_PAUSED_ACCOUNTS)

  // Allowing paid use is for the desktop app; a browser client may not write it.
  const apiAccounts = isWebClientLocation()
    ? undefined
    : owner
      ? setting.state === 'ready'
        ? setting.value.apiAccounts
        : undefined
      : settings.automaticSwitchingToApiAccounts === true

  const pausedAccounts: AccountsPanePaused | undefined =
    enabled && pausedValue !== undefined
      ? {
          apiAccountsIncluded: apiAccounts === true,
          isPaused: (provider, id) => pausedValue[provider]?.includes(id) === true,
          toggle: (provider: AutomaticAccountSwitchProvider, id: string) => {
            const current = pausedValue[provider] ?? []
            const nextIds = current.includes(id)
              ? current.filter((entry) => entry !== id)
              : [...current, id]
            const nextMap: PausedAccounts = { ...pausedValue, [provider]: nextIds }
            const patch = { pausedAccounts: { [provider]: nextIds } }
            if (owner) {
              void update(patch, { enabled, apiAccounts, pausedAccounts: nextMap })
              return
            }
            const generation = ++localGenerationRef.current
            setLocalPendingPaused(nextMap)
            void Promise.resolve(updateSettingsOrThrow(patch))
              .catch((error) => {
                toast.error(updateFailedMessage, { description: errorMessage(error) })
              })
              .finally(() => {
                if (generation === localGenerationRef.current) {
                  setLocalPendingPaused(null)
                }
              })
          }
        }
      : undefined

  const write = async (patch: Partial<GlobalSettings>): Promise<void> => {
    try {
      await (owner ? update(patch) : updateSettingsOrThrow(patch))
    } catch {
      toast.error(updateFailedMessage)
    }
  }

  return {
    enabled,
    pausedAccounts,
    apiAccounts,
    save: (on: boolean) => write({ automaticAccountSwitching: on }),
    saveApiAccounts: (on: boolean) => write({ automaticSwitchingToApiAccounts: on })
  }
}

type AutomaticSwitching = NonNullable<ReturnType<typeof useAutomaticAccountSwitching>>

export function AutomaticApiAccountSwitchingSetting({
  label,
  switching: { enabled, apiAccounts, saveApiAccounts }
}: {
  label: string
  switching: Pick<AutomaticSwitching, 'enabled' | 'apiAccounts' | 'saveApiAccounts'>
}): React.JSX.Element | null {
  const t = useTranslate()
  const [saving, startTransition] = useTransition()
  if (apiAccounts === undefined) {
    return null
  }
  return (
    <SearchableSetting title={label} forceVisible>
      <SettingsSwitchRow
        label={label}
        description={t(
          'accounts.apiProvider.autoSwitch.description',
          'When subscriptions run out, paused chats may resume immediately on a paid API account. Turning this off does not change an account you selected yourself.'
        )}
        checked={apiAccounts}
        disabled={!enabled || saving}
        onChange={() => startTransition(() => saveApiAccounts(!apiAccounts))}
      />
    </SearchableSetting>
  )
}

export function AutomaticAccountSwitchingSetting({
  label,
  switching: { enabled, save: saveSetting }
}: {
  label: string
  switching: Pick<AutomaticSwitching, 'enabled' | 'save'>
}): React.JSX.Element {
  const t = useTranslate()
  const [saving, startTransition] = useTransition()
  const badge = t('auto.hooks.useSettingsNavigationMetadata.40d80bad8a', 'Beta')
  return (
    <div id="accounts-automatic-switch" className="scroll-mt-6">
      <SearchableSetting title={label} forceVisible>
        <SettingsSwitchRow
          label={
            <SettingsTitleWithBadge
              title={
                <>
                  <span className="@max-[440px]/providers:hidden">{label}</span>
                  <span className="@min-[440px]/providers:hidden">
                    {t('accounts.directory.autoShort', 'Auto-switch')}
                  </span>
                </>
              }
              badge={badge}
            />
          }
          description={
            enabled
              ? t(
                  'accounts.directory.order',
                  'Drag to set priority when Claude, Codex or Antigravity has two or more saved accounts. You can still switch to paused accounts manually.'
                )
              : t(
                  'accounts.directory.auto',
                  'Try the next eligible account when a usage limit is reached.'
                )
          }
          ariaLabel={label}
          checked={enabled}
          disabled={saving}
          onChange={() => startTransition(() => saveSetting(!enabled))}
        />
      </SearchableSetting>
    </div>
  )
}
