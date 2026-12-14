# Meety Nexus Desktop

The desktop client for [Meety Nexus](https://github.com/russlank/meety-nexus): calls between the
people of a Nexus server, in a window of its own. Windows and Linux (x64) first.

## Install

Download from the [releases](https://github.com/russlank/meety-nexus-desktop/releases) and compare
with `SHA256SUMS` (`sha256sum -c SHA256SUMS --ignore-missing`).

- **Windows**: run `meety-nexus-desktop-setup-<version>-x64.exe`. It installs for you only, without
  administrator rights. The setup is not signed, so SmartScreen may warn: "More info", then "Run
  anyway". Uninstall in Settings → Apps; your settings stay.
- **Linux**: `chmod +x meety-nexus-desktop-<version>-x86_64.AppImage`, then start it. To update,
  replace the file.

The program looks for new versions and shows them in Settings → Desktop; it does not install them.
Known limits of each version are in the [changelog](CHANGELOG.md).

## Development

Needs Node.js 24 (`.nvmrc`). The Electron binary is not downloaded at install; fetch it once:

```sh
npm ci
npx install-electron      # checked against the sums in the electron package
npm start                 # build, then open the program
```

| Command                | What it does                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| `npm run build`        | main process and bridge with `tsc`, the window with Vite                                          |
| `npm test`             | unit tests                                                                                        |
| `npm run typecheck`    | types of all parts and of the tests                                                               |
| `npm run lint`         | ESLint, including what each part may import                                                       |
| `npm run format:check` | Prettier                                                                                          |
| `npm run smoke`        | starts the built program against a stand-in for Nexus; it signs in, calls, checks itself and ends |
| `npm run package`      | the installer of this platform in `release/`: AppImage on Linux, NSIS setup on Windows (unsigned) |
| `ci/gates.sh package`  | the installer and a check of the packaged program: contents, identity, fuses, a start             |
| `ci/gates.sh install`  | version A installed, then B over it as after an update, both started; on Windows also uninstalled |
| `ci/gates.sh`          | all of it, as the pipelines run it (`fast`, `smoke`, or both)                                     |

The smoke needs a graphical session. On Linux without one, `ci/gates.sh smoke` starts Xvfb if it is
installed; `ci/gates.sh` runs it in the Playwright image through Docker.

The client package `@meety-labs/nexus-client` comes from a
[Meety Nexus release](https://github.com/russlank/meety-nexus/releases), pinned by its address and
checked by the hash in `package-lock.json`, like `@meety-labs/ui`.

How the program is built and kept safe: [doc/architecture.md](doc/architecture.md).

## Licence

[MIT](LICENSE). Third-party parts: [NOTICE.md](NOTICE.md).
