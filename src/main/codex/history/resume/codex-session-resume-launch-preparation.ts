import { ApiProviderRefusalError } from '#shared/agent-accounts/api-provider-account'
import { isApiProviderHome } from '#shared/agent-accounts/api-provider-home'
import { CODEX_API_PROVIDER_ID } from '../../../providers/accounts/api-provider/codex-api-provider-config'
import { readCodexRolloutModelProvider } from '../rollouts/codex-rollout-session-meta'
import { isAutomaticSwitchingOn } from '#shared/settings/automatic-account-switching'
import { isPerAccountManagedCodexHome } from '#shared/ai-vault/resume/ai-vault-resume-preparation'
import { lstatIfPresent, sameFile } from '../bridges/codex-legacy-session-copy-name-ops'
import { codexRolloutLocation } from './codex-rollout-path-in-home'
import { findTrustedCodexSessionResume, trustedCodexResumeHomes } from './codex-session-resume-home'
import { prepareCodexPinnedLaunchHome as prepareCodexPinnedLaunchHomeWithDeps } from './codex-pinned-launch-home-preparation'
import { prepareCodexSessionResume } from './codex-session-resume-preparation'
import { cancelCodexThreadArchive } from '../archive/codex-thread-archive'
import {
  prepareCodexAccountRestartResume,
  prepareLegacySharedCodexSessionResume,
  settleLegacySessionCopyBeforeResume
} from './codex-legacy-session-resume'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import { isCodexHistorySharedAcrossAccounts } from '../../../codex-accounts/runtime-home/routing/codex-history-sharing'
import { ensureCodexDaemonSocketGuard } from '../../configuration/settings/codex-config-mirror'
import {
  getOrcaManagedCodexHomePath,
  getSystemCodexHomePath,
  resolveOrcaManagedCodexHomePath
} from '../../configuration/homes/codex-home-paths'
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import type { CodexRuntimeHomeService } from '../../../codex-accounts/runtime-home-service'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import {
  CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE,
  codexHomePathsEqual
} from '../../../pty/host-env/codex-home'
import type { PrepareCodexSessionResume } from '../../../pty/host-env/types'
import type { RateLimitService } from '../../../rate-limits/service/rate-limit-service'
import { startCodexThreadLockProbe, WRITER_LOCKS } from '../shared-store/codex-thread-writer-locks'
import { join, relative } from 'node:path'
import { mkdir, realpath } from 'node:fs/promises'
import { CODEX_WINDOWS_RESTART_UNAVAILABLE } from '../../../pty/host-env/codex-resume'
import { parseCodexRolloutThreadId } from '../rollouts/codex-rollout-thread-id'
import { threadIdsOf } from '../bridges/codex-legacy-session-copy-writer-locks'
import {
  assertCodexAutomaticResumeOwnerEligible,
  assertCrossHomeSharingAllowed,
  isCodexHostHomeBlocked,
  resolveCodexHostHomeOwner,
  resolveEligibleSelectedCodexTarget,
  type CodexResumeBlockedSelectionInput
} from './codex-resume-account-eligibility'

import {
  restoreArchivedResumeSource,
  restoreThreadIfArchived,
  trustedSavedHome,
  restoreAccountRollout
} from './codex-session-resume-archived-source'

async function resolveWriterLockDirs(homes: string[], create: boolean) {
  const dirs = new Map<string, string>()
  for (const home of new Set(homes)) {
    const locks = join(home, WRITER_LOCKS)
    if (create) {
      await mkdir(locks, { recursive: true })
    }
    const physical = await realpath(locks)
    dirs.set(normalizeRuntimePathForComparison(physical), physical)
  }
  return [...dirs.values()]
}

async function probeWindowsCodexThreadWriter(
  dirs: string[],
  threadIds: string[],
  mode: 'check' | 'wait'
) {
  try {
    return (
      await startCodexThreadLockProbe(dirs, false, [], undefined, threadIds, {
        windowsWriterProbe: mode
      })
    )?.answer
  } catch {
    return undefined
  }
}

let accountFileChecks = Promise.resolve()
const hung = new Set<string>()

function requireAccountFileCapacity(id: string): void {
  if (hung.has(id) || hung.size >= 2) {
    throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
  }
}

export function createCodexSessionResumeLaunchPreparation(deps: {
  getRuntimeHome: () => Pick<
    CodexRuntimeHomeService,
    | 'getHostCodexHomePathsForSessionDiscovery'
    | 'getRetainedHostCodexHookHomePaths'
    | 'isHostSystemDefaultRealHomeSelected'
    | 'prepareAccountHistoryForPinnedHome'
    | 'resolveSelectedHostAccountCodexHomePathForResume'
  > | null
  getSettings: () => GlobalSettings | undefined
  getRateLimits?: () => Pick<RateLimitService, 'cachedAccountUsage'> | null | undefined
  advanceBlockedSelection?: (input: CodexResumeBlockedSelectionInput) => Promise<boolean>
  now?: () => number
}) {
  function prepareCodexPinnedLaunchHome(
    home: string,
    systemHomePath: string = getSystemCodexHomePath()
  ): Promise<void> {
    return prepareCodexPinnedLaunchHomeWithDeps(
      { ...deps, ensureSocketGuard: ensureCodexDaemonSocketGuard },
      home,
      systemHomePath
    )
  }

  async function prepareCodexSessionResumeForLaunch(
    args: Parameters<PrepareCodexSessionResume>[0],
    systemOnly?: boolean
  ): ReturnType<PrepareCodexSessionResume> {
    const runtimeHome = deps.getRuntimeHome()
    const initialSettings = deps.getSettings()
    if (args.target.runtime === 'wsl' || !runtimeHome || !initialSettings) {
      return null
    }
    const systemHomePath = getSystemCodexHomePath()
    const trustedHomes = systemOnly
      ? [systemHomePath]
      : trustedCodexResumeHomes(runtimeHome, systemHomePath)
    const automaticSwitching = isAutomaticSwitchingOn(initialSettings, 'codex')
    const sharingEnabled = isCodexHistorySharedAcrossAccounts(initialSettings)
    const preserveSourceHome = args.useSelectedAccount === false
    let effectiveUseSelectedAccount =
      args.useSelectedAccount === true
        ? sharingEnabled
        : !preserveSourceHome && automaticSwitching && sharingEnabled
    // Refuse unreadable selections before provenance matching can choose another account.
    let selectedAccountCodexHome = runtimeHome.resolveSelectedHostAccountCodexHomePathForResume()
    let targetHome = selectedAccountCodexHome ?? systemHomePath
    let { transcriptPath } = args.providerSession
    if (args.accountRestart && transcriptPath) {
      const rollout = parseCodexRolloutThreadId(transcriptPath)
      if (!rollout) {
        throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
      }
      // /review can report the parent thread with the child's rollout.
      if (rollout.threadId !== args.providerSession.id.toLowerCase()) {
        transcriptPath = undefined
      }
    }
    // Before any path check below: a running archive would move the rollout out from under it.
    await cancelCodexThreadArchive(args.providerSession.id)
    const location = transcriptPath && codexRolloutLocation(transcriptPath)
    const saved = location && isPerAccountManagedCodexHome(location.home) ? location : undefined
    let systemPath = saved && join(systemHomePath, saved.tail)
    const savedHome = saved && (await trustedSavedHome(saved.home, trustedHomes.slice(1)))
    if (saved && savedHome && !codexHomePathsEqual(savedHome, saved.home)) {
      transcriptPath = join(savedHome, saved.tail)
    }
    if (args.savedCodexAccountId) {
      transcriptPath = await repairSystemPath(transcriptPath, args.savedCodexAccountId)
    }
    async function repairSystemPath(path: string | undefined, id: string) {
      if (systemOnly || automaticSwitching || args.accountRestart || args.useSelectedAccount) {
        return path
      }
      if (!path || !location || !codexHomePathsEqual(location.home, systemHomePath)) {
        return path
      }
      const home = initialSettings?.codexManagedAccounts.find((a) => a.id === id)?.managedHomePath
      if (!home || !trustedHomes.some((trusted) => codexHomePathsEqual(trusted, home))) {
        throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
      }
      requireAccountFileCapacity(id)
      let system = await lstatIfPresent(path).catch(() => null)
      if (!system && (await restoreThreadIfArchived(args.providerSession.id, home))) {
        system = await lstatIfPresent(path).catch(() => null)
      }
      if (!system?.isFile()) {
        return path
      }
      const candidate = join(home, location.tail)
      const repair = accountFileChecks.then(async () => {
        requireAccountFileCapacity(id)
        const current = deps.getSettings()
        if (!current || resolveCodexHostHomeOwner(home, systemHomePath, current) !== id) {
          throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
        }
        // Let a busy main thread deliver completed reads before declaring a stall.
        let timer: ReturnType<typeof setTimeout>
        const timeout = new Promise<void>((resolve) => {
          timer = setTimeout(() => setImmediate(resolve), 500)
        })
        const read = lstatIfPresent(candidate)
        const account = await Promise.race([read, timeout]).finally(() => clearTimeout(timer))
        if (account === undefined) {
          hung.add(id)
          const clear = () => hung.delete(id)
          void read.then(clear, clear)
          throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
        }
        return account?.isFile() && sameFile(account, system) ? candidate : path
      })
      accountFileChecks = repair.then(
        () => undefined,
        () => undefined
      )
      return repair.catch((cause) => {
        throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE, { cause })
      })
    }
    await settleLegacySessionCopyBeforeResume(transcriptPath, resolveOrcaManagedCodexHomePath())
    const observations = () => deps.getRateLimits?.()?.cachedAccountUsage('codex', true)
    const now = () => (deps.now ?? Date.now)()
    const isHomeBlocked = (homePath: string | null): boolean =>
      isCodexHostHomeBlocked(homePath, systemHomePath, deps.getSettings(), observations(), now())
    let keptOldAccount = false
    let expectedSelectedAccountId: string | null | undefined
    let requireEligibleAutomaticAccount = false
    let requireCrossHomeSharing = false
    let forkConversation = false
    const accountChosen = args.useSelectedAccount === true || args.accountRestart !== undefined
    const assertAutomaticOwnerEligible = (launchCodexHomePath: string | null): void =>
      assertCodexAutomaticResumeOwnerEligible({
        launchCodexHomePath,
        systemCodexHomePath: systemHomePath,
        expectedSelectedAccountId,
        requireSharing: requireCrossHomeSharing,
        automaticRedirect:
          requireCrossHomeSharing && args.useSelectedAccount === undefined && !args.accountRestart,
        settings: deps.getSettings(),
        observations: observations(),
        now: (deps.now ?? Date.now)()
      })
    const lookup = {
      sessionId: args.providerSession.id,
      trustedCodexHomes: trustedHomes,
      getSelectedAccountCodexHome: () => selectedAccountCodexHome,
      systemCodexHomePath: systemHomePath,
      sharedRuntimeCodexHomePath: getOrcaManagedCodexHomePath()
    }
    const runsOnApi = async (rollout: string): Promise<boolean> =>
      (await readCodexRolloutModelProvider(rollout)) === CODEX_API_PROVIDER_ID
    const resume: Parameters<typeof prepareCodexSessionResume>[0] = {
      ...lookup,
      transcriptPath,
      resolveVerifiedResumeHome: async (verifiedSource) => {
        const sessionSource = await restoreArchivedResumeSource(
          args.providerSession.id,
          verifiedSource
        )
        const apiThread = await runsOnApi(sessionSource.transcriptPath)
        // Another provider bills the thread there, and it needs a copy to continue.
        const changesProvider = async (home: string): Promise<boolean> =>
          (await isApiProviderHome(home)) !== apiThread ||
          (apiThread &&
            normalizeRuntimePathForComparison(home) !==
              normalizeRuntimePathForComparison(sessionSource.homePath))
        let staysOnOwner = !accountChosen && (await changesProvider(targetHome))
        if (staysOnOwner) {
          effectiveUseSelectedAccount = false
        }
        const posixRestart = process.platform !== 'win32' ? args.accountRestart : undefined
        const originalOwner = args.accountRestart
        const originalHomes =
          originalOwner?.homeRoute === 'real-home'
            ? [systemHomePath]
            : originalOwner?.homeRoute
              ? runtimeHome.getRetainedHostCodexHookHomePaths([originalOwner.ptyId])
              : !posixRestart && transcriptPath
                ? [sessionSource.homePath]
                : []
        const oldHome = originalHomes[0] ?? sessionSource.homePath
        const fallbackPath =
          args.accountRestart && !transcriptPath
            ? join(oldHome, relative(sessionSource.homePath, sessionSource.transcriptPath))
            : undefined
        if (args.accountRestart && !posixRestart) {
          if (automaticSwitching && isHomeBlocked(targetHome)) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          const threadIds = threadIdsOf(sessionSource.transcriptPath)
          const originalDirs = await resolveWriterLockDirs(originalHomes, false).catch(() => [])
          // A missing lock alone cannot distinguish an exited writer from a client without locks,
          // except on a fallback PTY whose prior stop already proved writer locks are active.
          const preStopAnswer =
            originalDirs.length === 0
              ? undefined
              : await probeWindowsCodexThreadWriter(originalDirs, threadIds, 'check')
          if (
            preStopAnswer !== 'held' &&
            !(args.accountRestart.allowIdlePreStopCheck && preStopAnswer === 'idle')
          ) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          const destinationHomes = [sessionSource.homePath, targetHome]
          if (!(await resolveWriterLockDirs(destinationHomes, true).catch(() => null))) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          await args.accountRestart.stop(fallbackPath)
          // The existing probe watchdog bounds the wait after the PTY stop.
          const writerDirs = await resolveWriterLockDirs(
            [...originalHomes, ...destinationHomes],
            false
          ).catch(() => [])
          if (
            writerDirs.length === 0 ||
            (await probeWindowsCodexThreadWriter(writerDirs, threadIds, 'wait')) !== 'idle'
          ) {
            if (automaticSwitching) {
              if (isHomeBlocked(oldHome)) {
                throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
              }
              requireEligibleAutomaticAccount = true
            }
            // The old PTY is already stopped: resume in its eligible original account home instead of stranding the pane.
            keptOldAccount = true
            await prepareCodexPinnedLaunchHome(oldHome, systemHomePath)
            return oldHome
          }
        }
        if (automaticSwitching && args.accountRestart?.pinDestination && !posixRestart) {
          requireEligibleAutomaticAccount = true
        } else if (effectiveUseSelectedAccount && automaticSwitching) {
          const resolved = await resolveEligibleSelectedCodexTarget({
            sourceHome: sessionSource.homePath,
            transcriptPath: sessionSource.transcriptPath,
            systemHomePath,
            canAdvance: !args.accountRestart || Boolean(posixRestart),
            getSettings: deps.getSettings,
            resolveSelectedHome: () =>
              runtimeHome.resolveSelectedHostAccountCodexHomePathForResume(),
            observations,
            advanceBlockedSelection: deps.advanceBlockedSelection,
            now
          })
          ;({ selectedAccountCodexHome, targetHome } = resolved)
          staysOnOwner = !accountChosen && (await changesProvider(targetHome))
          if (staysOnOwner) {
            effectiveUseSelectedAccount = false
          } else {
            expectedSelectedAccountId = posixRestart ? undefined : resolved.owner
            requireEligibleAutomaticAccount = true
          }
        }
        if (posixRestart) {
          const current = runtimeHome.resolveSelectedHostAccountCodexHomePathForResume()
          if (current !== selectedAccountCodexHome) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          await posixRestart.stop(
            fallbackPath,
            () => automaticSwitching && (!originalHomes.length || isHomeBlocked(oldHome))
          )
        }
        let migrated = { useRealCodexHome: false }
        try {
          migrated = await prepareLegacySharedCodexSessionResume(
            {
              agent: 'codex',
              executionHostId: 'local',
              filePath: sessionSource.transcriptPath,
              codexHome: sessionSource.homePath
            },
            {
              isHostSystemDefaultRealHomeSelected: () =>
                runtimeHome.isHostSystemDefaultRealHomeSelected(),
              systemCodexHomePath: systemHomePath,
              leaveSwapToAccountRestart: effectiveUseSelectedAccount
            }
          )
        } catch (error) {
          // A credential-read refusal must never fall back to the old account.
          if (error instanceof ManagedCodexHomeTemporarilyUnavailableError) {
            throw error
          }
          // Failed migration can still resume from the verified origin home.
          console.warn(
            '[codex-session-resume] Legacy rollout migration failed; using origin home:',
            error
          )
        }
        if (effectiveUseSelectedAccount) {
          requireCrossHomeSharing = assertCrossHomeSharingAllowed(
            sessionSource.homePath,
            targetHome,
            deps.getSettings()
          )
        }
        let resumeHome = effectiveUseSelectedAccount
          ? await prepareCodexAccountRestartResume({
              sourceHome: sessionSource.homePath,
              transcriptPath: sessionSource.transcriptPath,
              targetHome,
              systemCodexHomePath: systemHomePath
            })
          : migrated.useRealCodexHome
            ? systemHomePath
            : sessionSource.homePath
        if (staysOnOwner && (await isApiProviderHome(resumeHome)) !== apiThread) {
          if (apiThread) {
            throw new ApiProviderRefusalError('thread-account-gone')
          }
          // A shared history also lists a login's thread under API accounts.
          resumeHome = await prepareCodexAccountRestartResume({
            sourceHome: sessionSource.homePath,
            transcriptPath: sessionSource.transcriptPath,
            targetHome: systemHomePath,
            systemCodexHomePath: systemHomePath
          })
        }
        forkConversation = !staysOnOwner && (await changesProvider(resumeHome))
        if (!effectiveUseSelectedAccount && automaticSwitching && !staysOnOwner) {
          if (isHomeBlocked(resumeHome)) {
            throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
          }
          requireEligibleAutomaticAccount = true
        }
        await prepareCodexPinnedLaunchHome(resumeHome, systemHomePath)
        if (requireEligibleAutomaticAccount || requireCrossHomeSharing) {
          assertAutomaticOwnerEligible(resumeHome)
        }
        return resumeHome
      }
    }
    let preparation = await prepareCodexSessionResume(resume)
    // Codex can still require the original account path after sharing stops.
    if (preparation.outcome === 'fresh' && systemPath && transcriptPath) {
      if (savedHome) {
        const restored = await restoreAccountRollout(
          savedHome,
          transcriptPath,
          systemHomePath,
          systemPath,
          sharingEnabled
        )
        if (restored === 'missing') {
          systemPath = undefined
        }
        if (restored === 'restored') {
          preparation = await prepareCodexSessionResume(resume)
          if (preparation.outcome === 'fresh') {
            throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
          }
        }
      }
      if (!savedHome && !automaticSwitching && !args.useSelectedAccount) {
        throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
      }
    }
    if (preparation.outcome === 'fresh') {
      // A removed API account takes its home along; a shared copy still tells who billed the thread.
      const copy =
        !accountChosen && preparation.claimedCodexProvenance
          ? await findTrustedCodexSessionResume({ ...lookup, transcriptPath: undefined })
          : null
      if (copy && (await runsOnApi(copy.transcriptPath))) {
        throw new ApiProviderRefusalError('thread-account-gone')
      }
      // Try the shared copy only after provenance has checked compressed and archived rollouts.
      if (systemPath && systemPath !== transcriptPath) {
        return prepareCodexSessionResumeForLaunch(
          { ...args, providerSession: { ...args.providerSession, transcriptPath: systemPath } },
          true
        )
      }
      if (
        automaticSwitching &&
        args.useSelectedAccount === true &&
        (preparation.claimedCodexProvenance || !transcriptPath)
      ) {
        throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
      }
      return preparation
    }
    return {
      ...preparation,
      ...(forkConversation ? { forkConversation: true as const } : {}),
      ...(keptOldAccount ? { windowsRestartKeptOldAccount: true } : {}),
      ...(requireEligibleAutomaticAccount || requireCrossHomeSharing
        ? { validateDispatch: assertAutomaticOwnerEligible }
        : {}),
      reconcileSharedRuntimeAuth:
        normalizeRuntimePathForComparison(preparation.codexHomePath) ===
        normalizeRuntimePathForComparison(getOrcaManagedCodexHomePath())
    }
  }

  return { prepareCodexSessionResumeForLaunch, prepareCodexPinnedLaunchHome }
}
