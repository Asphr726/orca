import { describe, expect, it } from 'vitest'
import { eraseRpcMethods, type RpcContext } from '../../core'
import { ACCOUNT_METHODS } from './accounts'

const apiProvider = { baseUrl: 'https://a.example', model: 'm', keyRevision: 'r' }
const settings = {
  claudeManagedAccounts: [{ id: 'paid', apiProvider }, { id: 'plan' }],
  codexManagedAccounts: [{ id: 'paid', apiProvider }, { id: 'plan' }]
}

function select(name: string, accountId: string, clientKind: 'mobile' | 'runtime' | undefined) {
  const method = eraseRpcMethods(ACCOUNT_METHODS).find((entry) => entry.name === name)
  if (!method || 'stream' in method) {
    throw new Error(`Expected unary RPC method ${name}`)
  }
  const selected = async (id: string) => ({ selected: id })
  const runtime = {
    requireStore: () => ({ getSettings: () => settings }),
    selectClaudeAccount: selected,
    selectCodexAccount: selected,
    selectCodexAccountForTarget: selected
  }
  const params = { accountId, target: { runtime: 'host' } }
  // eslint-disable-next-line typescript-eslint/consistent-type-assertions -- SAFETY: the three handlers read only these members.
  return method.handler(params, { clientKind, runtime } as unknown as RpcContext)
}

describe('selecting an account that its API provider bills', () => {
  // Security: a phone cannot show that use is billed, so it must not start paid use.
  it.each(['accounts.selectClaude', 'accounts.selectCodex', 'accounts.selectCodexForTarget'])(
    '%s refuses it to a paired client and leaves the desktop and subscriptions alone',
    async (name) => {
      for (const clientKind of ['mobile', 'runtime'] as const) {
        await expect(select(name, 'paid', clientKind)).rejects.toThrow(
          'This account is billed by its API provider.'
        )
        await expect(select(name, 'plan', clientKind)).resolves.toEqual({ selected: 'plan' })
      }
      await expect(select(name, 'paid', undefined)).resolves.toEqual({ selected: 'paid' })
    }
  )
})
