import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { writeFileAtomicallyIfUnchanged } from '../../../filesystem/atomic-file-publication'
import {
  applyCodexApiProviderConfig,
  codexConfigHoldsApiProvider
} from './codex-api-provider-config'
import {
  apiProviderHomeOf,
  readApiProviderHome,
  writeApiProviderHome,
  type ApiProviderAccountRecord
} from './api-provider-home-marker'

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
export function writeCodexApiProviderHome(home: string, account: ApiProviderAccountRecord): void {
  writeApiProviderHome(home, apiProviderHomeOf('codex', account))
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

export function codexApiProviderHomeMatches(
  home: string,
  account: ApiProviderAccountRecord
): boolean {
  const expected = apiProviderHomeOf('codex', account)
  return (
    isDeepStrictEqual(readApiProviderHome(home), expected) &&
    codexConfigHoldsApiProvider(readConfig(home) ?? '', expected) &&
    // Codex would prefer a stored login for its own services.
    !existsSync(join(home, 'auth.json'))
  )
}
