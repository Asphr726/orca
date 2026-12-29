import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apiProviderHomeMatches, assertApiProviderAccountReady } from './api-provider-account-check'
import {
  addApiProviderAccount,
  apiProviderAccountResult,
  removeApiProviderKeyOf,
  testApiProviderAccount,
  updateApiProviderAccount,
  type ApiProviderAccountHost,
  type SavedApiProviderAccount
} from './api-provider-account-operations'
import {
  apiProviderHomeRevision,
  isApiProviderRevisionOutdated
} from '#shared/agent-accounts/api-provider-home'
import { installApiProviderKeyStore } from './api-provider-key-store'
import { writeClaudeApiProviderHome } from './claude-api-provider-home'
import { writeCodexApiProviderHome } from './codex-api-provider-home'

const FIRST = { name: 'Relay', baseUrl: 'https://relay.example/v1', model: 'm-1', apiKey: 'fake-1' }

let root: string
let saved: Map<string, SavedApiProviderAccount>
let keys: Map<string, string>
let failCommit: boolean
let restoreStore: () => void

function hostFor(agent: 'claude' | 'codex'): ApiProviderAccountHost {
  const homeOf = (id: string): string => join(root, id)
  return {
    agent,
    find: (id) => saved.get(id),
    prepareHome: async (id) => {
      mkdirSync(homeOf(id), { recursive: true })
      return homeOf(id)
    },
    removeHome: async (id) => rmSync(homeOf(id), { recursive: true, force: true }),
    writeHome: agent === 'claude' ? writeClaudeApiProviderHome : writeCodexApiProviderHome,
    commit: (account) => {
      if (failCommit) {
        throw new Error('disk full')
      }
      saved.set(account.id, account)
    }
  }
}

async function addFirst(host: ApiProviderAccountHost): Promise<SavedApiProviderAccount> {
  await addApiProviderAccount(host, FIRST)
  const [account] = saved.values()
  if (!account) {
    throw new Error('The account was not saved.')
  }
  return account
}

const homeText = (id: string): string =>
  readdirSync(join(root, id), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(root, id, entry.name), 'utf8'))
    .join('\n')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-api-accounts-'))
  saved = new Map()
  keys = new Map()
  failCommit = false
  restoreStore = installApiProviderKeyStore({
    supported: () => true,
    write: async (id, key) => void keys.set(id, key),
    read: async (id) => keys.get(id) ?? null,
    has: async (id) => keys.has(id),
    remove: async (id) => void keys.delete(id)
  })
})
afterEach(() => {
  restoreStore()
  rmSync(root, { recursive: true, force: true })
})

describe.each(['claude', 'codex'] as const)('a %s API provider account', (agent) => {
  it('keeps its key in the key store only', async () => {
    const account = await addFirst(hostFor(agent))
    expect([...keys.values()]).toEqual(['fake-1'])
    expect(JSON.stringify(account)).not.toContain('fake-1')
    expect(homeText(account.id)).toContain('relay.example')
    expect(homeText(account.id)).not.toContain('fake-1')
  })

  it('leaves nothing behind when it cannot be saved', async () => {
    failCommit = true
    await expect(addApiProviderAccount(hostFor(agent), FIRST)).rejects.toThrow('disk full')
    expect(keys.size).toBe(0)
    expect(readdirSync(root)).toEqual([])
  })

  it('still runs as before when an edit cannot be saved', async () => {
    const host = hostFor(agent)
    const account = await addFirst(host)
    const [keyAccount] = keys.keys()
    failCommit = true
    await expect(
      updateApiProviderAccount(host, {
        accountId: account.id,
        name: 'Other',
        baseUrl: 'https://other.example',
        model: 'm-2',
        apiKey: 'fake-2'
      })
    ).rejects.toThrow('disk full')
    expect([...keys]).toEqual([[keyAccount, 'fake-1']])
    await assertApiProviderAccountReady(agent, join(root, account.id), account, {})
  })

  it('needs the key again for another origin, and a new key item for any new address', async () => {
    const host = hostFor(agent)
    const account = await addFirst(host)
    const [oldItem] = keys.keys()
    const edit = { accountId: account.id, name: 'Relay', model: 'm-1' }
    await expect(
      updateApiProviderAccount(host, { ...edit, baseUrl: 'https://relay.example.evil/v1' })
    ).rejects.toMatchObject({ code: 'key-required' })
    await expect(
      updateApiProviderAccount(host, { ...edit, baseUrl: 'https://relay.example:8443/v1' })
    ).rejects.toMatchObject({ code: 'key-required' })
    expect(await apiProviderHomeMatches(agent, join(root, account.id), account, {})).toBe(true)

    // Agents reuse a key they already read while the command that reads it is unchanged.
    await updateApiProviderAccount(host, { ...edit, baseUrl: 'https://relay.example/v2/v1' })
    expect([...keys.values()]).toEqual(['fake-1'])
    expect(keys.has(String(oldItem))).toBe(false)
    expect(homeText(account.id)).not.toContain(oldItem)
  })

  // Without this a crash leaves a saved record whose only key was deleted.
  it('keeps the previous key until the edit is on disk', async () => {
    const host = hostFor(agent)
    const account = await addFirst(host)
    const edit = { ...FIRST, accountId: account.id }
    const failing = { ...host, flush: () => Promise.reject(new Error('disk full')) }
    await updateApiProviderAccount(failing, { ...edit, apiKey: 'fake-2' })
    expect([...keys.values()]).toEqual(['fake-1', 'fake-2'])
  })

  it('says which edits a running agent has not taken', async () => {
    const host = hostFor(agent)
    const account = await addFirst(host)
    const home = join(root, account.id)
    const edit = { ...FIRST, accountId: account.id, apiKey: undefined }
    const launched = String(await apiProviderHomeRevision(home))
    expect(await updateApiProviderAccount(host, { ...edit, name: 'Renamed' })).toBe(false)
    expect(isApiProviderRevisionOutdated(launched)).toBe(false)
    expect(await updateApiProviderAccount(host, { ...edit, apiKey: 'fake-2' })).toBe(true)
    expect(isApiProviderRevisionOutdated(launched)).toBe(true)
    const relaunched = String(await apiProviderHomeRevision(home))
    expect(isApiProviderRevisionOutdated(relaunched)).toBe(false)
    await removeApiProviderKeyOf(saved.get(account.id))
    expect(isApiProviderRevisionOutdated(relaunched)).toBe(true)
  })

  it('refuses to start once its key is gone', async () => {
    const account = await addFirst(hostFor(agent))
    keys.clear()
    await expect(
      assertApiProviderAccountReady(agent, join(root, account.id), account, {})
    ).rejects.toMatchObject({ code: 'account-broken' })
  })
})

// An older Codex lets a project's own config send the key to another address.
it.skipIf(process.platform === 'win32')(
  'refuses a Codex that trusts project providers',
  async () => {
    const path = process.env.PATH
    const codex = join(root, 'codex')
    const install = (version: string): void => {
      writeFileSync(codex, `#!/bin/sh\necho 'codex-cli ${version}'\n`, { mode: 0o755 })
    }
    const account = await addFirst(hostFor('codex'))
    const home = join(root, account.id)
    process.env.PATH = `${root}:/usr/bin:/bin`
    try {
      install('0.128.9')
      await expect(assertApiProviderAccountReady('codex', home, account, {})).rejects.toMatchObject(
        {
          code: 'codex-too-old'
        }
      )
      install('0.129.0')
      await assertApiProviderAccountReady('codex', home, account, {})
      // The configured Command is what runs, not the current Codex on PATH.
      const old = join(root, 'old-codex')
      writeFileSync(old, '#!/bin/sh\n[ "$1" = --wrapped ] && echo \'codex-cli 0.128.9\'\n', {
        mode: 0o755
      })
      await expect(
        assertApiProviderAccountReady('codex', home, account, {
          agentCmdOverrides: { codex: `${old} --wrapped` }
        })
      ).rejects.toMatchObject({ code: 'codex-too-old' })
    } finally {
      process.env.PATH = path
    }
  }
)

describe('testing an API provider account', () => {
  let server: Server
  let origin: string
  let requests: { url: string | undefined; authorization: string | undefined }[]
  let status: number

  beforeEach(async () => {
    requests = []
    status = 200
    server = createServer((request, response) => {
      requests.push({ url: request.url, authorization: request.headers.authorization })
      response.writeHead(status, { location: '/elsewhere', 'content-type': 'application/json' })
      response.end(JSON.stringify({ data: [{ id: 'm-1' }], echo: request.headers.authorization }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    // SAFETY: a TCP server that is listening has an AddressInfo.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- see above
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterEach(() => new Promise((resolve) => server.close(resolve)))

  it('sends a saved key to its saved address only, and follows no redirect', async () => {
    const host = hostFor('codex')
    await addApiProviderAccount(host, { ...FIRST, baseUrl: `${origin}/v1` })
    const [accountId = ''] = saved.keys()

    const ok = await testApiProviderAccount(host, { accountId })
    expect(ok).toEqual({ status: 'ok', checked: 'models' })
    expect(requests).toEqual([{ url: '/v1/models', authorization: 'Bearer fake-1' }])
    expect(JSON.stringify(ok)).not.toContain('fake-1')

    status = 307
    expect(await testApiProviderAccount(host, { accountId })).toEqual({
      status: 'redirected',
      httpStatus: 307
    })
    expect(requests.map(({ url }) => url)).toEqual(['/v1/models', '/v1/models'])

    const elsewhere = await apiProviderAccountResult(() =>
      testApiProviderAccount(host, { accountId, baseUrl: `${origin}/other` })
    )
    expect(elsewhere).toMatchObject({ ok: false, code: 'key-required' })
    expect(requests).toHaveLength(2)
  })
})
