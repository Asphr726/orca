import {
  getManagedAccountInlineLabel,
  getManagedAccountPrimaryLabel
} from '#shared/agent-accounts/managed-account-display-names'

/** An API account's `email` is only its name, so a rename replaces it instead of joining it. */
export function getProviderAccountInlineLabel(account: {
  email: string
  displayName?: string
  apiProvider?: unknown
}): string {
  return account.apiProvider
    ? getManagedAccountPrimaryLabel(account)
    : getManagedAccountInlineLabel(account)
}
