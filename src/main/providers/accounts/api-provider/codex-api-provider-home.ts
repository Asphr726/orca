import { access, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import {
  apiProviderHomeOf,
  isApiProviderHome,
  readApiProviderHome,
  type ApiProviderAccountRecord,
  type ApiProviderHome
} from '#shared/agent-accounts/api-provider-home'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import {
  createAgentConfig,
  writeAgentConfigIfUnchanged
} from '../../../mcp-servers/agent-configs/agent-config-file-write'
import { writeApiProviderHome } from './api-provider-home-marker'
import {
  applyCodexApiProviderConfig,
  codexConfigHoldsApiProvider
} from './codex-api-provider-config'

const CONFIG_WRITE_ATTEMPTS = 5

async function readConfig(home: string): Promise<string | null> {
  try {
    return await readFile(join(home, 'config.toml'), 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  }
}

/** Compares before replacing: a running Codex and Orca's sync workers save this file too. */
async function applyConfig(home: string, account: ApiProviderHome): Promise<void> {
  const path = join(home, 'config.toml')
  for (let attempt = 0; attempt < CONFIG_WRITE_ATTEMPTS; attempt++) {
    const current = await readConfig(home)
    const next = applyCodexApiProviderConfig(current ?? '', account)
    if (next === current) {
      return
    }
    if (current === null) {
      if (await createAgentConfig(path, next)) {
        return
      }
    } else if (await writeAgentConfigIfUnchanged(path, next, current)) {
      // It would keep an address and key name the account no longer has.
      await rm(`${path}.bak`, { force: true })
      return
    }
  }
  throw new ApiProviderAccountError('save-failed')
}

export async function writeCodexApiProviderHome(
  home: string,
  account: ApiProviderAccountRecord
): Promise<void> {
  await applyConfig(home, await writeApiProviderHome('codex', home, account))
}

/**
 * For a launch from a home that is known only by its path; throws when the home is broken.
 * Codex's own `/model` saves its pick in the config, which must not make the account unusable.
 */
export async function restoreCodexApiProviderConfig(home: string): Promise<void> {
  const account = (await isApiProviderHome(home)) ? await readApiProviderHome(home) : null
  if (account) {
    await applyConfig(home, account)
  }
}

/** What no launch restores by itself, unlike the config file. */
export async function codexApiProviderHomeIntact(
  home: string,
  account: ApiProviderAccountRecord
): Promise<boolean> {
  return (
    isDeepStrictEqual(await readApiProviderHome(home), apiProviderHomeOf('codex', account)) &&
    // Codex would prefer a stored login for its own services.
    !(await access(join(home, 'auth.json')).then(
      () => true,
      () => false
    ))
  )
}

export async function codexApiProviderHomeMatches(
  home: string,
  account: ApiProviderAccountRecord
): Promise<boolean> {
  return (
    (await codexApiProviderHomeIntact(home, account)) &&
    codexConfigHoldsApiProvider((await readConfig(home)) ?? '', apiProviderHomeOf('codex', account))
  )
}
