import { join } from 'node:path'
import {
  apiProviderHomeOf,
  noteApiProviderAccountEdit,
  type ApiProviderAccountRecord,
  type ApiProviderHome
} from '#shared/agent-accounts/api-provider-home'
import type { ApiProviderAgent } from '#shared/agent-accounts/api-provider-account'
import { API_PROVIDER_ACCOUNT_FILE } from '#shared/agent-accounts/claude/claude-api-provider-files'
import { writeSecretFileAtomically } from '../../../claude-accounts/sign-in/claude-reauth-credentials'

export const writeApiProviderFile = (path: string, value: unknown): Promise<void> =>
  writeSecretFileAtomically(path, Buffer.from(`${JSON.stringify(value, null, 2)}\n`))

export async function writeApiProviderHome(
  agent: ApiProviderAgent,
  home: string,
  account: ApiProviderAccountRecord
): Promise<ApiProviderHome> {
  const marker = apiProviderHomeOf(agent, account)
  noteApiProviderAccountEdit(account.id, marker)
  await writeApiProviderFile(join(home, API_PROVIDER_ACCOUNT_FILE), marker)
  return marker
}
