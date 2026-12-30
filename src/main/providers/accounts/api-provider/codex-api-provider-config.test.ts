import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { syncSystemConfigIntoManagedCodexHome } from '../../../codex/configuration/settings/codex-config-mirror'
import {
  codexApiProviderHomeMatches,
  restoreCodexApiProviderConfig,
  writeCodexApiProviderHome
} from './codex-api-provider-home'

const ACCOUNT = {
  id: 'account-1',
  email: 'Relay "one"',
  apiProvider: { baseUrl: 'https://relay.example/v1', model: 'relay-model', keyRevision: 'r1' }
}
const PERSONAL = `model = "personal-model"
review_model = "personal-review"
model_provider = "own"
approval_policy = "on-request"

[model_providers.own]
base_url = "https://own.example"
experimental_bearer_token = "own-token"

[mcp_servers.docs]
command = "docs"
`

let root: string
let home: string
let personal: string
const config = (folder: string): string => readFileSync(join(folder, 'config.toml'), 'utf8')
const sync = (): boolean =>
  syncSystemConfigIntoManagedCodexHome({ runtimeHomePath: home, systemHomePath: personal })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-codex-api-home-'))
  home = join(root, 'account')
  personal = join(root, 'personal')
  mkdirSync(home)
  mkdirSync(personal)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the config of a Codex API provider account', () => {
  it('survives every sync with the personal config, which never receives it', async () => {
    writeFileSync(join(personal, 'config.toml'), PERSONAL)
    await writeCodexApiProviderHome(home, ACCOUNT)
    const damages = [
      // What Codex's own `/model` picker saves in the account's home.
      (text: string) => text.replace('relay-model', 'picked-model').replace('on-request', 'never'),
      (text: string) => text.replace('model_provider = "orca_api"', ''),
      () => null,
      (text: string) => text
    ]
    for (const damage of damages) {
      sync()
      // Every launch does this before it starts Codex.
      await restoreCodexApiProviderConfig(home)
      expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(true)
      // Long temp paths also get Orca's daemon override.
      const { features: _daemon, ...synced } = parse(config(home))
      expect(synced).toEqual({
        model: 'relay-model',
        model_provider: 'orca_api',
        cli_auth_credentials_store: 'file',
        approval_policy: 'on-request',
        mcp_servers: { docs: { command: 'docs' } },
        model_providers: {
          orca_api: {
            name: 'Relay "one"',
            base_url: 'https://relay.example/v1',
            wire_api: 'responses',
            auth: {
              command: '/usr/bin/security',
              args: ['find-generic-password', '-s', 'Orca API Provider', '-a', 'account-1.r1', '-w']
            }
          }
        }
      })
      expect(config(personal)).toBe(PERSONAL)
      const left = damage(config(home))
      if (left === null) {
        rmSync(join(home, 'config.toml'))
      } else {
        writeFileSync(join(home, 'config.toml'), left)
      }
    }
  })

  it('does not seed a missing personal config, even once its marker is gone', async () => {
    await writeCodexApiProviderHome(home, ACCOUNT)
    sync()
    sync()
    expect(existsSync(join(personal, 'config.toml'))).toBe(false)
    expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(true)

    rmSync(join(home, 'orca-api-provider.json'))
    sync()
    expect(existsSync(join(personal, 'config.toml'))).toBe(false)
    expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(false)
  })

  it('is refused when another endpoint, provider or login could answer instead', async () => {
    await writeCodexApiProviderHome(home, ACCOUNT)
    const intact = config(home)
    for (const tampered of [
      intact.replace('https://relay.example', 'https://other.example'),
      intact.replace('"orca_api"', '"openai"'),
      `profile = "other"\n${intact}`,
      intact.replace('account-1.r1', 'account-2.r1')
    ]) {
      expect(tampered).not.toBe(intact)
      writeFileSync(join(home, 'config.toml'), tampered)
      expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(false)
    }
    writeFileSync(join(home, 'config.toml'), intact)
    expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(true)
    writeFileSync(join(home, 'auth.json'), '{}')
    expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(false)
  })

  it('replaces provider settings in any spelling a user may have typed', async () => {
    writeFileSync(
      join(home, 'config.toml'),
      `"model" = "a"
model_providers.orca_api = { base_url = "https://other.example" }
'model_provider' = "b"
notify = ["keep"] # kept
[ "model_providers" . x ]
base_url = "https://x.example"
`
    )
    await writeCodexApiProviderHome(home, ACCOUNT)
    expect(await codexApiProviderHomeMatches(home, ACCOUNT)).toBe(true)
    expect(parse(config(home)).notify).toEqual(['keep'])
  })
})
