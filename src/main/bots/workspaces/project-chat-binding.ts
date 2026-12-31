import { realpath, stat } from 'node:fs/promises'
import { sep } from 'node:path'
import type {
  ProjectChatBinding,
  AgentSessionExecutionLocation
} from '#shared/agent-session/lifecycle/agent-session-record'
import type { Bot } from '#shared/bot-types'
import { getRepoRoutingConnectionId } from '#shared/execution-host/execution-host'
import { projectGroupIdFromRepoId } from '#shared/folder-workspaces/folder-workspace-worktree'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { botHomeFolder, botsRootFolder } from './bot-home'
import type { BotProjectRuntimeEnvStore } from './bot-project-runtime-env'

function projectFor(store: BotProjectRuntimeEnvStore, repoId: string) {
  const setup = store.getProjectHostSetups?.().find((row) => row.repoId === repoId)
  return (
    store
      .getProjects?.()
      .find(
        (project) =>
          project.id === setup?.projectId ||
          project.members?.some((member) => member.repoId === repoId) ||
          project.sourceRepoIds?.includes(repoId)
      )?.id ?? null
  )
}

export async function resolveProjectChatBinding(
  runtime: OrcaRuntimeService,
  bot: Bot,
  workspaceId: string
): Promise<ProjectChatBinding> {
  const store = runtime.parts.host.requireStore()
  const worktree = await runtime.parts.catalog.resolveWorkspaceSelector(`id:${workspaceId}`, {
    requireUsableFolderPath: true
  })
  const { repoId, path: cwd } = worktree
  const repo = store.getRepo(repoId)
  const folder = workspaceId.startsWith('folder:')
    ? store.getFolderWorkspace(workspaceId.slice(7))
    : null
  if (
    worktree.id !== workspaceId ||
    (folder
      ? folder.executionHostId !== 'local' || !projectGroupIdFromRepoId(repoId)
      : !repo || getRepoRoutingConnectionId(repo))
  ) {
    throw new Error('Choose a registered workspace on this computer.')
  }
  const realCwd = await realpath(cwd)
  const root = await realpath(botsRootFolder())
  if (
    realCwd === root ||
    realCwd.startsWith(root + sep) ||
    root.startsWith(realCwd + sep) ||
    !(await stat(realCwd)).isDirectory()
  ) {
    throw new Error('The project folder must be separate from Bot storage.')
  }
  return {
    workspaceName: [repo?.displayName ?? folder?.name, worktree.branch || cwd]
      .filter(Boolean)
      .join(' · '),
    botId: bot.id,
    homeId: bot.folderWorkspaceId,
    repoId,
    workspaceId,
    cwd,
    realCwd,
    projectId: projectFor(store, repoId)
  }
}

export function projectChatBot(
  location: AgentSessionExecutionLocation,
  bot: Bot | undefined | null,
  store: BotProjectRuntimeEnvStore
): Bot {
  const binding = location.projectBot
  if (
    !binding ||
    !bot ||
    bot.paused ||
    bot.id !== binding.botId ||
    bot.folderWorkspaceId !== binding.homeId ||
    location.executionHostId !== 'local' ||
    location.wslDistro !== null ||
    location.workspaceId !== binding.workspaceId ||
    projectFor(store, binding.repoId) !== binding.projectId ||
    (!binding.workspaceId.startsWith('folder:') && !store.getRepo?.(binding.repoId))
  ) {
    throw new Error(
      'Project bot binding unavailable. Restore the original bot and workspace or start a new chat.'
    )
  }
  return {
    ...bot,
    projectId: binding.projectId ?? undefined,
    projectSecretGrants: bot.projectId === binding.projectId ? bot.projectSecretGrants : undefined
  }
}

export async function projectChatHome(bot: Bot, binding: ProjectChatBinding, cwd: string) {
  const home = botHomeFolder(bot)
  if ((await realpath(cwd)) !== binding.realCwd || !(await stat(home)).isDirectory()) {
    throw new Error('Project bot folder changed. Restore the original folders or start a new chat.')
  }
  return home
}
