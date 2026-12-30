import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import { isRecord } from '#shared/validation/record'
import { translateMain } from '../../i18n/main-i18n'

/** True for apps packaged by build-mac-local.mjs: an official release would remove their own changes. */
export async function readIsSelfBuiltApp(appPath = app.getAppPath()): Promise<boolean> {
  try {
    const manifest: unknown = JSON.parse(await readFile(join(appPath, 'package.json'), 'utf8'))
    return isRecord(manifest) && manifest.orcaSelfBuilt === true
  } catch {
    return false
  }
}

export async function showSelfBuiltUpdateNotice(window: BrowserWindow | null): Promise<void> {
  const options: Electron.MessageBoxOptions = {
    type: 'info',
    message: translateMain(
      'updates.selfBuiltVersion',
      'This is a self-built version of Orca. To update it, rebuild it from source.'
    )
  }
  await (window && !window.isDestroyed()
    ? dialog.showMessageBox(window, options)
    : dialog.showMessageBox(options))
}
