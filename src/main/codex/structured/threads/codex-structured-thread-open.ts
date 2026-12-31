import { ApiProviderRefusalError } from '#shared/agent-accounts/api-provider-account'
import { AgentSessionAcquisitionRefusal } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import {
  providerDiagnostic,
  withProviderDiagnostic
} from '../../../../shared/agent-session/failures/agent-session-failure'
import { throwIfSignalAborted } from '../../../../shared/concurrency/abort-signal-reason'
import {
  isCodexAppServerRequestError,
  type CodexAppServerRequestError
} from '../../app-server/codex-app-server-request-error'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import {
  codexThreadStuckOnOrcaServer,
  waitForCodexThreadClosings,
  waitForCodexWriterRelease
} from '../../app-server/codex-thread-closings'
import { getSystemCodexHomePath } from '../../configuration/homes/codex-home-paths'
import { forgetArchivedWorkerThread } from '../../history/archive/codex-archived-worker-threads'
import {
  cancelCodexThreadArchive,
  isCodexThreadArchived,
  reindexRestoredCodexThread,
  restoreCodexThread
} from '../../history/archive/codex-thread-archive'
import type { CodexStructuredPermissionPolicy } from '../../../../shared/agent-launch/permissions/codex-permission-policy'
import { errorMessage } from '#shared/errors/error-message'
import { CODEX_API_PROVIDER_ID } from '../../../providers/accounts/api-provider/codex-api-provider-config'
import { codexRefusedThreadServer } from '../../../bots/tools/bot-tools-codex-conflicts'
import { readCodexJournalRecord } from '../journal/codex-structured-journal-translation-values'
import { readCodexThreadId } from '../../app-server/codex-structured-thread-facts'
import {
  readCodexSandboxPolicy,
  type CodexSandboxPolicy
} from '../launch/codex-structured-sandbox-policy'

export type CodexOpenedThread = {
  threadId: string
  reportedPermissionMode?: string | null
  supersededThreadId?: string
  /** This thread continues a copy of that one, which its own provider could not continue here. */
  forkedFromThreadId?: string
  thread?: Record<string, unknown>
  historyMode?: 'legacy' | 'paginated'
  model?: string
  effort?: string | null
  /** Present, including null, only when this app-server reports the effective tier. */
  serviceTier?: string | null
  sandbox?: CodexSandboxPolicy
  /** Absent when an older app-server resumes the thread. */
  collaborationMode?: unknown
  ephemeral?: true
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/** Only this thread-specific resume error proves no rollout; archived resumes report "is archived". */
function isCodexNoRolloutError(
  error: unknown,
  threadId: string
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    error.code === -32600 &&
    error.message.endsWith(`no rollout found for thread id ${threadId}`)
  )
}

/** Codex refuses to resume or copy an archived thread until it is unarchived. */
function isCodexArchivedThreadError(
  error: unknown,
  threadId: string
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    (error.method === 'thread/resume' || error.method === 'thread/fork') &&
    error.code === -32600 &&
    /\b(?:session|thread)\s+(\S+)\s+is archived\b/i.exec(error.message)?.[1] === threadId
  )
}

function isCodexActiveWriterError(
  error: unknown,
  threadId: string
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    error.code === -32600 &&
    /\bthread\s+(\S+)\s+already has an active writer\b/i.exec(error.message)?.[1] === threadId
  )
}

/** Codex 0.174 keeps a thread's writer when saving fails at close, so this server can't reopen it. */
function isCodexStuckWriterError(
  error: unknown,
  threadId: string
): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    error.code === -32603 &&
    /\bthread\s+(\S+)\s+already has a live local writer\b/i.exec(error.message)?.[1] === threadId
  )
}

/** A login's home does not know the provider an API account's threads are saved with. */
function isCodexApiThreadError(error: unknown): error is CodexAppServerRequestError {
  return (
    isCodexAppServerRequestError(error) &&
    error.method === 'thread/resume' &&
    readCodexJournalRecord(error.data).type === 'modelProviderNotConfigured' &&
    readCodexJournalRecord(error.data).modelProvider === CODEX_API_PROVIDER_ID
  )
}

function accountMoveRefusal(detail: string, cause?: unknown): Error {
  const refusal = Object.assign(new ApiProviderRefusalError('account-move-refused'), { cause })
  return withProviderDiagnostic(
    Object.assign(new AgentSessionAcquisitionRefusal(`${refusal.message} ${detail}`), {
      cause: refusal
    }),
    providerDiagnostic(detail, 'log')
  )
}

/** Set keys merge after Codex's inheritance filter, preserving Orca identity under inherit = core. */
function shellEnvironmentSetConfig(
  env: Record<string, string> | undefined
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env ?? {}).map(([key, value]) => [`shell_environment_policy.set.${key}`, value])
  )
}

/** What the opens of one start learned about the saved thread they resume. */
type CodexResumeEvidence = { archived: boolean }

export async function openCodexThread(
  connection: Pick<CodexAppServerConnection, 'request' | 'markOutdated'>,
  launch: {
    cwd: string
    /** null is the user's own home. */
    codexHome?: string | null
    resumeThreadId: string | null
    supersedeIfUnsaved?: boolean
    permissionPolicy?: CodexStructuredPermissionPolicy
    /** Avoid a duplicate base prompt caused by switching models on the first turn. */
    model?: string
    /** Set when the home is an API account's: the model it runs when the chat has none. */
    apiModel?: string
    threadConfig?: Record<string, unknown>
    commandEnv?: Record<string, string>
    developerInstructions?: string
    ephemeral?: boolean
    resumeEvidence?: CodexResumeEvidence
  },
  /** null: no deadline; the start that opens the thread bounds it (`signal`). */
  timeoutMs: number | null | undefined,
  signal?: AbortSignal
): Promise<CodexOpenedThread> {
  const resumeThreadId = launch.resumeThreadId
  const config = { ...launch.threadConfig, ...shellEnvironmentSetConfig(launch.commandEnv) }
  const threadSettings = {
    cwd: launch.cwd,
    ...launch.permissionPolicy,
    ...(Object.keys(config).length > 0 ? { config } : {}),
    // On resume too: Codex doesn't save these, and a compaction rebuilds the context without them.
    ...(launch.developerInstructions ? { developerInstructions: launch.developerInstructions } : {})
  }
  const startThread = (): Promise<unknown> => {
    throwIfSignalAborted(signal)
    return connection.request(
      'thread/start',
      {
        ...threadSettings,
        // Codex shows a server's form in Full Access only on a user thread.
        threadSource: 'user',
        ...(launch.ephemeral ? { ephemeral: true } : {}),
        ...(launch.model ? { model: launch.model } : {})
      },
      { timeoutMs }
    )
  }
  let supersededThreadId: string | undefined
  let forkedFromThreadId: string | undefined
  let opened: unknown
  // A retry without a refused MCP server must still protect an archived conversation.
  const evidence = launch.resumeEvidence ?? { archived: false }
  /** Unarchives the thread that `error` names as archived, then runs `retry`; else throws `error`. */
  const retryUnarchived = async (
    error: unknown,
    threadId: string,
    retry: () => Promise<unknown>
  ): Promise<unknown> => {
    if (!isCodexArchivedThreadError(error, threadId)) {
      throw error
    }
    evidence.archived = true
    throwIfSignalAborted(signal)
    await connection
      .request('thread/unarchive', { threadId }, { timeoutMs })
      .catch((unarchiveError: unknown) => {
        // Something else already unarchived it; the retry below reopens it.
        if (
          !isCodexAppServerRequestError(unarchiveError) ||
          !/\bno archived rollout found for thread id\b/i.test(unarchiveError.message)
        ) {
          throw Object.assign(error, { cause: unarchiveError })
        }
      })
    return retry()
  }
  const apiModel = launch.apiModel && (launch.model ?? launch.apiModel)
  const fork = async (threadId: string): Promise<unknown> => {
    const model = apiModel ?? launch.model
    forkedFromThreadId = threadId
    const requestFork = (): Promise<unknown> => {
      throwIfSignalAborted(signal)
      return connection.request(
        'thread/fork',
        {
          threadId,
          ...threadSettings,
          threadSource: 'user',
          excludeTurns: true,
          ...(apiModel ? { modelProvider: CODEX_API_PROVIDER_ID } : {}),
          ...(model ? { model } : {})
        },
        { timeoutMs }
      )
    }
    return requestFork()
      .catch((error: unknown) => retryUnarchived(error, threadId, requestFork))
      .catch((error: unknown) => {
        throwIfSignalAborted(signal)
        // The caller opens again without this server, so its error passes as Codex gave it.
        if (codexRefusedThreadServer(error, config) !== null) {
          throw error
        }
        throw accountMoveRefusal(errorMessage(error), error)
      })
  }
  // A thread keeps the provider it was saved with, whichever home resumes it.
  const savedProvider =
    resumeThreadId && apiModel
      ? await connection
          .request('thread/read', { threadId: resumeThreadId, includeTurns: false }, { timeoutMs })
          .then((read) =>
            nonEmptyString(
              readCodexJournalRecord(readCodexJournalRecord(read).thread).modelProvider
            )
          )
          .catch(() => null)
      : null
  if (!resumeThreadId) {
    opened = await startThread()
  } else if (savedProvider && savedProvider !== CODEX_API_PROVIDER_ID) {
    opened = await fork(resumeThreadId)
  } else {
    // Omitting model preserves the resumed thread's model, provider and effort.
    const resumeParams = {
      threadId: resumeThreadId,
      ...threadSettings,
      ...(savedProvider ? { model: apiModel } : {})
    }
    const requestResume = (): Promise<unknown> => {
      throwIfSignalAborted(signal)
      return connection.request(
        'thread/resume',
        { ...resumeParams, excludeTurns: true },
        { timeoutMs }
      )
    }
    let retriedClosing = false
    let retriedWriter = false
    const resume = (): Promise<unknown> =>
      requestResume().catch(async (error: unknown) => {
        if (
          !retriedClosing &&
          isCodexAppServerRequestError(error) &&
          error.method === 'thread/resume' &&
          error.code === -32600 &&
          /\bthread\s+(\S+)\s+is closing\b/i.exec(error.message)?.[1] === resumeThreadId
        ) {
          retriedClosing = true
          await waitForCodexThreadClosings(resumeThreadId, signal)
          return resume()
        }
        if (!retriedWriter && isCodexActiveWriterError(error, resumeThreadId)) {
          retriedWriter = true
          await waitForCodexWriterRelease(resumeThreadId, signal)
          return resume()
        }
        throw error
      })
    // A retry without a refused MCP server must still protect an archived conversation.
    const evidence = launch.resumeEvidence ?? { archived: false }
    const codexHome = launch.codexHome === null ? getSystemCodexHomePath() : launch.codexHome
    try {
      await cancelCodexThreadArchive(resumeThreadId)
      opened = await resume().catch(async (error: unknown) => {
        if (!isCodexArchivedThreadError(error, resumeThreadId)) {
          // An account home that never saw the archive only finds the rollout gone.
          if (
            codexHome &&
            isCodexNoRolloutError(error, resumeThreadId) &&
            (await isCodexThreadArchived(resumeThreadId, codexHome))
          ) {
            evidence.archived = true
            if (await restoreCodexThread(resumeThreadId, codexHome)) {
              return resume()
            }
          }
          throw error
        }
        evidence.archived = true
        throwIfSignalAborted(signal)
        await connection
          .request('thread/unarchive', { threadId: resumeThreadId }, { timeoutMs })
          .catch(async (unarchiveError: unknown) => {
            // Something else already unarchived it; the retry below reopens it.
            if (
              !isCodexAppServerRequestError(unarchiveError) ||
              !/\bno archived rollout found for thread id\b/i.test(unarchiveError.message)
            ) {
              throw Object.assign(error, { cause: unarchiveError })
            }
            if (codexHome) {
              await reindexRestoredCodexThread(resumeThreadId, codexHome)
            }
          })
        const reopened = await resume()
        await forgetArchivedWorkerThread(resumeThreadId)
        return reopened
      })
    } catch (error) {
      throwIfSignalAborted(signal)
      const stuckWriter = isCodexStuckWriterError(error, resumeThreadId)
      if (stuckWriter) {
        connection.markOutdated?.(resumeThreadId)
      }
      if (stuckWriter || isCodexActiveWriterError(error, resumeThreadId)) {
        throw withProviderDiagnostic(
          Object.assign(
            new AgentSessionAcquisitionRefusal(
              error.message,
              stuckWriter || codexThreadStuckOnOrcaServer(resumeThreadId)
                ? 'conversationHeldByOrcaServer'
                : 'conversationOpenElsewhere'
            ),
            { cause: error }
          ),
          providerDiagnostic(error.providerDiagnostic?.text ?? error.message, 'log')
        )
      }
      if (!apiModel && isCodexApiThreadError(error)) {
        opened = await fork(resumeThreadId)
      } else {
        if (!isCodexNoRolloutError(error, resumeThreadId)) {
          throw error
        }
        if (!launch.supersedeIfUnsaved || evidence.archived) {
          throw withProviderDiagnostic(
            Object.assign(
              new AgentSessionAcquisitionRefusal(error.message, 'savedConversationMissing'),
              { cause: error }
            ),
            providerDiagnostic(error.providerDiagnostic?.text ?? error.message, 'log')
          )
        }
        supersededThreadId = resumeThreadId
        opened = await startThread()
      }
    }
  }
  const threadId = readCodexThreadId(opened)
  if (!threadId) {
    throw new Error('codex app-server did not name the thread it opened')
  }
  const replaced = supersededThreadId ?? forkedFromThreadId
  if (replaced === undefined && resumeThreadId && threadId !== resumeThreadId) {
    throw new Error(`codex app-server resumed ${threadId} instead of ${resumeThreadId}`)
  }
  if (forkedFromThreadId === threadId) {
    throw accountMoveRefusal('Codex returned the same conversation instead of a copy.')
  }
  const result = opened as Record<string, unknown>
  const openedProvider = nonEmptyString(result.modelProvider)
  if (apiModel && openedProvider && openedProvider !== CODEX_API_PROVIDER_ID) {
    throw accountMoveRefusal(`Codex opened it on the provider ${openedProvider}.`)
  }
  const thread =
    typeof result.thread === 'object' && result.thread !== null
      ? (result.thread as Record<string, unknown>)
      : {}
  const model = nonEmptyString(result.model)
  const effort = nonEmptyString(result.reasoningEffort)
  const serviceTierKnown = Object.hasOwn(result, 'serviceTier')
  const serviceTier = nonEmptyString(result.serviceTier)
  const sandbox = readCodexSandboxPolicy(result.sandbox)
  const started = !resumeThreadId || supersededThreadId !== undefined
  const ephemeral = thread.ephemeral === true || (launch.ephemeral === true && started)
  const collaborationMode = started ? { mode: 'default' } : result.collaborationMode
  return {
    threadId,
    reportedPermissionMode: reportedCodexPermissionMode(result),
    ...(supersededThreadId === undefined ? {} : { supersededThreadId }),
    ...(forkedFromThreadId === undefined ? {} : { forkedFromThreadId }),
    thread,
    ...(ephemeral ? { ephemeral: true as const } : {}),
    ...(thread.historyMode === 'legacy' || thread.historyMode === 'paginated'
      ? { historyMode: thread.historyMode }
      : {}),
    ...(model ? { model } : {}),
    ...(effort || result.reasoningEffort === null ? { effort } : {}),
    ...(sandbox ? { sandbox } : {}),
    ...(collaborationMode ? { collaborationMode } : {}),
    ...(serviceTierKnown ? { serviceTier } : {})
  }
}

/** Unrecognized policies remain the agent's settings rather than a guessed Orca mode. */
export function reportedCodexPermissionMode(reply: Record<string, unknown>): string | null {
  const approval = reply.approvalPolicy ?? reply.approval_policy
  const reviewer = reply.approvalsReviewer ?? reply.approvals_reviewer
  const sandbox = reply.sandbox
  const sandboxType =
    typeof sandbox === 'object' && sandbox !== null && 'type' in sandbox ? sandbox.type : sandbox
  const readOnly = sandboxType === 'readOnly' || sandboxType === 'read-only'
  const workspace = sandboxType === 'workspaceWrite' || sandboxType === 'workspace-write'
  const full = sandboxType === 'dangerFullAccess' || sandboxType === 'danger-full-access'
  if (approval === 'on-request' && reviewer === 'user' && readOnly) {
    return 'ask'
  }
  if (approval === 'on-request' && reviewer === 'auto_review' && workspace) {
    return 'auto'
  }
  if (readOnly) {
    return 'read-only'
  }
  if (full && approval === 'never') {
    return 'full-access'
  }
  // Orca's Ask is read-only, so a writable workspace is never named Ask: it edits without asking.
  return null
}
