<p align="center">
  <img alt="" src="assets/icon.png" width="96" height="96">
</p>

# Meety Nexus Desktop

[![GitHub Release](https://img.shields.io/github/v/release/russlank/meety-nexus-desktop?sort=semver&style=flat-square&logo=github&label=GitHub%20release&color=0d9488)](https://github.com/russlank/meety-nexus-desktop/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/russlank/meety-nexus-desktop/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/russlank/meety-nexus-desktop/actions/workflows/ci.yml)
[![Downloads](https://img.shields.io/github/downloads/russlank/meety-nexus-desktop/total?style=flat-square&logo=github&label=Downloads&color=0d9488)](https://github.com/russlank/meety-nexus-desktop/releases)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20Linux-0d9488?style=flat-square)](#install)
[![License](https://img.shields.io/github/license/russlank/meety-nexus-desktop?style=flat-square&color=0d9488)](LICENSE)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-%E2%9D%A4-db61a2?style=flat-square&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/russlank)
[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-%23FFDD00.svg?style=flat-square&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/russlank)

**Calls and messages on your own server, in a window of their own.** The desktop client for
[Meety Nexus](https://github.com/russlank/meety-nexus): the same contacts, calls, messages, history and
settings as its web client, plus what a desktop program can do. The meetings themselves run in
[Meety](https://github.com/russlank/meety).

<p align="center">
  <img src="doc/images/contacts.png" width="720" alt="Contacts with pictures, one of them connected, and the details with the buttons to call">
</p>

- **Everything of the web client**: contacts with pictures, who of them is connected, calls, history,
  **messages** with groups, threads, reactions and files, and **new meetings** with a link for guests, now or
  planned for later. What your server offers depends on its version and settings.
- **Files**: pictures, sound and video play in the window or in a window of their own; downloads go to
  your downloads folder, and are never opened by the program.
- **Sign in with a code** from your Nexus server, or by e-mail if it allows that; the sign-in stays in
  the system's store for secrets, never in the window.
- **Calls ring here** even when the window is closed to the tray, with a system notification.
- **Meetings open by themselves** after you call or accept on this device: in the browser or, if you
  choose so in the settings, in a window of their own. A new meeting without a call opens when you
  press **Open**.
- **Invitation links** `meety-nexus-desktop://join?url=…` fill in the server and code.
- **Start at login**, close to the tray, diagnostics to copy (without codes or links), and a notice
  when a new version is out. All optional, all off at first except the notice.

Windows and Linux. Made for Meety Nexus 0.4.8 and Meety 0.4.3; calls tried with Meety Nexus 0.4.7. Servers before 0.4.4 work too, without
pictures, "Connected", new meetings and e-mail; planning needs 0.4.5. A server with notifications for closed
browsers (0.4.6) needs 0.1.7 or later; creating an account with an invitation needs a server with
invitations (0.4.7) and 0.1.8 or later; messages need a server with messages (0.4.8) and this version.

## Install

Download from the [releases](https://github.com/russlank/meety-nexus-desktop/releases) and compare
with `SHA256SUMS` (`sha256sum -c SHA256SUMS --ignore-missing`), or check where a file was built
with `gh attestation verify <file> --repo russlank/meety-nexus-desktop`. Every installer is there for
x64 and arm64.

- **Windows**: run `meety-nexus-desktop-setup-<version>-<x64|arm64>.exe`. It installs for you
  only, without administrator rights. The setup is not signed, so SmartScreen may warn: "More info",
  then "Run anyway". Uninstall in Settings → Apps; your settings stay.
- **Debian, Ubuntu**: `sudo apt install ./meety-nexus-desktop_<version>_<amd64|arm64>.deb`. It
  adds a menu entry, opens invitation links and works with Ubuntu's AppArmor rules; to update,
  install the newer file the same way. `sudo apt remove meety-nexus-desktop` keeps your settings.
- **Other Linux**: `chmod +x meety-nexus-desktop-<version>-<x86_64|arm64>.AppImage`, then start it.
  To update, replace the file. On Ubuntu 24.04 and later, use the `.deb`: there the AppImage does
  not start, because Ubuntu blocks the sandbox of a program without an AppArmor profile.

What is checked, by system (x64 and arm64 unless noted):

| System       | Package        | Each push                 | Before a release, started by hand | Not checked            |
| ------------ | -------------- | ------------------------- | --------------------------------- | ---------------------- |
| Windows      | Setup (`.exe`) | Built, the program starts | x64: installed, upgraded, removed | arm64: upgrade         |
| Ubuntu 24.04 | `.deb`         | Built, the program starts | Installed, upgraded, removed      | Other versions, Debian |
| Other Linux  | AppImage       | Built, the program starts | Replaced by a newer one           | On each distribution   |

There is no build for macOS.

The program looks for new versions soon after it starts. A new one shows as a notification and as a bar at
the top of the window, and in Settings → Desktop; it does not install them.
Known limits of each version are in the [changelog](CHANGELOG.md).

On Linux the sign-in is kept only with a store for secrets (GNOME Keyring, KWallet); without one
you sign in again after each start.

## First start

1. Type the address of your Nexus server, or paste the invitation link that you got, and press
   **Continue**.

   <img src="doc/images/server.png" width="480" alt="The address of the server or an invitation link">

2. Type the code, if it is not there already, and a name for this device. Press **Sign in**.

How to call, create meetings, and set your picture and e-mail address is in the
[user guide of Meety Nexus](https://github.com/russlank/meety-nexus/blob/main/doc/user-guide.md): the
pages are the same. Where it speaks of the browser, the program does it itself, except for meetings
(see below) and the install symbol.

**Settings → Desktop** has what only the program can do:

<img src="doc/images/settings.png" width="560" alt="Settings of the program: keep running when closed, meetings in a window of their own, start at login, check for updates, diagnostics">

| Setting                           | What it does                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------- |
| Keep running when closed          | Closing the window hides it in the tray, and calls still ring. Quit from the tray |
| Meetings in a window of their own | Meetings open in the program instead of the browser                               |
| Start at login                    | The program starts with your computer; with the tray switched on, it waits there  |
| Check for updates                 | Tells you about a new version. You install it yourself                            |
| Diagnostics                       | Copies versions and state for a report of a problem, without codes or links       |

## Privacy and security

- The window is sandboxed and loads only the program's own pages; it reaches the server through
  the main process, which holds the sign-in and strips it from everything the window sees.
- Only meeting links that your server gave this device open. A meeting in a window of its own runs
  apart from the program: no access to the sign-in, the files or the other windows.
- The update check asks GitHub for the latest release of this program and nothing else; it can be
  turned off.

Details: [doc/architecture.md](doc/architecture.md).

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
| `ci/gates.sh pictures` | takes the pictures in `doc/images` again, from the packaged program (Linux, Docker)               |
| `ci/gates.sh`          | all of it, as the pipelines run it (`fast`, `smoke`, or both)                                     |

The smoke needs a graphical session. On Linux without one, `ci/gates.sh smoke` starts Xvfb if it is
installed; `ci/gates.sh` runs it in the Playwright image through Docker.

The client package `@meety-labs/nexus-client` comes from a
[Meety Nexus release](https://github.com/russlank/meety-nexus/releases), pinned by its address and
checked by the hash in `package-lock.json`, like `@meety-labs/ui`.

How the program is built and kept safe: [doc/architecture.md](doc/architecture.md).

## Related projects

- [Meety Nexus](https://github.com/russlank/meety-nexus): the server, its web client and the client
  package this program shows.
- [Meety](https://github.com/russlank/meety): the self-hosted video meetings.
- [Meety Nexus UI](https://github.com/russlank/meety-nexus-ui): the components and design tokens.

## Licence

[MIT](LICENSE). Third-party parts: [NOTICE.md](NOTICE.md).
