import type { HostSettingsReply } from '#shared/rpc-contract/client-ui/client-settings-rpc-results'
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { indexPausedAccounts } from '@/runtime/provider-accounts/observations/owner-accounts-stream'
import { onAutomaticAccountSwitchChanged } from '@/app-shell/ipc-events/runtime-events/runtime-client-events'
import { errorMessage } from '#shared/errors/error-message'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import {
  hostAcceptsSettingWrite,
  readHostOwnedSetting,
  type AutomaticAccountSwitchProvider
} from '../../../../../../shared/settings/host-owned-settings'
import type { PausedAccounts } from '../../../../../../shared/settings/paused-accounts'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useServerSettingValue } from '../../host-scope/use-host-setting'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import type {
  AccountsPanePaused,
  AccountsPaneSectionModel,
  AccountsPaneSwitchingProviders
} from '../accounts-pane-types'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import { AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS } from '#shared/agent-accounts/automatic-switch-providers'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'

const EMPTY_PAUSED_ACCOUNTS: PausedAccounts = {}
const NO_PROVIDER_CHOICES: ProviderChoices = {}

type ProviderChoices = NonNullable<GlobalSettings['automaticAccountSwitchingByProvider']>

type HostAutomaticSwitchState = {
  enabled: boolean
  /** Undefined where the host has no such setting, or this client may not write it. */
  apiAccounts?: boolean
  pausedAccounts?: PausedAccounts
  byProvider?: ProviderChoices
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
      : undefined,
    byProvider: hostAcceptsSettingWrite(settings, 'automaticAccountSwitchingByProvider')
      ? readHostOwnedSetting(settings, 'automaticAccountSwitchingByProvider')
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
} & Pick<AccountsPaneSectionModel, 'settings' | 'updateSettingsOrThrow'>): {
  enabled: boolean
  pausedAccounts?: AccountsPanePaused
  /** Present while switching is on for a machine that keeps a choice per provider. */
  providers?: AccountsPaneSwitchingProviders
  apiAccounts?: boolean
  saveApiAccounts: (on: boolean) => Promise<void>
  save: (on: boolean) => Promise<void>
} | null {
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

  const pausedValue = owner
    ? setting.state === 'ready'
      ? setting.value.pausedAccounts
      : undefined
    : (localPendingPaused ?? settings.pausedAccounts ?? EMPTY_PAUSED_ACCOUNTS)
  // Every row and its handle ask, so each answer must not scan the list.
  const pausedLookup = useMemo(
    () => (pausedValue ? indexPausedAccounts(pausedValue) : undefined),
    [pausedValue]
  )

  if (!available || (owner && setting.state !== 'ready')) {
    return null
  }
  const enabled = owner
    ? setting.state === 'ready' && setting.value.enabled
    : settings.automaticAccountSwitching === true
  // Undefined for a machine whose Orca is too old to keep a choice per provider.
  const byProvider = owner
    ? setting.state === 'ready'
      ? setting.value.byProvider
      : undefined
    : (settings.automaticAccountSwitchingByProvider ?? NO_PROVIDER_CHOICES)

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
          isPaused: (provider, id) => pausedLookup?.[provider]?.has(id) === true,
          toggle: (provider: AutomaticAccountSwitchProvider, id: string) => {
            const current = pausedValue[provider] ?? []
            const nextIds = current.includes(id)
              ? current.filter((entry) => entry !== id)
              : [...current, id]
            const nextMap: PausedAccounts = { ...pausedValue, [provider]: nextIds }
            const patch = { pausedAccounts: { [provider]: nextIds } }
            if (owner) {
              void update(patch, { enabled, apiAccounts, pausedAccounts: nextMap, byProvider })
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
    providers:
      enabled && byProvider
        ? {
            isOff: (provider) => byProvider[provider] === false,
            save: (provider, on) => {
              const patch = { automaticAccountSwitchingByProvider: { [provider]: on } }
              if (owner) {
                const next = { ...byProvider, [provider]: on }
                void update(patch, {
                  enabled,
                  apiAccounts,
                  pausedAccounts: pausedValue,
                  byProvider: next
                })
                return
              }
              void Promise.resolve(updateSettingsOrThrow(patch)).catch((error) => {
                toast.error(updateFailedMessage, { description: errorMessage(error) })
              })
            }
          }
        : undefined,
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
  switching: { enabled, providers, save: saveSetting },
  rotates
}: {
  label: string
  switching: Pick<
    NonNullable<ReturnType<typeof useAutomaticAccountSwitching>>,
    'enabled' | 'providers' | 'save'
  >
  /** Whether a provider has two or more accounts to switch between here. */
  rotates: (provider: AutomaticAccountSwitchProvider) => boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [saving, startTransition] = useTransition()
  const descriptionId = useId()
  const description = t(
    'accounts.directory.auto',
    'Try the next eligible account when a usage limit is reached.'
  )
  const off = providers
    ? AUTOMATIC_ACCOUNT_SWITCH_PROVIDERS.filter(
        (provider) => rotates(provider) && providers.isOff(provider)
      ).map(getAgentLabel)
    : []
  const offFor =
    off.length === 0
      ? null
      : off.length === 1
        ? t('accounts.automaticSwitch.offForOne', 'Off for {{value0}}', { value0: off[0] })
        : off.length === 2
          ? t('accounts.automaticSwitch.offForTwo', 'Off for {{value0}} and {{value1}}', {
              value0: off[0],
              value1: off[1]
            })
          : t('accounts.automaticSwitch.offForMany', 'Off for {{value0}} providers', {
              value0: off.length
            })
  const name = (
    <>
      <span className="@max-[440px]/providers:hidden">{label}</span>
      <span className="@min-[440px]/providers:hidden">
        {t('accounts.directory.autoShort', 'Auto-switch')}
      </span>
    </>
  )
  return (
    <div id="accounts-automatic-switch" className="scroll-mt-6">
      <SearchableSetting title={label} forceVisible>
        <SettingsSwitchRow
          className="py-3"
          label={
            <span>
              {name}
              {enabled ? (
                <span id={descriptionId} hidden>
                  {description}
                </span>
              ) : null}
            </span>
          }
          labelAccessory={
            offFor ? (
              <span className="ml-2 text-xs text-muted-foreground">{offFor}</span>
            ) : undefined
          }
          description={enabled ? undefined : description}
          describedBy={enabled ? descriptionId : undefined}
          ariaLabel={label}
          checked={enabled}
          disabled={saving}
          onChange={() => startTransition(() => saveSetting(!enabled))}
        />
      </SearchableSetting>
    </div>
  )
}
