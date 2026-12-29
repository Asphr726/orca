import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { CLAUDE_API_PROVIDER_SETTINGS_FILE } from '#shared/agent-accounts/claude/claude-api-provider-files'
import { mergeClaudeApiProviderSettings } from '#shared/agent-accounts/claude/claude-api-provider-launch-settings'
import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import { isPlainRecord } from '#shared/validation/plain-record'
import { writeApiProviderFile, writeApiProviderHome } from './api-provider-home-marker'
import {
  API_PROVIDER_KEYCHAIN_SERVICE,
  apiProviderHomeOf,
  readApiProviderHome,
  type ApiProviderAccountRecord,
  type ApiProviderHome
} from '#shared/agent-accounts/api-provider-home'

const ACCOUNT_MODEL_ENV = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL'
]

// Blank, not absent: Claude applies these over the variables its process inherited.
const BLANKED_ENV = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_UNIX_SOCKET',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_GATEWAY',
  'CLAUDE_CODE_USE_MANTLE',
  'CLAUDE_CODE_USE_VERTEX'
]

/** The key is handed over only while Claude still talks to the account's own address. */
function claudeApiKeyHelper(account: ApiProviderHome): string {
  return `[ "$ANTHROPIC_BASE_URL" = ${quotePosixShell(account.baseUrl)} ] && exec /usr/bin/security find-generic-password -s ${quotePosixShell(API_PROVIDER_KEYCHAIN_SERVICE)} -a ${quotePosixShell(account.keyAccount)} -w`
}

export function claudeApiProviderRouting(account: ApiProviderHome): Record<string, unknown> {
  return {
    apiKeyHelper: claudeApiKeyHelper(account),
    env: {
      ANTHROPIC_BASE_URL: account.baseUrl,
      ...Object.fromEntries(ACCOUNT_MODEL_ENV.map((name) => [name, account.model])),
      ...Object.fromEntries(BLANKED_ENV.map((name) => [name, '']))
    }
  }
}

/** `settings` for the settings.json of `account`'s home; the same object without an account. */
export function withClaudeApiProviderHomeSettings(
  account: ApiProviderHome | null,
  settings: Record<string, unknown>
): Record<string, unknown> {
  return account
    ? {
        ...mergeClaudeApiProviderSettings(settings, claudeApiProviderRouting(account)),
        model: account.model
      }
    : settings
}

async function readJsonRecord(path: string): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = JSON.parse(await readFile(path, 'utf8'))
    return isPlainRecord(value) ? value : null
  } catch {
    return null
  }
}

/** Each file is replaced whole, so no reader sees the new address with the old key's name. */
export async function writeClaudeApiProviderHome(
  home: string,
  account: ApiProviderAccountRecord
): Promise<void> {
  const marker = await writeApiProviderHome('claude', home, account)
  await writeApiProviderFile(
    join(home, CLAUDE_API_PROVIDER_SETTINGS_FILE),
    claudeApiProviderRouting(marker)
  )
  const settingsPath = join(home, 'settings.json')
  await writeApiProviderFile(
    settingsPath,
    withClaudeApiProviderHomeSettings(marker, (await readJsonRecord(settingsPath)) ?? {})
  )
}

function holdsClaudeRouting(settings: unknown, routing: Record<string, unknown>): boolean {
  if (!isPlainRecord(settings) || !isPlainRecord(settings.env) || !isPlainRecord(routing.env)) {
    return false
  }
  const { env } = settings
  return (
    settings.apiKeyHelper === routing.apiKeyHelper &&
    Object.entries(routing.env).every(([name, value]) => env[name] === value)
  )
}

export async function claudeApiProviderHomeMatches(
  home: string,
  account: ApiProviderAccountRecord
): Promise<boolean> {
  const expected = apiProviderHomeOf('claude', account)
  const routing = claudeApiProviderRouting(expected)
  return (
    isDeepStrictEqual(await readApiProviderHome(home), expected) &&
    isDeepStrictEqual(
      await readJsonRecord(join(home, CLAUDE_API_PROVIDER_SETTINGS_FILE)),
      routing
    ) &&
    holdsClaudeRouting(await readJsonRecord(join(home, 'settings.json')), routing)
  )
}
