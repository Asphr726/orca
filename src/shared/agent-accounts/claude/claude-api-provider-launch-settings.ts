import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { isDefinitiveAbsence } from '../../errors/definitive-filesystem-absence'
import { parseJsonWithoutByteOrderMark } from '../../text/byte-order-mark'
import { claudeSettingsPosition } from '../../agent-status/title/claude-cli-subcommands'
import { isPlainRecord } from '../../validation/plain-record'
import { ApiProviderAccountError } from '../api-provider-account'
import { readApiProviderHome } from '../api-provider-home'
import {
  CLAUDE_API_PROVIDER_MERGED_DIR,
  CLAUDE_API_PROVIDER_SETTINGS_FILE
} from './claude-api-provider-files'

type Settings = Record<string, unknown>

async function readApiProviderRouting(home: string | null | undefined): Promise<Settings | null> {
  if (!home) {
    return null
  }
  let text: string
  try {
    text = await readFile(join(home, CLAUDE_API_PROVIDER_SETTINGS_FILE), 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error) && (await readApiProviderHome(home)) === null) {
      return null
    }
    throw new ApiProviderAccountError('account-broken')
  }
  try {
    const routing: unknown = JSON.parse(text)
    if (isPlainRecord(routing) && isPlainRecord(routing.env)) {
      return routing
    }
  } catch {}
  throw new ApiProviderAccountError('account-broken')
}

/** The account's routing wins; everything else the launch asked for is kept. */
export function mergeClaudeApiProviderSettings(own: Settings, routing: Settings): Settings {
  const env = isPlainRecord(own.env) ? own.env : {}
  return { ...own, ...routing, env: { ...env, ...(isPlainRecord(routing.env) ? routing.env : {}) } }
}

async function writeMergedSettings(home: string, settings: Settings): Promise<string> {
  const text = `${JSON.stringify(settings, null, 2)}\n`
  const folder = join(home, CLAUDE_API_PROVIDER_MERGED_DIR)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, `${createHash('sha256').update(text).digest('hex')}.json`)
  const staged = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(staged, text, { flag: 'wx', mode: 0o600 })
    await rename(staged, path)
  } finally {
    await rm(staged, { force: true })
  }
  return path
}

/** One `--settings` value for this launch; `own` is the value it already had. */
async function mergedSettingsValue(
  own: string | undefined,
  home: string,
  routing: Settings,
  cwd: string | undefined
): Promise<string> {
  if (own === undefined) {
    return join(home, CLAUDE_API_PROVIDER_SETTINGS_FILE)
  }
  const inline = /^\{.*\}$/s.test(own.trim())
  try {
    const parsed = parseJsonWithoutByteOrderMark(
      inline ? own : await readFile(resolve(cwd ?? process.cwd(), own), 'utf8')
    )
    if (isPlainRecord(parsed)) {
      const merged = mergeClaudeApiProviderSettings(parsed, routing)
      // A file's contents may be secret, so they never move onto the command line.
      return inline ? JSON.stringify(merged) : await writeMergedSettings(home, merged)
    }
  } catch {}
  throw new ApiProviderAccountError('launch-settings-unreadable')
}

/** The arguments without their `--settings` options, and the last of those, which is Claude's. */
function splitSettings<Argument>(args: Argument[]): { kept: Argument[]; own?: string } {
  const kept: Argument[] = []
  let own: string | undefined
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--') {
      kept.push(...args.slice(index))
      break
    }
    if (arg === '--settings') {
      const value = args[++index]
      if (typeof value !== 'string') {
        throw new ApiProviderAccountError('launch-settings-unreadable')
      }
      own = value
    } else if (typeof arg === 'string' && arg.startsWith('--settings=')) {
      own = arg.slice('--settings='.length)
    } else {
      kept.push(arg)
    }
  }
  return own === undefined ? { kept } : { kept, own }
}

type EditClaudeArgs = <Argument>(args: Argument[]) => (Argument | string)[]

/** Reads what `withClaudeApiProviderSettings` needs, for a launch that edits its arguments later. */
export async function prepareClaudeApiProviderSettings(
  args: readonly unknown[],
  home: string | null | undefined,
  cwd?: string
): Promise<EditClaudeArgs> {
  const routing = await readApiProviderRouting(home)
  const position = claudeSettingsPosition(args[0])
  if (!home || !routing || position === null) {
    return (args) => args
  }
  const value = await mergedSettingsValue(splitSettings([...args]).own, home, routing, cwd)
  return <Argument>(args: Argument[]) => {
    const edited: (Argument | string)[] = splitSettings(args).kept
    return edited.toSpliced(position, 0, '--settings', value)
  }
}

/**
 * Claude arguments for a launch from `home`: unchanged unless it is an API provider account's.
 * Claude reads only its last `--settings`, so an earlier one is folded into a single value.
 */
export async function withClaudeApiProviderSettings<Argument = string>(
  args: Argument[],
  home: string | null | undefined,
  cwd?: string
): Promise<(Argument | string)[]> {
  return (await prepareClaudeApiProviderSettings(args, home, cwd))(args)
}

/** The same for the Agent SDK, where `settings` outranks the `--settings` in `extraArgs`. */
export async function withClaudeApiProviderSdkSettings<
  Options extends { settings?: string | object; extraArgs?: Record<string, string | null> }
>(options: Options, home: string | null | undefined, cwd?: string): Promise<Options> {
  const routing = await readApiProviderRouting(home)
  if (!home || !routing) {
    return options
  }
  const { settings: configured, ...extraArgs } = options.extraArgs ?? {}
  const own = options.settings ?? configured ?? undefined
  return {
    ...options,
    extraArgs,
    settings: await mergedSettingsValue(
      typeof own === 'object' ? JSON.stringify(own) : own,
      home,
      routing,
      cwd
    )
  }
}
