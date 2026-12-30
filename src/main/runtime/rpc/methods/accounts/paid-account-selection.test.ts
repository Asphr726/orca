import { describe, expect, it } from 'vitest'
import { RuntimeAccountController } from '../../../agent-session/environment/runtime-account-controller'
import type { RuntimeAccountServices } from '../../../agent-session/environment/runtime-account-services'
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
  options: { allowBilled?: true; movesRunningSessions?: true; answersAsk?: true } = {}
) {
  const method = eraseRpcMethods(ACCOUNT_METHODS).find((entry) => entry.name === name)
  if (!method || 'stream' in method) {
    throw new Error(`Expected unary RPC method ${name}`)
  }
  const selected = async (id: string) => ({ selected: id })
  const accounts = new RuntimeAccountController()
  const state = { accounts: [], activeAccountId: null }
  const claudeAccounts = {
    listAccounts: () => state,
    withSystemDefaultSignInStatus: async () => state,
    selectAccount: selected
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: selecting a Claude account reads only these members.
  accounts.setServices({ claudeAccounts } as unknown as RuntimeAccountServices)
  const runtime = {
    parts: {
      host: {
        requireStore: () => ({ getSettings: () => settings }),
        accounts: {
          selectClaude: accounts.selectClaude.bind(accounts),
          selectCodex: selected,
          selectCodexForTarget: selected
        }
      }
    }
  }
  const params = { accountId, ...options, target: { runtime: 'host' } }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the three handlers read only these members.
  return method.handler(params, { clientKind, runtime } as unknown as RpcContext)
}

describe('selecting an account that its API provider bills', () => {
  // Security: a phone cannot show that use is billed, and an agent can run the CLI.
  it.each(['accounts.selectClaude', 'accounts.selectCodex', 'accounts.selectCodexForTarget'])(
    '%s refuses it to a paired client, and to the CLI without consent',
    async (name) => {
      for (const clientKind of ['mobile', 'runtime'] as const) {
        for (const consent of [undefined, true] as const) {
          await expect(
            select(name, 'paid', clientKind, { allowBilled: consent })
          ).rejects.toMatchObject({
            data: { apiProviderRefusal: 'paid-account-remote' }
          })
        }
        await expect(select(name, 'plan', clientKind)).resolves.toMatchObject({ selected: 'plan' })
      }
      await expect(select(name, 'paid', undefined)).rejects.toThrow('--allow-billed')
      await expect(select(name, 'plan', undefined)).resolves.toMatchObject({ selected: 'plan' })
      await expect(select(name, 'paid', undefined, { allowBilled: true })).resolves.toMatchObject({
        selected: 'paid'
      })
    }
  )

  // Security: an answer to Ask skips the refusal, so no other flag may turn it into a selection.
  it('never selects while answering Ask', async () => {
    for (const clientKind of ['mobile', undefined] as const) {
      const answer = select('accounts.selectClaude', 'paid', clientKind, {
        answersAsk: true,
        movesRunningSessions: true
      })
      await expect(answer).resolves.not.toHaveProperty('selected')
    }
  })
})
