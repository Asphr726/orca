import { join } from 'node:path'
import type { ApiProviderHome } from '#shared/agent-accounts/api-provider-home'
import { API_PROVIDER_ACCOUNT_FILE } from '#shared/agent-accounts/claude/claude-api-provider-files'
import { writeFileAtomically } from '../../../filesystem/atomic-file-publication'

export function writeApiProviderHome(home: string, marker: ApiProviderHome): void {
  writeFileAtomically(
    join(home, API_PROVIDER_ACCOUNT_FILE),
    `${JSON.stringify(marker, null, 2)}\n`,
    { mode: 0o600 }
  )
}
