import { describe, expect, it } from 'vitest'
import { eraseRpcMethods, type RpcContext } from '../../core'
import { ACCOUNT_METHODS } from './accounts'

const apiProvider = { baseUrl: 'https://a.example', model: 'm', keyRevision: 'r' }
const settings = {
  claudeManagedAccounts: [{ id: 'paid', apiProvider }, { id: 'plan' }],
  codexManagedAccounts: [{ id: 'paid', apiProvider }, { id: 'plan' }]
}

function select(
  name: string,
  accountId: string,
  clientKind: 'mobile' | 'runtime' | undefined,
  allowBilled?: true
) {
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
  const params = { accountId, allowBilled, target: { runtime: 'host' } }
  // eslint-disable-next-line typescript-eslint/consistent-type-assertions -- SAFETY: the three handlers read only these members.
  return method.handler(params, { clientKind, runtime } as unknown as RpcContext)
}

describe('selecting an account that its API provider bills', () => {
  // Security: a phone cannot show that use is billed, and an agent can run the CLI.
  it.each(['accounts.selectClaude', 'accounts.selectCodex', 'accounts.selectCodexForTarget'])(
    '%s refuses it to a paired client, and to the CLI without consent',
    async (name) => {
      for (const clientKind of ['mobile', 'runtime'] as const) {
        for (const consent of [undefined, true] as const) {
          await expect(select(name, 'paid', clientKind, consent)).rejects.toMatchObject({
            data: { apiProviderRefusal: 'paid-account-remote' }
          })
        }
        await expect(select(name, 'plan', clientKind)).resolves.toEqual({ selected: 'plan' })
      }
      await expect(select(name, 'paid', undefined)).rejects.toThrow('--allow-billed')
      await expect(select(name, 'plan', undefined)).resolves.toEqual({ selected: 'plan' })
      await expect(select(name, 'paid', undefined, true)).resolves.toEqual({ selected: 'paid' })
    }
  )
})
