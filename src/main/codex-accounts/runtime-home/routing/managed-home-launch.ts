import { join } from 'node:path'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import type { CodexManagedAccount } from '#shared/agent-accounts/managed-account-types'
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import {
  getSystemCodexHomePath,
  syncSystemCodexResourcesIntoManagedHome
} from '../../../codex/configuration/homes/codex-home-paths'
import { syncSystemConfigIntoManagedCodexHome } from '../../../codex/configuration/settings/codex-config-mirror'
import { assertApiProviderAccountReady } from '../../../providers/accounts/api-provider/api-provider-account-check'
import type { Store } from '../../../persistence/loading-store/store'
import { isRemovedCodexHome } from '../../../codex/trust/project-trust/codex-project-trust-worker-client'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { CodexCredentialAbsenceGrace } from '../../credentials/codex-credential-absence-grace'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../managed-homes/host-codex-managed-home-ownership'
import type { SharedMirrorBaseline } from '../credentials/shared-mirror-baseline'
import type {
  CodexHomeLaunchOptions,
  CodexSelfContainedManagedHomeResolution
} from '../runtime-home-service-types'
import type { HostAccountSelection } from './host-account-selection'

/** Readies an account's own home for a launch, or deselects an account whose home cannot be used. */
export class ManagedHomeLaunch {
  private readonly credentialAbsenceGrace = new CodexCredentialAbsenceGrace()

  constructor(
    private readonly selection: Pick<HostAccountSelection, 'resolveHomeAsync' | 'clear'>,
    private readonly baseline: Pick<SharedMirrorBaseline, 'adoptSelfContainedAccount'>,
    private readonly store: Pick<Store, 'getSettings'>
  ) {}

  async prepare(
    account: CodexManagedAccount,
    unavailableManagedHomePath?: string,
    deferConfigSync?: CodexHomeLaunchOptions['deferConfigSync'],
    assertHome?: CodexHomeLaunchOptions['assertHome'],
    preResolved?: CodexSelfContainedManagedHomeResolution
  ): Promise<string | null> {
    const resolved = preResolved ?? (await this.selection.resolveHomeAsync(account))
    if (account.apiProvider && resolved.kind !== 'owned') {
      throw new ApiProviderAccountError('account-broken')
    }
    if (resolved.kind === 'indeterminate') {
      // Refuse launch without switching accounts behind a UI that still shows this selection.
      throw new ManagedCodexHomeTemporarilyUnavailableError()
    }
    const perAccountHome = resolved.kind === 'owned' ? resolved.homePath : null
    if (assertHome) {
      await assertHome(perAccountHome)
    }
    if (perAccountHome === null) {
      this.selection.clear(account)
      return null
    }
    await assertApiProviderAccountReady('codex', perAccountHome, account, this.store.getSettings())
    if (
      !account.apiProvider &&
      unavailableManagedHomePath &&
      normalizeRuntimePathForComparison(unavailableManagedHomePath) ===
        normalizeRuntimePathForComparison(perAccountHome)
    ) {
      const absence = this.credentialAbsenceGrace.assess(join(perAccountHome, 'auth.json'))
      if (absence.state !== 'present' && absence.durable) {
        this.selection.clear(account, 'credential remained unavailable')
        return null
      }
      // Allow auth rotation to settle; Codex re-reads the file after launch.
    }
    if (isRemovedCodexHome(perAccountHome)) {
      throw launchAccountFencedError()
    }
    // Materialize resources and config in this home; the launch caller installs hooks and trust.
    this.baseline.adoptSelfContainedAccount(account.id)
    syncSystemCodexResourcesIntoManagedHome(perAccountHome)
    ;(deferConfigSync ?? syncSystemConfigIntoManagedCodexHome)({
      runtimeHomePath: perAccountHome,
      systemHomePath: getSystemCodexHomePath()
    })
    return perAccountHome
  }
}
