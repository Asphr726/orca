import { accountDistroKey } from './agent-accounts/runtime-selection'

export type ClaudeAccountIdentity = {
  email?: string | null
  organizationUuid?: string | null
  managedAuthRuntime?: 'host' | 'wsl'
  wslDistro?: string | null
  apiProvider?: unknown
}

export function claudeAccountIdentityKey(account: ClaudeAccountIdentity): string | null {
  // An API provider account's email is only its name.
  const email = account.apiProvider ? undefined : account.email?.trim().toLowerCase()
  if (!email) {
    return null
  }
  return JSON.stringify([
    email,
    account.organizationUuid?.trim() || null,
    account.managedAuthRuntime ?? 'host',
    account.managedAuthRuntime === 'wsl' ? accountDistroKey(account.wslDistro) : null
  ])
}
