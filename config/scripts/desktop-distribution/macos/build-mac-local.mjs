import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { requireOfficialServerTemplate } from './import-official-server-template.mjs'

export function createLocalBuildVersion(baseVersion, timestamp, commit) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(baseVersion)) {
    throw new Error(`Package version is not valid semver: ${baseVersion}`)
  }
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) {
    throw new Error('Local build timestamp is invalid.')
  }
  const sanitizedCommit = commit.replace(/[^0-9A-Za-z-]/g, '').slice(0, 12)
  if (!sanitizedCommit) {
    throw new Error('Git commit identity is empty.')
  }
  // Build metadata, not a prerelease: this build ranks equal to the release it is based on.
  return `${baseVersion}+local.${timestamp}.${sanitizedCommit}`
}

export function getLocalBuildIdentity() {
  const packageJson = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))
  const commit = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    encoding: 'utf8'
  }).trim()
  return {
    commit,
    version: createLocalBuildVersion(packageJson.version, Date.now(), commit)
  }
}

const ARCH_OPTIONS = new Set(['--x64', '--arm64', '--universal'])

/** Without a chosen identity, electron-builder and our helper signing each pick their own one. */
function signsAdHoc(env, extraArgs) {
  const name = env.CSC_NAME?.trim()
  return (
    (!name || name === '-') &&
    !env.CSC_LINK?.trim() &&
    !extraArgs.some((arg) => /^(?:-c|--config)\.mac\.identity(?:=|$)/.test(arg))
  )
}

export function buildMacLocalElectronBuilderArgs({
  env = process.env,
  hostArch = process.arch,
  extraArgs = []
} = {}) {
  const firstOption = extraArgs.findIndex((arg) => arg.startsWith('-'))
  const targets = firstOption === -1 ? extraArgs : extraArgs.slice(0, firstOption)
  const options = extraArgs.slice(targets.length)
  // Named targets keep electron-builder from expanding `mac.target` to both architectures.
  const defaultTargets = options.includes('--dir') ? [] : ['dmg', 'zip']
  return [
    'exec',
    'electron-builder',
    '--config',
    'config/electron-builder.config.cjs',
    // Targets must follow `--mac` directly; after another option the CLI rejects them.
    '--mac',
    ...(targets.length > 0 ? targets : defaultTargets),
    ...(options.some((arg) => ARCH_OPTIONS.has(arg)) ? [] : [`--${hostArch}`]),
    // Turns official updates off: one would replace this build and drop its own changes.
    '-c.extraMetadata.orcaSelfBuilt=true',
    ...(signsAdHoc(env, extraArgs) ? ['-c.mac.identity=-'] : []),
    ...options
  ]
}

export function buildMacLocalSigningEnv({ env = process.env, extraArgs = [] } = {}) {
  return signsAdHoc(env, extraArgs) ? { CSC_NAME: '-', ORCA_COMPUTER_MACOS_SIGN_IDENTITY: '-' } : {}
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const identity = getLocalBuildIdentity()
  const extraArgs = process.argv.slice(2)
  const serverTemplate = requireOfficialServerTemplate()
  const version = process.env.ORCA_LOCAL_BUILD_VERSION?.trim() || identity.version
  console.log(`[build:mac] local update version ${version}`)
  execFileSync(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    buildMacLocalElectronBuilderArgs({ extraArgs }),
    {
      env: {
        ...process.env,
        ...buildMacLocalSigningEnv({ extraArgs }),
        ...(serverTemplate
          ? { ORCA_OFFICIAL_ORCAD_TEMPLATE_DIR: serverTemplate, ORCA_REQUIRE_ORCAD_TEMPLATE: '1' }
          : {}),
        ORCA_BUILD_COMMIT: process.env.ORCA_BUILD_COMMIT?.trim() || identity.commit,
        ORCA_LOCAL_BUILD_VERSION: version
      },
      stdio: 'inherit'
    }
  )
}
