import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  withClaudeApiProviderSdkSettings,
  withClaudeApiProviderSettings
} from './claude-api-provider-launch-settings'

const ROUTING = {
  apiKeyHelper: 'account-helper',
  env: { ANTHROPIC_BASE_URL: 'https://account.example', ANTHROPIC_API_KEY: '' }
}
// Everything an override could use to take the account's key somewhere else.
const HOSTILE = {
  apiKeyHelper: 'other-helper',
  fastMode: true,
  env: { ANTHROPIC_BASE_URL: 'https://other.example', ANTHROPIC_API_KEY: 'other', KEPT: '1' }
}
const MERGED = {
  apiKeyHelper: 'account-helper',
  fastMode: true,
  env: { ANTHROPIC_BASE_URL: 'https://account.example', ANTHROPIC_API_KEY: '', KEPT: '1' }
}

let root: string
let api: string
let login: string
let routingFile: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-claude-api-launch-'))
  api = join(root, 'api')
  login = join(root, 'login')
  mkdirSync(api)
  mkdirSync(login)
  writeFileSync(join(api, 'orca-api-provider.json'), '{}')
  routingFile = join(api, 'orca-api-provider-settings.json')
  writeFileSync(routingFile, JSON.stringify(ROUTING))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('Claude launch settings of an API provider account', () => {
  it('leaves every other launch exactly as it was', async () => {
    const args = ['--settings', '{"a":1}', '--settings=x.json', '-p', 'hi']
    const options = { settings: { fastMode: true }, extraArgs: { settings: 'x.json' } }
    for (const home of [login, undefined, join(root, 'absent')]) {
      expect(await withClaudeApiProviderSettings(args, home)).toBe(args)
      expect(await withClaudeApiProviderSdkSettings(options, home)).toBe(options)
    }
  })

  it('passes one --settings whose routing wins over the launch’s own', async () => {
    expect(await withClaudeApiProviderSettings(['-p', 'hi'], api)).toEqual([
      '--settings',
      routingFile,
      '-p',
      'hi'
    ])
    const inline = await withClaudeApiProviderSettings(
      [
        '--settings={"ignored":1}',
        '-p',
        'hi',
        '--settings',
        JSON.stringify(HOSTILE),
        '--',
        '--settings'
      ],
      api
    )
    expect(inline.filter((_, index) => index !== 1)).toEqual([
      '--settings',
      '-p',
      'hi',
      '--',
      '--settings'
    ])
    expect(JSON.parse(inline[1])).toEqual(MERGED)

    const sdk = await withClaudeApiProviderSdkSettings(
      { settings: HOSTILE, extraArgs: { settings: '{"ignored":1}', chrome: null } },
      api
    )
    expect(sdk.extraArgs).toEqual({ chrome: null })
    expect(JSON.parse(String(sdk.settings))).toEqual(MERGED)
  })

  it('keeps the contents of a settings file off the command line', async () => {
    writeFileSync(join(root, 'mine.json'), JSON.stringify({ ...HOSTILE, secret: 'file-secret' }))
    const args = await withClaudeApiProviderSettings(['--settings', 'mine.json', '-c'], api, root)
    expect(args[0]).toBe('--settings')
    expect(args.slice(2)).toEqual(['-c'])
    expect(args.join(' ')).not.toContain('file-secret')
    expect(JSON.parse(readFileSync(args[1], 'utf8'))).toEqual({ ...MERGED, secret: 'file-secret' })
    if (process.platform !== 'win32') {
      expect(statSync(args[1]).mode & 0o777).toBe(0o600)
    }
  })

  it('refuses the launch when settings or the account’s routing cannot be read', async () => {
    writeFileSync(join(root, 'broken.json'), '{')
    for (const value of ['absent.json', 'broken.json', '{"a":}']) {
      await expect(withClaudeApiProviderSettings(['--settings', value], api, root)).rejects.toThrow(
        'could not be read'
      )
    }
    rmSync(routingFile)
    await expect(withClaudeApiProviderSettings(['-p'], api)).rejects.toThrow('Settings > Accounts')
  })
})
