import { parse as parseToml } from 'smol-toml'
import { readCodexTopLevelModelProvider } from '../../../codex/structured/launch/codex-model-provider-config'
import { parseTomlTableHeaderPath } from '../../../codex/configuration/toml/config-toml-key-path'
import {
  createTomlLineScanState,
  getTomlTableHeader,
  isTomlStructuralLine,
  updateTomlLineScanState
} from '../../../codex/configuration/toml/config-toml-line-scan'
import { isDeepStrictEqual } from 'node:util'
import { isPlainRecord } from '#shared/validation/plain-record'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import {
  API_PROVIDER_KEYCHAIN_SERVICE,
  type ApiProviderHome
} from '#shared/agent-accounts/api-provider-home'

/** One id for every API account: Codex pins each thread to the provider id it started with. */
export const CODEX_API_PROVIDER_ID = 'orca_api'

// Root keys that name a model, tier or endpoint the account's own provider does not have.
const ACCOUNT_ROOT_KEY =
  /^\s*(["']?)(?:model|model_provider|profile|review_model|service_tier|openai_base_url)\1\s*=/
const PROVIDERS_ROOT_KEY = /^\s*(["']?)model_providers\1\s*[.=]/

const OWN_PROVIDER_TABLE = new RegExp(
  `^\\s*\\[\\s*(["']?)model_providers\\1\\s*\\.\\s*(["']?)${CODEX_API_PROVIDER_ID}\\2\\s*[.\\]]`,
  'm'
)

/** Either trace counts, so a half-edited home is never treated as an ordinary one. */
export function holdsCodexApiProvider(config: string | null): boolean {
  return (
    config !== null &&
    (readCodexTopLevelModelProvider(config) === CODEX_API_PROVIDER_ID ||
      OWN_PROVIDER_TABLE.test(config))
  )
}

function codexApiProviderTable(account: ApiProviderHome): Record<string, unknown> {
  return {
    name: account.name,
    base_url: account.baseUrl,
    wire_api: 'responses',
    auth: {
      command: '/usr/bin/security',
      args: [
        'find-generic-password',
        '-s',
        API_PROVIDER_KEYCHAIN_SERVICE,
        '-a',
        account.keyAccount,
        '-w'
      ]
    }
  }
}

function withoutProviderSettings(config: string): string[] {
  const kept: string[] = []
  let scan = createTomlLineScanState()
  let inRoot = true
  let skipping = false
  for (const line of config.split('\n')) {
    if (isTomlStructuralLine(scan)) {
      const header = getTomlTableHeader(line)
      if (header) {
        inRoot = false
        skipping = parseTomlTableHeaderPath(header)?.segments[0] === 'model_providers'
      } else if (inRoot) {
        skipping = ACCOUNT_ROOT_KEY.test(line) || PROVIDERS_ROOT_KEY.test(line)
      }
    }
    scan = updateTomlLineScanState(scan, line)
    if (!skipping) {
      kept.push(line)
    }
  }
  return kept
}

function savedApiProvider(config: string): ApiProviderHome {
  try {
    const { model, model_providers: providers } = parseToml(config)
    const saved = isPlainRecord(providers) ? providers[CODEX_API_PROVIDER_ID] : undefined
    const args = isPlainRecord(saved) && isPlainRecord(saved.auth) ? saved.auth.args : undefined
    const keyAccount: unknown = Array.isArray(args) ? args[4] : undefined
    if (
      isPlainRecord(saved) &&
      typeof saved.name === 'string' &&
      typeof saved.base_url === 'string' &&
      typeof model === 'string' &&
      typeof keyAccount === 'string'
    ) {
      const { name, base_url: baseUrl } = saved
      return { version: 1, agent: 'codex', name, baseUrl, model, keyAccount }
    }
  } catch {}
  throw new ApiProviderAccountError('account-broken')
}

/** A sync only carries the account's provider forward; each launch checks it against the account. */
export function carryCodexApiProviderConfig(config: string, previousConfig: string): string {
  return readCodexTopLevelModelProvider(previousConfig) === CODEX_API_PROVIDER_ID
    ? applyCodexApiProviderConfig(config, savedApiProvider(previousConfig))
    : config
}

export function applyCodexApiProviderConfig(config: string, account: ApiProviderHome): string {
  const newline = config.includes('\r\n') ? '\r\n' : '\n'
  const { auth, ...provider } = codexApiProviderTable(account)
  const table = (values: unknown): string[] =>
    Object.entries(isPlainRecord(values) ? values : {}).map(
      ([key, value]) => `${key} = ${JSON.stringify(value)}`
    )
  const rest = withoutProviderSettings(config).join('\n').trim()
  return [
    `model = ${JSON.stringify(account.model)}`,
    `model_provider = ${JSON.stringify(CODEX_API_PROVIDER_ID)}`,
    ...(rest ? [rest] : []),
    '',
    `[model_providers.${CODEX_API_PROVIDER_ID}]`,
    ...table(provider),
    '',
    `[model_providers.${CODEX_API_PROVIDER_ID}.auth]`,
    ...table(auth),
    ''
  ].join(newline)
}

/** Reads the config as Codex does, so an override in any spelling shows. */
export function codexConfigHoldsApiProvider(config: string, account: ApiProviderHome): boolean {
  try {
    const parsed = parseToml(config)
    return (
      parsed.model === account.model &&
      parsed.model_provider === CODEX_API_PROVIDER_ID &&
      parsed.profile === undefined &&
      isDeepStrictEqual(toPlainJson(parsed.model_providers), {
        [CODEX_API_PROVIDER_ID]: codexApiProviderTable(account)
      })
    )
  } catch {
    return false
  }
}

// smol-toml tables have no prototype, which a strict comparison counts as a difference.
const toPlainJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value ?? null))
