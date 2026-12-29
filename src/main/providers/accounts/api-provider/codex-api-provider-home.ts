import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { writeApiProviderHome } from './api-provider-home-marker'
import { writeFileAtomicallyIfUnchanged } from '../../../filesystem/atomic-file-publication'
import {
  applyCodexApiProviderConfig,
  codexConfigHoldsApiProvider
} from './codex-api-provider-config'
import {
  apiProviderHomeOf,
  readApiProviderHome,
  type ApiProviderAccountRecord
} from '#shared/agent-accounts/api-provider-home'

const CONFIG_WRITE_ATTEMPTS = 5

function readConfig(home: string): string | null {
  try {
    return readFileSync(join(home, 'config.toml'), 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** Compares before replacing: a running Codex and Orca's sync workers save this file too. */
function applyConfig(home: string): void {
  for (let attempt = 0; attempt < CONFIG_WRITE_ATTEMPTS; attempt++) {
    const current = readConfig(home)
    const next = applyCodexApiProviderConfig(current ?? '', home)
    if (
      next === current ||
      writeFileAtomicallyIfUnchanged(join(home, 'config.toml'), current, next, { mode: 0o600 })
    ) {
      return
    }
  }
  throw new ApiProviderAccountError('save-failed')
}

export function writeCodexApiProviderHome(home: string, account: ApiProviderAccountRecord): void {
  writeApiProviderHome(home, apiProviderHomeOf('codex', account))
  applyConfig(home)
}

/** Codex's own `/model` saves its pick in this file, which must not make the account unusable. */
export function restoreCodexApiProviderConfig(
  home: string,
  account: ApiProviderAccountRecord
): void {
  try {
    if (isDeepStrictEqual(readApiProviderHome(home), apiProviderHomeOf('codex', account))) {
      applyConfig(home)
    }
  } catch {
    // The check that follows refuses whatever could not be restored.
  }
}

/** What no launch restores by itself, unlike the config file. */
export function codexApiProviderHomeIntact(
  home: string,
  account: ApiProviderAccountRecord
): boolean {
  return (
    isDeepStrictEqual(readApiProviderHome(home), apiProviderHomeOf('codex', account)) &&
    // Codex would prefer a stored login for its own services.
    !existsSync(join(home, 'auth.json'))
  )
}

export function codexApiProviderHomeMatches(
  home: string,
  account: ApiProviderAccountRecord
): boolean {
  return (
    codexApiProviderHomeIntact(home, account) &&
    codexConfigHoldsApiProvider(readConfig(home) ?? '', apiProviderHomeOf('codex', account))
  )
}
