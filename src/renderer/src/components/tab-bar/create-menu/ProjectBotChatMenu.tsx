import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import { Bot as BotIcon, FolderGit2 } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '#shared/errors/error-message'
import type { Bot } from '#shared/bot-types'
import { getRepoRoutingConnectionId } from '#shared/execution-host/execution-host'
import { useHostBots, useBotsEnabled, startBotSession } from '@/lib/bot-catalog'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { BotAvatar } from '@/components/bots/avatars/BotAvatar'
import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'

async function start(bot: Bot, workspaceId: string) {
  try {
    const sessionId = await startBotSession(bot, {
      projectWorkspaceId: workspaceId,
      newChatId: createNonSecureContextUuid()
    })
    await activateAiVaultStructuredSession({ structuredSession: { sessionId, workspaceId } })
  } catch (error) {
    toast.error(errorMessage(error))
  }
}

export function ProjectBotChatMenu({
  bot,
  workspaceId
}: {
  bot?: Bot | null
  workspaceId: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const enabled = useBotsEnabled()
  const bots = useHostBots('local', enabled).filter((entry) => !entry.paused)
  const repos = useAppStoreKey('repos')
  const worktrees = useAppStoreKey('worktreesByRepo')
  const folders = useAppStoreKey('folderWorkspaces')
  if (
    !enabled ||
    !bots.length ||
    (bot && !bots.some((entry) => entry.id === bot.id && bot.hostId === 'local'))
  ) {
    return null
  }
  const choices = repos
    .filter((repo) => !getRepoRoutingConnectionId(repo))
    .flatMap((repo) =>
      (worktrees[repo.id] ?? []).map((tree) => ({
        id: tree.id,
        label: `${repo.displayName} · ${tree.branch || tree.path}`,
        path: tree.path
      }))
    )
  for (const folder of folders) {
    if (
      folder.executionHostId === 'local' &&
      folder.projectGroupId &&
      !bots.some((entry) => entry.folderWorkspaceId === folder.id)
    ) {
      choices.push({ id: `folder:${folder.id}`, label: folder.name, path: folder.folderPath })
    }
  }
  if (bot ? !choices.length : !choices.some((choice) => choice.id === workspaceId)) {
    return null
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {bot ? <FolderGit2 /> : <BotIcon />}
        {bot ? t('bots.projectChat.new', 'New project chat') : t('bots.projectChat.bots', 'Bots')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent scrollable className="max-h-80 max-w-sm">
        {bot
          ? choices.map((choice) => (
              <DropdownMenuItem
                key={choice.id}
                onSelect={() => void start(bot, choice.id)}
                title={choice.path}
              >
                <FolderGit2 />
                <div className="min-w-0">
                  <div className="truncate">{choice.label}</div>
                  <div className="truncate text-xs text-muted-foreground">{choice.path}</div>
                </div>
              </DropdownMenuItem>
            ))
          : bots.map((entry) => (
              <DropdownMenuItem key={entry.id} onSelect={() => void start(entry, workspaceId)}>
                <BotAvatar bot={entry} className="size-6 rounded-md" />
                <div className="min-w-0">
                  <div className="truncate">{entry.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {[entry.agent, entry.launch?.model].filter(Boolean).join(' · ')}
                  </div>
                </div>
              </DropdownMenuItem>
            ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
