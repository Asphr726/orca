import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import { getDefaultSettings } from '#shared/orca-profiles/constants'
import type { GlobalSettings } from '#shared/settings/global-settings-types'
import { createCodexSessionResumeLaunchPreparation } from './codex-session-resume-launch-preparation'

export const THREAD_ID = '00000000-0000-4000-8000-000000001490'
export const DAY_REL = join('2026', '12', '14', `rollout-2026-12-14T00-00-00-${THREAD_ID}.jsonl`)
export const ROLLOUT_BYTES = `{"type":"session_meta","payload":{"id":"${THREAD_ID}"}}\n`
export const NOW = 1_797_000_000_000

export const dirsToClean: string[] = []

export async function setupSeededHomes(overrides: Partial<GlobalSettings> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'orca-r1490-'))
  dirsToClean.push(root)
  vi.stubEnv('ORCA_USER_DATA_PATH', root)
  // Preparing a home installs its hooks, whose scripts live in ~/.orca.
  vi.stubEnv('HOME', root)
  vi.stubEnv('USERPROFILE', root)
  const systemHome = join(root, '.codex')
  const homeA = join(root, 'codex-accounts', 'acc-a', 'home')
  const homeB = join(root, 'account-b')
  const homeC = join(root, 'account-c')
  vi.stubEnv('CODEX_HOME', systemHome)
  await Promise.all([systemHome, homeA, homeB, homeC].map((h) => mkdir(h, { recursive: true })))
  const rolloutA = join(homeA, 'sessions', DAY_REL)
  await mkdir(join(homeA, 'sessions', '2026', '12', '14'), { recursive: true })
  await writeFile(rolloutA, ROLLOUT_BYTES)
  const accounts = [homeA, homeB, homeC].map((managedHomePath, index) => ({
    id: ['acc-a', 'acc-b', 'acc-c'][index]!,
    email: ['a@example.test', 'b@example.test', 'c@example.test'][index]!,
    managedHomePath,
    createdAt: index + 1,
    updatedAt: index + 1,
    lastAuthenticatedAt: 100
  }))
  let settings: GlobalSettings = {
    ...getDefaultSettings(root),
    automaticAccountSwitching: true,
    codexShareHistoryAcrossAccounts: true,
    activeCodexManagedAccountId: 'acc-b',
    activeCodexManagedAccountIdsByRuntime: { host: 'acc-b', wsl: {} },
    codexManagedAccounts: accounts,
    ...overrides
  }
  const selectedHome = () => {
    const id =
      settings.activeCodexManagedAccountIdsByRuntime?.host ?? settings.activeCodexManagedAccountId
    return id ? (accounts.find((a) => a.id === id)?.managedHomePath ?? null) : null
  }
  const runtimeHome = {
    getHostCodexHomePathsForSessionDiscovery: () => [homeA, homeB, homeC],
    getRetainedHostCodexHookHomePaths: () => [homeA],
    isHostSystemDefaultRealHomeSelected: () => selectedHome() === null,
    prepareAccountHistoryForPinnedHome: async () => {},
    resolveSelectedHostAccountCodexHomePathForResume: selectedHome
  }
  const deps = { getRuntimeHome: () => runtimeHome, getSettings: () => settings, now: () => NOW }
  const { prepareCodexSessionResumeForLaunch: prepare } =
    createCodexSessionResumeLaunchPreparation(deps)
  return {
    prepare,
    deps,
    args: {
      providerSession: { key: 'session_id', id: THREAD_ID, transcriptPath: rolloutA },
      target: { runtime: 'host' }
    } as const,
    root,
    systemHome,
    homeA,
    homeB,
    homeC,
    rolloutA,
    getSettings: deps.getSettings,
    setSettings: (patch: Partial<GlobalSettings>) => {
      settings = { ...settings, ...patch }
    },
    runtimeHome
  }
}
