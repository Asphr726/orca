import type { OrderedAccountProvider } from '#shared/agent-accounts/provider-account-order'
import { switchesToApiAccounts } from '#shared/agent-accounts/switch-destination'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { automaticHostPick } from './host-account-mutation-queue'

type Deps = {
  settings: () => GlobalSettings
  rateLimits: Pick<RateLimitService, 'cachedAccountUsage'>
  /** Keeps the pick marked automatic, and gives way to a person's change. */
  selectIfIdle: (
    accountId: string,
    beforeCommit: () => void
  ) => Promise<{ activeAccountId: string | null } | undefined>
}

/** The API account automatic switching picked for this host, while it may no longer pick one. */
function unwantedApiPick(provider: OrderedAccountProvider, settings: GlobalSettings) {
  const id = switchesToApiAccounts(settings) ? undefined : automaticHostPick(provider, settings)
  const accounts =
    provider === 'claude' ? settings.claudeManagedAccounts : settings.codexManagedAccounts
  return accounts.find((account) => account.id === id && account.apiProvider)
}

/** With its opt-in turned off, an API account that Orca picked itself gives way to a subscription
 *  with room. Without one it stays selected, as does an account that a person picked. */
export async function leaveAutomaticApiAccount(
  provider: OrderedAccountProvider,
  deps: Deps
): Promise<void> {
  const settings = deps.settings()
  const active = unwantedApiPick(provider, settings)
  if (!active) {
    return
  }
  const home =
    'managedHomePath' in active
      ? active.managedHomePath
      : getClaudeProfileRouter()?.accountHome(active.id)
  if (!home) {
    return
  }
  const { resolveNextHostAccountLogged } = await import('./next-account-resolution')
  const next = await resolveNextHostAccountLogged({
    provider,
    settings,
    observations: deps.rateLimits.cachedAccountUsage(provider, true),
    cooldowns: settings.accountCooldowns?.[provider],
    launchEnv: process.env,
    activeAccount: { id: active.id, home },
    affectedChats: [],
    skipHistoryCheck: true,
    now: Date.now()
  })
  if ('candidate' in next) {
    await deps.selectIfIdle(next.candidate.id, () => {
      if (unwantedApiPick(provider, deps.settings())?.id !== active.id) {
        throw new Error('The selected account changed meanwhile')
      }
    })
  }
}
