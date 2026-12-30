# Self-Built macOS App

How to build your own Orca from a branch, and how to keep that branch in step with official releases. Set up the machine first ([prerequisites](./development.md#prerequisites)).

## Rebuild

```bash
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm build:mac
```

The DMG and ZIP are in `dist/`. The app is built for this Mac's architecture, signed ad hoc, and never installs an official update over itself.

| Variable                          | Effect                                                               |
| --------------------------------- | -------------------------------------------------------------------- |
| `CSC_NAME`                        | Sign with this certificate instead of ad hoc                         |
| `ORCA_LOCAL_BUILD_VERSION`        | Replace the default version, `<version>+local.<ms>.<commit>`         |
| `ORCA_BUILD_WITHOUT_SSH_SERVER=1` | Build without the server files below; new SSH hosts are then refused |

## Server files for SSH hosts

One Mac cannot compile the server for every platform, so the build takes it from the official app of the same version. Import it once per version:

```bash
node config/scripts/desktop-distribution/macos/import-official-server-template.mjs ["/Volumes/<mounted DMG>/Orca.app"]
```

The default is `/Applications/Orca.app`. The script checks the app's signature, its version and every file, then keeps a copy in `.build/official-server-template/<version>/`, so later rebuilds do not need the official app. Delete copies of old versions yourself.

SSH hosts therefore run the unchanged official server. Changes your branch makes to server code reach only this Mac.

## Move to a new official release

1. Fetch the tag and merge it into your branch:

   ```bash
   git fetch upstream tag v<version>
   git merge v<version>
   ```

2. Download the official DMG of that version, mount it, and import the server files from it.
3. Install and build as above.
4. Check the branch: `pnpm tc:node`, `pnpm tc:web`, `pnpm tc:cli`, `pnpm lint`, and the tests of the files that conflicted.
5. Quit the running app before you replace it. Keep the previous DMG until the new app works.
