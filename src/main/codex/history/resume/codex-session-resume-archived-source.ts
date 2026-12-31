import { realpath } from 'node:fs/promises'
import { lstatIfPresent } from '../bridges/codex-legacy-session-copy-name-ops'
import { errnoCodeOrUnknown } from '#shared/errors/errno-code'
import { AtomicNoReplaceUnsupportedError } from '../rollouts/codex-rollout-copy'
import { resolveTrustedCodexSessionResume } from './codex-session-resume-home'
import type { VerifiedCodexResumeSource } from './codex-session-resume-preparation'
import { isArchivedCodexRolloutPath, liveCodexRolloutPath } from './codex-rollout-layout'
import { isCodexThreadArchived, restoreCodexThread } from '../archive/codex-thread-archive'
import { prepareCodexAccountRestartResume } from './codex-legacy-session-resume'
import {
  CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE,
  codexHomePathsEqual
} from '../../../pty/host-env/codex-home'

/** `codex resume` refuses an archived thread, and Orca archives finished workers' threads. */
export async function restoreArchivedResumeSource(
  threadId: string,
  source: VerifiedCodexResumeSource
): Promise<VerifiedCodexResumeSource> {
  return isArchivedCodexRolloutPath(source.transcriptPath) &&
    (await restoreCodexThread(threadId, source.homePath))
    ? { ...source, transcriptPath: liveCodexRolloutPath(source.transcriptPath) }
    : source
}

/** An archived thread has no live rollout to tell which account it was saved on. */
export async function restoreThreadIfArchived(threadId: string, home: string): Promise<boolean> {
  return (await isCodexThreadArchived(threadId, home)) && restoreCodexThread(threadId, home)
}

export async function trustedSavedHome(saved: string, homes: string[]) {
  const exact = homes.find((home) => codexHomePathsEqual(home, saved))
  if (exact) {
    return exact
  }
  const physical = await realpath(saved).catch(() => null)
  if (physical) {
    for (const home of homes) {
      if (codexHomePathsEqual(await realpath(home).catch(() => null), physical)) {
        return home
      }
    }
  }
  return undefined
}

export async function restoreAccountRollout(
  home: string,
  path: string,
  systemHome: string,
  systemPath: string,
  sharingEnabled: boolean
) {
  try {
    if (await lstatIfPresent(path)) {
      return 'missing'
    }
    if (sharingEnabled) {
      return 'system'
    }
    const source = await resolveTrustedCodexSessionResume({
      transcriptPath: systemPath,
      trustedCodexHomes: [systemHome],
      requireReadable: true
    })
    if (!source) {
      return 'missing'
    }
    await prepareCodexAccountRestartResume({
      sourceHome: systemHome,
      transcriptPath: source.transcriptPath,
      targetHome: home,
      systemCodexHomePath: systemHome
    })
    return 'restored'
  } catch (error) {
    const cause = error instanceof Error && error.cause
    if (cause instanceof AtomicNoReplaceUnsupportedError) {
      const code = errnoCodeOrUnknown(cause.cause)
      // Linux reports EPERM when the filesystem lacks hard links.
      if (code !== 'EACCES' && (code !== 'EPERM' || process.platform === 'linux')) {
        return 'system'
      }
    }
    throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE, { cause: error })
  }
}
