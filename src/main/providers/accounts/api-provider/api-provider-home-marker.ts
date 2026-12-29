import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as z from 'zod'
import {
  ApiProviderAccountError,
  type ApiProviderAgent,
  type ManagedAccountApiProvider
} from '#shared/agent-accounts/api-provider-account'
import { API_PROVIDER_ACCOUNT_FILE } from '#shared/agent-accounts/claude/claude-api-provider-files'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { lazyZodSchema } from '#shared/schema/lazy-zod-schema'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'
import { apiProviderKeyAccount } from './api-provider-key-store'

/** In the home for config-sync workers, which know only home paths. The account record outranks it. */
const ApiProviderHomeMarker = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    agent: z.enum(['claude', 'codex']),
    name: z.string().min(1),
    baseUrl: z.string().min(1),
    model: z.string().min(1),
    keyAccount: z.string().min(1)
  })
)

export type ApiProviderHome = {
  version: 1
  agent: ApiProviderAgent
  name: string
  baseUrl: string
  model: string
  keyAccount: string
}

export type ApiProviderAccountRecord = {
  id: string
  email: string
  apiProvider?: ManagedAccountApiProvider
}

export function apiProviderHomeOf(
  agent: ApiProviderAgent,
  account: ApiProviderAccountRecord
): ApiProviderHome {
  if (!account.apiProvider) {
    throw new ApiProviderAccountError('not-api-account')
  }
  const { baseUrl, model, keyRevision } = account.apiProvider
  return {
    version: 1,
    agent,
    name: account.email,
    baseUrl,
    model,
    keyAccount: apiProviderKeyAccount(account.id, keyRevision)
  }
}

/** Null only when the home is proven not to be an API provider account's. */
export function readApiProviderHome(home: string): ApiProviderHome | null {
  let text: string
  try {
    text = readFileSync(join(home, API_PROVIDER_ACCOUNT_FILE), 'utf8')
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw new ApiProviderAccountError('account-broken')
  }
  try {
    return ApiProviderHomeMarker.parse(JSON.parse(text))
  } catch {
    throw new ApiProviderAccountError('account-broken')
  }
}

export function writeApiProviderHome(home: string, marker: ApiProviderHome): void {
  writeFileAtomically(
    join(home, API_PROVIDER_ACCOUNT_FILE),
    `${JSON.stringify(marker, null, 2)}\n`,
    { mode: 0o600 }
  )
}
