import { ApiProviderAccountError } from '#shared/agent-accounts/api-provider-account'
import {
  execSecurityCommand,
  isKeychainNotFoundError,
  readKeychainPassword
} from '../../../macos-keychain/generic-password'
import { API_PROVIDER_KEYCHAIN_SERVICE } from '#shared/agent-accounts/api-provider-home'

const KEY_WRITE_TIMEOUT_MS = 15_000
// `security -i` cuts a longer line in two; the longest accepted key stays well below.
const INTERACTIVE_COMMAND_MAX_BYTES = 4_000

/** Keys live outside every file Orca writes; `keyAccount` is `<accountId>.<keyRevision>`. */
export type ApiProviderKeyStore = {
  supported: () => boolean
  write: (keyAccount: string, key: string) => Promise<void>
  read: (keyAccount: string) => Promise<string | null>
  has: (keyAccount: string) => Promise<boolean>
  remove: (keyAccount: string) => Promise<void>
}

const macosKeychainStore: ApiProviderKeyStore = {
  supported: () => process.platform === 'darwin',
  // On stdin, never in arguments. Only an item `security` itself made is read later without asking.
  write: async (keyAccount, key) => {
    const hex = Buffer.from(key, 'utf8').toString('hex')
    const command = `add-generic-password -s "${API_PROVIDER_KEYCHAIN_SERVICE}" -a "${keyAccount}" -X ${hex}\n`
    if (Buffer.byteLength(command) > INTERACTIVE_COMMAND_MAX_BYTES) {
      throw new ApiProviderAccountError('invalid-key')
    }
    await execSecurityCommand(
      ['-i'],
      ({ stdin }) => {
        stdin?.on('error', () => {})
        stdin?.end(command)
      },
      KEY_WRITE_TIMEOUT_MS
    )
  },
  read: (keyAccount) => readKeychainPassword(API_PROVIDER_KEYCHAIN_SERVICE, keyAccount),
  has: async (keyAccount) => {
    try {
      await execSecurityCommand([
        'find-generic-password',
        '-s',
        API_PROVIDER_KEYCHAIN_SERVICE,
        '-a',
        keyAccount
      ])
      return true
    } catch (error) {
      if (isKeychainNotFoundError(error)) {
        return false
      }
      throw error
    }
  },
  remove: async (keyAccount) => {
    try {
      await execSecurityCommand([
        'delete-generic-password',
        '-s',
        API_PROVIDER_KEYCHAIN_SERVICE,
        '-a',
        keyAccount
      ])
    } catch (error) {
      if (!isKeychainNotFoundError(error)) {
        throw error
      }
    }
  }
}

let installedStore = macosKeychainStore

export const apiProviderKeyStore = (): ApiProviderKeyStore => installedStore

/** Returns a restore function; tests must never reach the login keychain. */
export function installApiProviderKeyStore(store: ApiProviderKeyStore): () => void {
  const previous = installedStore
  installedStore = store
  return () => {
    installedStore = previous
  }
}

/** Never plaintext: a host without a Keychain refuses the account. */
export function requireApiProviderKeyStore(): ApiProviderKeyStore {
  if (!installedStore.supported()) {
    throw new ApiProviderAccountError('host-unsupported')
  }
  return installedStore
}

/** Reads the item back, so an account is never saved over a key that did not arrive whole. */
export async function saveApiProviderKey(keyAccount: string, key: string): Promise<void> {
  const store = requireApiProviderKeyStore()
  try {
    await store.write(keyAccount, key)
    if ((await store.read(keyAccount)) === key) {
      return
    }
  } catch {}
  await forgetApiProviderKey(keyAccount)
  throw new ApiProviderAccountError('key-store-failed')
}

/** The account's work is already saved or undone, so a leftover item is only logged. */
export async function forgetApiProviderKey(keyAccount: string): Promise<void> {
  try {
    await installedStore.remove(keyAccount)
  } catch {
    console.warn('[api-provider] A replaced API key could not be removed from the Keychain.')
  }
}
