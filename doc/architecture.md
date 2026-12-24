# Architecture

The program shows the communication client of a Meety Nexus server in a window of its own. The
client itself, its logic and its views, comes from the package `@meety-labs/nexus-client`, the same
code as the web client of the server. This program adds what only a desktop program can do, and keeps
the device's sign-in out of the window.

## Parts

| Part         | Folder          | Runs in            | May use                                     |
| ------------ | --------------- | ------------------ | ------------------------------------------- |
| Main process | `src/main/`     | Node.js, Electron  | Node, Electron, `src/shared/`               |
| Bridge       | `src/preload/`  | sandboxed preload  | `electron` only                             |
| Window       | `src/renderer/` | sandboxed Chromium | React, the client package, `window.desktop` |
| Shared       | `src/shared/`   | both               | nothing but itself                          |

ESLint enforces the column "May use".

## The window

- Sandboxed, context isolation on, no Node, no webviews, no windows opened by the page, no navigation away from
  its own pages. Developer tools only in unpacked builds.
- Downloads only of files of conversations (`downloads.ts`): saved in the downloads folder without asking, under a
  name that is safe on every system and of its own (`plan (1).png`), never opened. The notice shows the file in its
  folder.
- "Open in new tab" for a picture, sound or video (`file-window.ts`): a window of its own with that one address,
  JavaScript off, no bridge, no navigation, no new windows; closed when the sign-in ends. The file comes with the
  server's policy for files (`sandbox`).
- Its pages come from the program itself at `nexus-app://app/`, never from a server, under the same
  Content Security Policy as the web client of Nexus.
- It reaches the server only at `nexus-app://app/api/v1/…`. The main process (`gateway.ts`) passes
  on the routes of the Client API, with limits on size, number and time, and adds the token. The
  version of the server (`/version`) is asked without the token. Requests in JSON are read whole, up to
  64 KiB; answers up to 4 MiB. A stream, or a file that the window gives up, ends its request to the server
  too, so that no connection stays open.
- Files of conversations do not go through memory whole. One going up is sent as it is read, in chunks
  (`upstream.ts`: `net.fetch` would read it whole first), with its type if it looks like one, and is stopped
  above 2 GB; the server has its own limit. One coming down is passed on as it arrives, with only its type,
  length, ranges, name and tag, and the server's policy for files. Three go up and eight come down at the same
  time, apart from other requests; a player asks for parts of its file.
- The list of routes belongs to the program, as a limit on the window. A unit test runs every method
  of the installed client through it, so a client with a new request fails the gates until the list
  has the route.
- Pictures of people come the same way, with the address that the web client uses too. The main process
  fetches six at a time and keeps up to 300 in memory for the sign-in; the content at an address never
  changes. Only PNG and JPEG pass.
- `window.desktop` offers:
  - the state (server, versions, preferences);
  - choosing or forgetting a server;
  - the wish to open the next meeting;
  - the program's preferences, showing the window, and the diagnostics;
  - notices of invitations and of the computer waking up.
- The program's own settings appear on the Settings page of the client, under "Desktop"
  (`<App extraSettings>`).

## Window, tray and login

- By default closing the window quits the program. With "Keep running when closed", closing hides
  it. The tray then shows it again or quits, and calls still ring and notify. Turning the tray off
  shows a hidden window.
- A click on a call's notification brings the window back, also out of the tray.
- A second start brings the running program to the front.
- "Start at login" is off by default.
  - Where it works: Windows (login items of the system); Linux, AppImage or `.deb` (an entry in the
    XDG autostart folder with the path of the AppImage or of the installed program).
  - Elsewhere, including development builds, the setting says it is not available.
  - The switch shows what the system reports.
  - Started at login with the tray on, the window waits in the tray.
- Preferences are kept in `preferences.json` beside the profile.

## Invitations

- A link `meety-nexus-desktop://join?url=<invitation>` (the Nexus invitation link,
  percent-encoded) opens the program, or reaches it when it runs.
- It never signs in by itself:
  - before a server is chosen, it fills the address;
  - for the chosen server while signed out, it offers the code to the sign-in form;
  - for another server while signed out, it goes back to choosing, with the address filled;
  - while signed in, it asks to sign out first.
- Installed builds register the scheme.

## Diagnostics

"Copy" under Settings → Desktop puts on the clipboard: versions, the system, the server and its
version, whether signed in and whether the sign-in is kept, and the preferences. No token, code,
meeting link or history.

## Meetings

Meetings open in the browser of the system or, when chosen in the settings, in a window of their own.
Never in the window of the client.

- The gateway passes the server's answer to a request to join (`POST /calls/{id}/join`) or to create a
  meeting (`POST /meetings`) on to the window, and the main process remembers the latest link of each
  until the sign-in changes.
- After the person has called or accepted on this device, the main process opens the meeting by
  itself as soon as its link is known (within three minutes). Otherwise, for example after a
  restart during a call, it opens only when the person chooses "Open meeting".
- A meeting without a call never opens by itself, only when the person presses "Open".
- The window can ask to open an address, but only a remembered meeting link opens: HTTPS, or HTTP on
  the own machine for development, without a user name or password.
- Once the browser has taken the link, the window steps aside (minimized, or hidden with the tray):
  the system does not let the browser come to the front while the window has the focus.
- Links are secrets: they are never written to the profile or the log.

### The window of a meeting

It shows a page from a server, so it shares nothing with the program (`meeting-window.ts`):

- A session of its own (`persist:meeting`), no preload script and no bridge, sandboxed, no Node, no
  downloads. The session stays on disk so that Meety does not ask for a name in every meeting;
  signing out closes the window and clears it.
- Only the origin of the meeting link shows. A page that opens elsewhere, such as "Feedback", goes to
  the browser of the system, HTTPS only.
- Camera, microphone, sharing a screen, keeping the screen on, full screen and copying the link are
  allowed, for that origin only. Everything else is refused.
- Electron has no question for what to share, so the program asks in a small window of its own
  (`screen-picker.ts`, `picker.html`) with a bridge of two calls. On Wayland the system asks.
- One window, because a user has one call at a time. It is chosen by the call, never by the link
  (the links of all meetings differ only after `#`, which is never kept): the same call comes to the
  front, another call or a meeting without a call takes its place, and it closes when the server says
  that its call is no longer the ready one.
- The gateway tells the server how the meeting's page ends: `close` in this window, `closeOrReturn` in
  the browser of the system, which then goes back to the server's web client.
- Closing it leaves the meeting, and "Leave" closes it. While the call runs, "Open meeting" brings
  it back.
- If the page cannot be reached, the link opens in the browser.
- Electron offers the interface for floating documents but cannot show one, so it is switched off and
  Meety floats a single video.

## Sign-in

- A device signs in with a one-time code, from the administrator or by e-mail, as on the web. The server's answer carries the device's
  token; the main process keeps it and gives the window the answer without it.
- The main process chooses the token and sends it with the code. If the answer is lost, the same code
  and token give the same device. A server before 0.4.4 chooses the token itself.
- Whether the server sends codes by e-mail, and asking for one, goes through without a sign-in and
  never carries the token.
- The token is encrypted by the system's store for secrets (Keychain, DPAPI, a desktop keyring
  through Electron's `safeStorage`). A plain-text store does not count: without a protected store
  the sign-in lasts only until the program ends. While signed out, a bar names the server, says
  so, and offers another server.
- When the server does not answer at the start, the client says "No answer from Nexus." with
  "Try again", and tries again when the network returns or the computer wakes up. The bar offers
  another server here too. While perhaps still signed in, it asks first: the device stays in the
  old server's list until it is removed there.
- The profile file (`profile.json` in the program's data folder) holds the server and the encrypted
  token, and is replaced as a whole on each change.
- When the server answers that the device is unknown, or the device signs out, the token is
  forgotten. Each change ends all requests and streams of the sign-in before.

## New versions

`src/main/updates.ts`, in the main process only. An installed build looks for a newer version 5 to 15
seconds after the start, then about every 8 hours, and after sleep when a check fell due; after a
failure again in 30 minutes, doubling up to 8 hours. One check at a time. "Check for updates" in
Settings → Desktop turns it off; "Check now" asks at once.

- A newer version shows once as a system notification and then as a bar above the client, with "Get it"
  (the release page) and "Later" (hidden until the next start or a still newer version); also in
  Settings → Desktop.
- It asks only `api.github.com/repos/russlank/meety-nexus-desktop/releases/latest`, in a session of its
  own without cookies or cache, with no redirects, at most 256 KiB, nothing of the Nexus sign-in. A
  development build does not ask.
- Only a stable version newer than the installed one counts; drafts and pre-releases do not.
- It never downloads or installs: the builds are not signed, so the program cannot verify a download
  as the publisher's. It tells once per version (a notification, and the line in Settings) and opens
  the release page, built from the version, never from an address in the answer. The person
  installs the new version over the old one; the profile stays.

## Packages

`electron-builder.json` makes an AppImage and a `.deb` on Linux and an NSIS setup on Windows (per
user), for the architecture of the machine that builds (x64 or arm64); none is signed. Identity: app id `se.digixoil.meety.nexus.desktop`, executable `meety-nexus-desktop`, user
data in a folder "Meety Nexus Desktop", invitation scheme `meety-nexus-desktop`.

- The archive (`app.asar`) holds only the built program, its icon, the licence texts and the core of
  `@meety-labs/nexus-client` (`package.json`, `dist/core.js` and its chunk), which the main process imports for
  the server check and the gateway. The window's packages are bundled by Vite.
- Fuses: no Node through the program (`RunAsNode`, `NODE_OPTIONS`, inspector arguments off), only its
  own archive, whose integrity is checked where Electron supports it (Windows), cookies encrypted, no
  extra rights for `file:`.
- `scripts/check-package.mjs` checks the unpacked program: the archive's files and identity, that the
  main process and the preloads import only Node's modules, Electron and what the archive holds, no
  tracking identifiers of the project, the fuses, and a start with an empty profile that keeps running
  without an error in the main process. It starts a copy outside the checkout, where no
  `node_modules` can stand in for a missing package. CI builds and checks the installers of every platform and architecture on each push and
  keeps them for a week; the install checks below run in CI when started by hand ("Run workflow",
  `install`), for example before a release.
- `scripts/check-install.mjs` installs version A, starts it, installs B (one patch higher) over it as a
  person does after a release, and starts B: the profile stays. On Windows the NSIS setups run
  silently for the user, the scheme must be registered, and the uninstaller removes the program but
  keeps the profile. On Linux the AppImage is replaced in its folder; the `.deb` is installed,
  upgraded and removed with apt (`ci/gates.sh deb`), the program runs as the user, the menu entry
  registers the scheme, the AppArmor profile is there where AppArmor runs, and the profile stays.
- The `.deb` installs to `/opt/Meety Nexus Desktop/` with `/usr/bin/meety-nexus-desktop`, a menu
  entry and an AppArmor profile that lets the Chromium sandbox use user namespaces on Ubuntu 24.04
  and later. The AppImage cannot bring such a profile: where Ubuntu restricts user namespaces, the
  `.deb` is the package to use.
- A tag `vX.Y.Z` builds, checks and packs on Linux and Windows, x64 and arm64 (GitHub's own runners
  for each), and makes the GitHub release with the six installers, `SHA256SUMS`, a build-provenance
  attestation of each installer and the changelog section (`.github/workflows/release.yml`); the tag must
  name the version of `package.json` (`ci/check-version.sh`).

## Checks

`ci/gates.sh pictures` takes the pictures of the documentation from the packaged program, against the
stand-in of the smoke with drawn people (`scripts/pictures.mjs`).

- Unit tests (`test/`): addresses and invitation links, profile, preferences, new versions, the
  Desktop settings, start at login on Linux, gateway with files, downloads and their names, meetings,
  invitations, the own pages, the bridge.
- The smoke (`scripts/smoke.mjs`, `src/main/smoke.ts`) starts the built program with a profile of
  its own and checks from inside: the page has loaded, Node is out of reach, the bridge has exactly
  its functions, the policy has blocked nothing, the API goes through the gateway, other addresses
  are blocked. Then, against a stand-in for Nexus (`scripts/fake-nexus.mjs`), started with an
  invitation link, it finds the server and the code filled in. It first tries an address where
  nothing answers and comes back from it, then signs in, calls, and checks:
  - the meeting has been handed to the browser once;
  - the diagnostics name no code or link; they and the settings name the version of the server;
  - with the tray chosen, closing hides the window, and showing brings it back;
  - accessibility: axe (WCAG 2.2 A and AA, as in the checks of the library) finds nothing on the
    server choice, on the sign-in with the server bar, and in the settings with the Desktop part, light
    and dark;
  - resources: after 30 rounds of hiding, showing and waking up, each of which opens the event
    stream again, exactly one stream is open. The growth of the page's heap is reported, not judged;
  - asked for new versions, a stand-in feed offers one: it is told once, and the page opened is that
    of the version, not the address in the answer;
  - files of a conversation: a picture goes up from the window as the client sends it, in chunks, with all its
    bytes; it is shown, comes in part for a range, is downloaded into the downloads folder, and opens in a window
    of its own;
  - the window of a meeting, with a stand-in page: nothing of the program in reach, only the named
    permissions, other addresses refused or given to the browser, sharing refused on "Cancel" and
    otherwise the chosen source;
  - the policy has blocked nothing. In the smoke the browser never opens. With
    `NEXUS_DESKTOP_SMOKE_SERVER`, `_CODE` and `_CONTACT` (`login:Display Name`) the same smoke runs
    against a real server, for example a local installation; another device has to accept the call. The smoke mode
    works only in unpacked builds.
