import { homedir } from 'node:os'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { withClaudeApiProviderSettings } from '#shared/agent-accounts/claude/claude-api-provider-launch-settings'
import {
  findAgentExecutableIndex,
  isAgentExecutableToken,
  unwrapAgentCommandSlice
} from '#shared/agent-launch/startup/agent-executable-args'
import {
  quoteStartupArg,
  tokenizeStartupCommand,
  type AgentStartupShell
} from '#shared/agent-launch/startup/tui-agent-startup-shell'
import { claudeSettingsPosition } from '#shared/agent-status/title/claude-cli-subcommands'
import { claudeTerminalConfigDir } from '../../../mcp-servers/terminal/terminal-mcp-claude-adapters'
import { resolveAgentCommandCwd } from '../../../mcp-servers/terminal/terminal-mcp-delivery'

const SETTINGS_ARG = /^--settings(?:=|$)/

/**
 * A terminal's Claude command with an API provider account's routing in its one `--settings`.
 * A plain `claude` stays as typed: the pane's `claude` shell function adds the routing when it
 * runs, for the account selected then.
 */
export async function withClaudeApiProviderCommand(launch: {
  command: string
  shell: AgentStartupShell
  env: Readonly<Record<string, string>>
  envToDelete: readonly string[]
  cwd: string | undefined
}): Promise<string> {
  const { command, shell } = launch
  const slice = unwrapAgentCommandSlice(command, shell)
  const inner = command.slice(slice.start, slice.end)
  const parsed = tokenizeStartupCommand(inner, shell)
  const head = parsed.ok
    ? findAgentExecutableIndex(parsed.tokens, shell, (token) =>
        isAgentExecutableToken(token, ['claude'])
      )
    : -1
  if (!parsed.ok || head < 0) {
    return command
  }
  const { tokens, spans } = parsed
  const position = claudeSettingsPosition(tokens[head + 1])
  if (position === null) {
    return command
  }
  const terminator = tokens.indexOf('--', head + 1)
  const end = terminator === -1 ? tokens.length : terminator
  const settings: { from: number; to: number; value: string }[] = []
  for (let index = head + 1; index < end; index++) {
    if (!SETTINGS_ARG.test(tokens[index])) {
      continue
    }
    const from = index
    const inline = tokens[index].startsWith('--settings=')
    const value = inline ? tokens[index].slice('--settings='.length) : tokens[++index]
    settings.push({ from, to: index, value: value ?? '' })
  }
  if (settings.length === 0 && tokens[head] === 'claude') {
    return command
  }
  const home = await claudeTerminalConfigDir(launch)
  const own = settings.at(-1)
  const cwd = resolveAgentCommandCwd(slice, launch.cwd)
  const args = own ? ['--settings', expandHome(own.value)] : []
  const routed = withClaudeApiProviderSettings(args, home, cwd.ok ? cwd.cwd : undefined)
  if (routed === args) {
    return command
  }
  // What the shell would make of the value is unknown here.
  if (own && spans[own.to]?.shellExpands) {
    throw new ApiProviderAccountError('launch-settings-unreadable')
  }
  let rebuilt = inner
  for (const { from, to } of settings.toReversed()) {
    rebuilt = rebuilt.slice(0, spans[from - 1].end) + rebuilt.slice(spans[to].end)
  }
  const at = spans[head + position].end
  const quoted = routed.map((arg) => ` ${quoteStartupArg(arg, shell)}`).join('')
  return `${command.slice(0, slice.start)}${rebuilt.slice(0, at)}${quoted}${rebuilt.slice(at)}${command.slice(slice.end)}`
}

function expandHome(value: string): string {
  return value.startsWith('~/') ? `${homedir()}${value.slice(1)}` : value
}
