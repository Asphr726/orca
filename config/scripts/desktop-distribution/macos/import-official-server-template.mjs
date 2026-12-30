#!/usr/bin/env node
// Copies the SSH server template out of the official app, because one Mac cannot compile it for every server platform.
// usage: import-official-server-template.mjs [path to Orca.app] | --check
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { extractFile } from '@electron/asar'

const require = createRequire(import.meta.url)
const {
  verifyPackagedOrcadTemplate
} = require('../../orcad-distribution/template/verify-packaged-orcad-template.cjs')
const {
  ORCAD_CLI_PACKAGE_FILENAME,
  ORCAD_TEMPLATE_MANIFEST_FILENAME,
  ORCAD_TEMPLATE_TARGETS_DIR,
  orcadRipgrepArtifact
} = require('../../../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts')

const ROOT = resolve(import.meta.dirname, '../../../..')
const COPIES_DIR = join(ROOT, '.build', 'official-server-template')
const TEMPLATE = 'orcad-template'
const DEFAULT_APP = '/Applications/Orca.app'
// Matches ORCA_MAC_TEAM_ID in config/electron-builder.config.cjs.
const OFFICIAL_SIGNATURE =
  '=anchor apple generic and identifier "com.stablyai.orca" and certificate leaf[subject.OU] = "6CX3WHS9HZ"'
const IMPORT_COMMAND =
  'node config/scripts/desktop-distribution/macos/import-official-server-template.mjs'

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const sourceVersion = () => readJson(join(ROOT, 'package.json')).version

function assertOfficialApp(app, version) {
  const plist = join(app, 'Contents', 'Info.plist')
  if (!existsSync(plist)) {
    throw new Error(`There is no app at ${app}. Pass the path of an official Orca.app.`)
  }
  try {
    execFileSync(
      '/usr/bin/codesign',
      ['--verify', '--deep', '--strict', `-R${OFFICIAL_SIGNATURE}`, app],
      { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] }
    )
  } catch (error) {
    throw new Error(`${app} is not an intact official Orca app: ${String(error.stderr).trim()}`)
  }
  const appVersion = execFileSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleShortVersionString', 'raw', plist],
    { encoding: 'utf8' }
  ).trim()
  if (appVersion !== version) {
    throw new Error(
      `${app} is Orca ${appVersion}, but this source is ${version}. Use Orca ${version}.`
    )
  }
  const packed = JSON.parse(
    extractFile(join(app, 'Contents', 'Resources', 'app.asar'), 'package.json').toString('utf8')
  )
  if (packed.orcaSelfBuilt) {
    throw new Error(`${app} is a self-built Orca, not an official one.`)
  }
}

/** Undoes the packaged app's sharing of template files with its other resources. */
function copyWholeTemplate(resourcesDir, destination) {
  const source = join(resourcesDir, TEMPLATE)
  const manifest = readJson(join(source, ORCAD_TEMPLATE_MANIFEST_FILENAME))
  // Bytes only: a file from a downloaded DMG carries quarantine attributes.
  const copy = (from, filename) => {
    const to = join(destination, ...filename.split('/'))
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, readFileSync(from), { mode: statSync(from).mode & 0o755 })
  }
  const { packagedCommonPaths = {}, ...whole } = manifest
  for (const filename of Object.keys(manifest.commonSha256)) {
    const shared = packagedCommonPaths[filename]
    copy(join(shared ? resourcesDir : source, ...(shared ?? filename).split('/')), filename)
  }
  whole.targets = {}
  for (const [target, entry] of Object.entries(manifest.targets)) {
    const { packagedRipgrep, packagedBrowser, ...files } = entry
    whole.targets[target] = files
    const targetDir = `${ORCAD_TEMPLATE_TARGETS_DIR}/${target}`
    const copyTargetFile = (filename, shared) =>
      copy(
        join(shared ? resourcesDir : join(source, targetDir), ...filename.split('/')),
        `${targetDir}/${filename}`
      )
    for (const filename of Object.keys(entry.files)) {
      copyTargetFile(filename, packagedRipgrep && filename === orcadRipgrepArtifact(target))
    }
    if (entry.browserName) {
      copyTargetFile(entry.browserName, packagedBrowser)
    }
  }
  whole.schemaVersion = manifest.runtime === 'standalone-bun' ? manifest.schemaVersion : 3
  writeFileSync(
    join(destination, ORCAD_TEMPLATE_MANIFEST_FILENAME),
    `${JSON.stringify(whole, null, 2)}\n`
  )
}

function assertTemplateVersion(parentDir, version) {
  const built = readJson(
    join(parentDir, TEMPLATE, ...ORCAD_CLI_PACKAGE_FILENAME.split('/'))
  ).version
  if (built !== version) {
    throw new Error(`The server template in ${parentDir} is ${built}, not ${version}.`)
  }
}

export function importOfficialServerTemplate(app = DEFAULT_APP) {
  const version = sourceVersion()
  assertOfficialApp(app, version)
  const resourcesDir = join(app, 'Contents', 'Resources')
  verifyPackagedOrcadTemplate(resourcesDir)
  const staging = join(COPIES_DIR, `.staging-${process.pid}`)
  const copy = join(COPIES_DIR, version)
  try {
    copyWholeTemplate(resourcesDir, join(staging, TEMPLATE))
    verifyPackagedOrcadTemplate(staging)
    assertTemplateVersion(staging, version)
    writeFileSync(join(COPIES_DIR, '.gitignore'), '*\n')
    rmSync(copy, { recursive: true, force: true })
    renameSync(staging, copy)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  console.log(
    `[import-official-server-template] Orca ${version}: ${app} -> ${relative(ROOT, copy)}`
  )
}

/** The verified copy for this source's version, relative to the repo, or null when the user builds without one. */
export function requireOfficialServerTemplate(env = process.env) {
  if (env.ORCA_BUILD_WITHOUT_SSH_SERVER === '1') {
    console.warn('[build:mac] building without the server template: new SSH hosts will be refused')
    return null
  }
  const version = sourceVersion()
  const copy = join(COPIES_DIR, version)
  if (!existsSync(copy)) {
    throw new Error(
      `The SSH server template of the official Orca ${version} is not imported. Run\n` +
        `  ${IMPORT_COMMAND} [path to the official Orca ${version} app]\n` +
        `The default path is ${DEFAULT_APP}. To build an app that cannot set up SSH hosts, set ` +
        'ORCA_BUILD_WITHOUT_SSH_SERVER=1.'
    )
  }
  verifyPackagedOrcadTemplate(copy)
  assertTemplateVersion(copy, version)
  return relative(ROOT, join(copy, TEMPLATE))
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const [argument] = process.argv.slice(2)
  try {
    if (argument === '--check') {
      requireOfficialServerTemplate()
    } else {
      importOfficialServerTemplate(argument && resolve(argument))
    }
  } catch (error) {
    console.error(`[import-official-server-template] ${error.message}`)
    process.exit(1)
  }
}
