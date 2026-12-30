import { EventEmitter } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { app, dialog, powerMonitor } from 'electron'
import type { TeamUpdatePolicy } from '../releases/updater-release-policy'
import { readIsSelfBuiltApp } from './self-built-app'
import { UpdaterSetup } from './updater-setup'

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.0.0' }),
    autoUpdater: new EventEmitter(),
    dialog: { showMessageBox: vi.fn(async () => ({ response: 0 })) },
    powerMonitor: new EventEmitter()
  }
})
vi.mock('../mac-install/macos-shipit-scheduling', () => ({
  configureMacShipItScheduling: () => {}
}))
vi.mock('./electron-updater-proxy-session')
vi.mock('../electron-updater-loader', () => ({ loadElectronAutoUpdater: () => jsUpdater }))
vi.mock('../nudges/nudge-campaign', () => ({
  fetchNudge: async () => ({ id: 'campaign' }),
  shouldApplyNudge: () => true
}))
const fetchReleases = vi.hoisted(() => vi.fn(async () => ({ state: 'ready', tags: ['v1.1.0'] })))
vi.mock('../releases/updater-prerelease-feed', () => ({
  fetchNewerReleaseTagsWithReadiness: fetchReleases
}))
vi.mock('../releases/updater-changelog', () => ({ fetchChangelog: async () => null }))

const jsUpdater = Object.assign(new EventEmitter(), {
  setFeedURL: () => {},
  checkForUpdates: vi.fn(async () => {}),
  downloadUpdate: vi.fn(async () => [])
})
const FORCED: TeamUpdatePolicy = { orgIds: ['org'], forceUpdates: true, minimumVersion: '1.1.0' }

async function runUpdater(isSelfBuilt: boolean): Promise<UpdaterSetup> {
  const updater = new UpdaterSetup()
  let policyChanged = (): void => {}
  let policy: TeamUpdatePolicy | undefined
  updater.setupAutoUpdater(null, {
    isSelfBuilt,
    getLastUpdateCheckAt: () => null,
    getAutomaticUpdateMode: () => 'auto',
    getTeamUpdatePolicy: () => policy,
    onTeamUpdatePolicyChanged: (listener) => (policyChanged = listener)
  })
  await vi.advanceTimersByTimeAsync(0)
  policy = FORCED
  policyChanged()
  app.emit('browser-window-focus')
  updater.checkForUpdates()
  await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000)
  updater.checkForUpdatesFromMenu()
  updater.checkForUpdatesFromMenu({ channel: 'stable', targetTag: 'v1.1.0' })
  updater.downloadUpdate()
  await vi.advanceTimersByTimeAsync(0)
  return updater
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  for (const emitter of [app, powerMonitor, jsUpdater]) {
    emitter.removeAllListeners()
  }
  vi.clearAllMocks()
})

it('never looks for the official release that would replace a self-built app', async () => {
  const updater = await runUpdater(true)
  expect(fetchReleases).not.toHaveBeenCalled()
  expect(jsUpdater.checkForUpdates).not.toHaveBeenCalled()
  expect(jsUpdater.downloadUpdate).not.toHaveBeenCalled()
  expect(updater.getUpdateStatus()).toEqual({ state: 'idle' })
  expect(dialog.showMessageBox).toHaveBeenCalledTimes(2)
  expect(updater.getRemoteServerUpdateSupport().automatic).toBe(false)
  expect(await updater.listAvailableReleaseBuilds('stable')).toEqual([])
})

it('keeps updates on in every other build', async () => {
  await runUpdater(false)
  expect(fetchReleases).toHaveBeenCalled()
  expect(jsUpdater.checkForUpdates).toHaveBeenCalled()
  expect(dialog.showMessageBox).not.toHaveBeenCalled()
})

it('trusts only the marker that build-mac-local.mjs packs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'self-built-'))
  try {
    expect(await readIsSelfBuiltApp(dir)).toBe(false)
    await writeFile(join(dir, 'package.json'), '{"version":"1.4.326+local.1.abc"}')
    expect(await readIsSelfBuiltApp(dir)).toBe(false)
    await writeFile(join(dir, 'package.json'), '{"orcaSelfBuilt":true}')
    expect(await readIsSelfBuiltApp(dir)).toBe(true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
