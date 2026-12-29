import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { CLAUDE_API_PROVIDER_SETTINGS_FILE } from '#shared/agent-accounts/claude/claude-api-provider-files'
import { mergeClaudeApiProviderSettings } from '#shared/agent-accounts/claude/claude-api-provider-launch-settings'
import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import { isPlainRecord } from '#shared/validation/plain-record'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'
import { API_PROVIDER_KEYCHAIN_SERVICE, apiProviderKeyStore } from './api-provider-key-store'
import {
  apiProviderHomeOf,
  readApiProviderHome,
  writeApiProviderHome,
  type ApiProviderAccountRecord,
  type ApiProviderHome
} from './api-provider-home-marker'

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

/** `settings` for this home's settings.json; the same object when the home is no API account's. */
export function withClaudeApiProviderHomeSettings(
  home: string,
  settings: Record<string, unknown>
): Record<string, unknown> {
  const account = readApiProviderHome(home)
  return account
    ? {
        ...mergeClaudeApiProviderSettings(settings, claudeApiProviderRouting(account)),
        model: account.model
      }
    : settings
}

function readJsonRecord(path: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return isPlainRecord(value) ? value : null
  } catch {
    return null
  }
}

/** Each file is replaced whole, so no reader sees the new address with the old key's name. */
export function writeClaudeApiProviderHome(home: string, account: ApiProviderAccountRecord): void {
  const marker = apiProviderHomeOf('claude', account)
  const settingsPath = join(home, 'settings.json')
  const routing = claudeApiProviderRouting(marker)
  writeApiProviderHome(home, marker)
  writeFileAtomically(
    join(home, CLAUDE_API_PROVIDER_SETTINGS_FILE),
    `${JSON.stringify(routing, null, 2)}\n`,
    { mode: 0o600 }
  )
  writeFileAtomically(
    settingsPath,
    `${JSON.stringify(
      withClaudeApiProviderHomeSettings(home, readJsonRecord(settingsPath) ?? {}),
      null,
      2
    )}\n`,
    { mode: 0o600 }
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

/** Throws `account-broken` rather than letting a launch fall back to another credential. */
export async function assertClaudeApiProviderHome(
  home: string,
  account: ApiProviderAccountRecord
): Promise<void> {
  const expected = apiProviderHomeOf('claude', account)
  const routing = claudeApiProviderRouting(expected)
  const intact =
    isDeepStrictEqual(readApiProviderHome(home), expected) &&
    isDeepStrictEqual(readJsonRecord(join(home, CLAUDE_API_PROVIDER_SETTINGS_FILE)), routing) &&
    holdsClaudeRouting(readJsonRecord(join(home, 'settings.json')), routing) &&
    (await apiProviderKeyStore().has(expected.keyAccount))
  if (!intact) {
    throw new ApiProviderAccountError('account-broken')
  }
}
