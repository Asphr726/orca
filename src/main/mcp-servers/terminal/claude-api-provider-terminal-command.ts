import { homedir } from 'node:os'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { claudeTranscriptConfigDir } from '#shared/agent-accounts/claude/claude-pane-account-folder'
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
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import { claudeTerminalConfigDir } from './terminal-mcp-claude-adapters'
import { resolveAgentCommandCwd } from './terminal-mcp-delivery'
import { isApiProviderHome, readApiProviderHome } from '#shared/agent-accounts/api-provider-home'

const SETTINGS_ARG = /^--settings(?:=|$)/
const MODEL_ARG = /^--model(?:=|$)/
// These name the running account's own models; any other name belongs to one provider.
const MODEL_ALIAS = /^(?:default|best|fable|opus|sonnet|haiku|opusplan)(?:\[1m\])?$/i

type ClaudeTerminalLaunch = {
  command: string
  shell: AgentStartupShell
  env: Readonly<Record<string, string>>
  envToDelete: readonly string[]
  cwd: string | undefined
}

function parseClaudeCommand(command: string, shell: AgentStartupShell) {
  const slice = unwrapAgentCommandSlice(command, shell)
  const inner = command.slice(slice.start, slice.end)
  const parsed = tokenizeStartupCommand(inner, shell)
  const head = parsed.ok
    ? findAgentExecutableIndex(parsed.tokens, shell, (token) =>
        isAgentExecutableToken(token, ['claude'])
      )
    : -1
  if (!parsed.ok || head < 0) {
    return null
  }
  const { tokens, spans } = parsed
  const position = claudeSettingsPosition(tokens[head + 1])
  if (position === null) {
    return null
  }
  const terminator = tokens.indexOf('--', head + 1)
  const end = terminator === -1 ? tokens.length : terminator
  const optionsLike = (name: RegExp) => {
    const found: { from: number; to: number; value: string }[] = []
    for (let index = head + 1; index < end; index++) {
      if (name.test(tokens[index])) {
        const from = index
        const equals = tokens[index].indexOf('=')
        const value = equals === -1 ? tokens[++index] : tokens[index].slice(equals + 1)
        found.push({ from, to: Math.min(index, end - 1), value: value ?? '' })
      }
    }
    return found
  }
  const replaceOptions = (old: ReturnType<typeof optionsLike>, args: readonly string[]) => {
    let rebuilt = inner
    for (const { from, to } of old.toReversed()) {
      rebuilt = rebuilt.slice(0, spans[from - 1].end) + rebuilt.slice(spans[to].end)
    }
    const at = spans[head + position].end
    const quoted = args.map((arg) => ` ${quoteStartupArg(arg, shell)}`).join('')
    return `${command.slice(0, slice.start)}${rebuilt.slice(0, at)}${quoted}${rebuilt.slice(at)}${command.slice(slice.end)}`
  }
  return { slice, tokens, spans, head, optionsLike, replaceOptions }
}

/** A resumed session keeps its last model, which another account's provider may not have. */
export async function withClaudeAccountModel(
  launch: ClaudeTerminalLaunch,
  transcriptPath: string | undefined
): Promise<string> {
  const { command, shell } = launch
  const last = claudeTranscriptConfigDir(transcriptPath)
  const parsed = last ? parseClaudeCommand(command, shell) : null
  const home = parsed && (await claudeTerminalConfigDir(launch))
  if (
    !last ||
    !parsed ||
    !home ||
    normalizeRuntimePathForComparison(last) === normalizeRuntimePathForComparison(home) ||
    !((await isApiProviderHome(home)) || (await isApiProviderHome(last)))
  ) {
    return command
  }
  const own = parsed.optionsLike(MODEL_ARG)
  if (MODEL_ALIAS.test(own.at(-1)?.value ?? '')) {
    return command
  }
  const account = await readApiProviderHome(home)
  return parsed.replaceOptions(own, ['--model', account?.model ?? 'default'])
}

/**
 * A terminal's Claude command with an API provider account's routing in its one `--settings`.
 * A plain `claude` stays as typed: the pane's `claude` shell function adds the routing when it
 * runs, for the account selected then.
 */
export async function withClaudeApiProviderCommand(launch: ClaudeTerminalLaunch): Promise<string> {
  const { command } = launch
  const parsed = parseClaudeCommand(command, launch.shell)
  if (!parsed) {
    return command
  }
  const settings = parsed.optionsLike(SETTINGS_ARG)
  if (settings.length === 0 && parsed.tokens[parsed.head] === 'claude') {
    return command
  }
  const home = await claudeTerminalConfigDir(launch)
  const own = settings.at(-1)
  const cwd = resolveAgentCommandCwd(parsed.slice, launch.cwd)
  const args = own ? ['--settings', expandHome(own.value)] : []
  const routed = await withClaudeApiProviderSettings(args, home, cwd.ok ? cwd.cwd : undefined)
  if (routed === args) {
    return command
  }
  // What the shell would make of the value is unknown here.
  if (own && parsed.spans[own.to]?.shellExpands) {
    throw new ApiProviderAccountError('launch-settings-unreadable')
  }
  return parsed.replaceOptions(settings, routed)
}

function expandHome(value: string): string {
  return value.startsWith('~/') ? `${homedir()}${value.slice(1)}` : value
}
