# Changelog

All notable changes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.1] - 2026-12-25

Made for Meety Nexus 0.5.1 and Meety 0.5.1, with the communication client of Nexus 0.5.1. It needs a server of 0.5 or
later, as before; renewed meeting links and the message for a full meeting take effect with a server of 0.5.1.

### Changed

- The communication client of Meety Nexus 0.5.1: edits that keep their draft and no longer overwrite another device's
  change, the link of **Open meeting** renewed before it expires, and "The meeting is full. Waiting for a place."
  instead of an outage.
- UI library 0.8.0: on a touch screen two buttons for attaching (photos and videos, files), **Retry** for a picture or
  video that did not load, and large pictures shown whole in the viewer.

### Fixed

- A late answer of the server about an older state of the call no longer closes the meeting window of a call that
  is ready, nor brings back a call that has ended: the program follows only newer revisions within a sign-in.
- With the program in the tray or behind other windows, new messages no longer count as read: the user's other
  devices are woken by Web Push, and the program shows a notification.
- **Copy link** and **Copy** work again: the program's own pages may write to the clipboard.

## [0.2.0] - 2026-12-24

Made for Meety Nexus 0.5.0 and Meety 0.5.0: messages work in a new way, and a call's meeting belongs to the call.
It needs a server of 0.5 or later; Desktop 0.1.x shows no messages with such a server.

### Added

- Before a server is chosen, and at each start, the program asks the server whether this version fits. A server that
  needs a newer version is not chosen; the message names the version and the host of the page where it is. While
  signed in, the bar above the window says when the server needs or recommends a newer version, or is older than the
  program; **Get it** opens the page that the server names, or the releases of this program.
- The program names itself to the server (`Nexus-Client: desktop/<version>`), for the server's counts. Nothing else
  is sent with it.

- **Join from another device:** in a call, a personal link for another browser as text and QR code, valid for 5
  minutes. **Join here** joins a call that another device of the user took; the meeting then starts with camera,
  microphone and sound off.

### Changed

- The meeting window belongs to its call: the same call comes to the front, another call takes its place, and the
  window closes when the call ends. Leaving a meeting in the browser goes back to the server's web client.
- "End call" instead of "Hang up"; it ends the meeting for both.
- The client of Meety Nexus 0.5.0: messages, replies of threads and changes come on their own routes, and an edit
  names the revision that it began from; if somebody changed the message meanwhile, the program shows the new text and
  keeps the draft. The gateway passes the new routes and leaves out the one of push (`/devices/current/news`).

### Fixed

- Downloaded files with long names in Chinese, emoji or other letters of several bytes could get a name longer than
  the system takes. Names are now cut at 200 bytes, between whole characters, keeping their extension.
- On Windows and macOS, two downloads at once whose names differ only in case, such as `Plan.png` and `plan.png`,
  could be written to one file. The second now gets a name of its own.

- The gateway is split into its routes, what goes to the server, how answers come back, and how streams and files are
  relayed. A test checks every route of the server's description: the gateway passes it or leaves it out on purpose,
  with the reason. A page of messages of the largest size that Nexus sends passes.

## [0.1.9] - 2026-12-22

Messages need a Meety Nexus server with messages (0.4.8).

### Added

- The client of Meety Nexus 0.4.8, with messages: direct conversations and groups, threads, reactions, files and
  the size of message text. Pictures, sound and video play in the window; "Open in new tab" shows the file in a
  window of its own, without scripts. Downloads go to the downloads folder under a name of their own, with a notice
  that shows the file in its folder; nothing else is downloaded, and nothing downloaded is opened.
- Pictures get a small preview before they are sent, drawn in the window.

### Changed

- Files go up as they are read, up to the limit of the server, and come down as they arrive, with ranges for
  players. Requests in JSON may have 64 KiB instead of 16 KiB: a message has up to 4,000 characters.
- `@meety-labs/ui` 0.7.0.

### Fixed

- An event stream that the window gave up, as after waking up, kept its connection to the server open. With a server
  without HTTP/2, the program could then wait up to the deadline for its requests. Now the connection ends too.

## [0.1.8] - 2026-12-21

### Added

- The client of Meety Nexus 0.4.7: with an invitation of a server that has them, a person creates their own account
  here and is signed in. The token of that sign-in is made and kept here, as with a code.
- An invitation link (`#invite=`) can be pasted where the address of the server goes, like a link with a code.

## [0.1.7] - 2026-12-19

Needed before a Meety Nexus server switches on notifications for closed browsers (0.4.6).

### Changed

- The client of Meety Nexus 0.4.6. It knows the call state `notified`: a call to a phone that only shows the
  notification is followed as "Notified…"; 0.1.6 and earlier lose track of such a call. A state that a later server
  adds no longer stops the client. The plan form offers the next full hour instead of 09:00 today.
- A new version is looked for 5 to 15 seconds after the start, not 20 to 60, and stays as a bar at the top of
  the window with "Get it" and "Later" after the notification has gone.

### Fixed

- An error answer from the server to the event stream that stalled held a place for streams without a deadline. Two
  such answers left no place for a working stream. The deadline now holds until a stream is accepted.

## [0.1.6] - 2026-12-18

### Added

- With Meety Nexus 0.4.5: plan a meeting for later, and have its link mailed to you, or to others if the server
  allows that. Older servers offer meetings for now only.

### Changed

- The client of Meety Nexus 0.4.5, with the corrections of its history.

## [0.1.5] - 2026-12-16

### Added

- With Meety Nexus 0.4.4: pictures, who of your contacts is connected, new meetings, an e-mail address, and
  codes to sign in by e-mail. Older servers work as before.

### Changed

- If the answer to a sign-in is lost, the same code works again (Meety Nexus 0.4.4).
- The client of Meety Nexus 0.4.4 and Meety Nexus UI 0.2.0.

## [0.1.4] - 2026-12-16

### Added

- Settings → Desktop → "Meetings in a window of their own": meetings open in the program instead of
  the browser, always in front. The window is kept apart from the program and the sign-in. Off at
  first.

### Changed

- The window steps aside when a meeting opens in the browser, so that the meeting is in front: it is
  minimized, or goes to the tray with "Keep running when closed".
- The client of Meety Nexus 0.4.3 and Meety Nexus UI 0.1.1: the search field shows the focus like
  every other control, and a question is no longer cancelled by a click inside its own box.

### Known limits

- The window of a meeting: tried on Linux; on Windows only by the automatic checks so far. Its
  floating view shows one video.

## [0.1.3] - 2026-12-16

### Added

- Settings and the copied diagnostics name the version of the Nexus server.
- README: what is checked on which system.

### Fixed

- An ended event stream and the links of earlier calls no longer stay in memory until sign-out.

### Changed

- Checks: every request of the installed client must pass the program's list of allowed routes.

## [0.1.2] - 2026-12-14

### Added

- Linux: a `.deb` for Debian and Ubuntu, with a menu entry, invitation links and an AppArmor profile
  so that it starts on Ubuntu 24.04 and later; start at login works with it too.
- ARM64: AppImage, `.deb` and the Windows setup also for arm64.
- Releases: a build-provenance attestation of each installer (`gh attestation verify`).
- Checks: the `.deb` is installed, upgraded and removed with apt (`ci/gates.sh deb`). In CI the
  install checks run when started by hand, for example before a release; every push builds and
  checks the packages.

### Known limits

- The AppImage does not start on Ubuntu 24.04 and later (Ubuntu blocks the sandbox of a program
  without an AppArmor profile): use the `.deb` there.
- Windows on ARM: installing a newer version over an installed one did not finish in the checks
  on GitHub's ARM machines; if a setup does not finish, uninstall the old version first. A fresh
  install works.
- Otherwise as in 0.1.0.

## [0.1.1] - 2026-12-14

### Fixed

- The logo at the top of the window shows again; it was missing from the program.
- Checks: the smoke test fails when an image of the window does not load.

## [0.1.0] - 2026-12-14

### Added

- The window shows the communication client of a Nexus server: choose a server, sign in with a code,
  calls, contacts and settings as on the web.
- The device's sign-in stays in the main process, encrypted by the system's store for secrets.
- Meetings open in the browser of the system: by themselves after a call or accept on this device,
  otherwise with "Open meeting". Only links that the server gave open.
- While signed out: the server, a note when the sign-in cannot be kept, and another server.
- Settings → Desktop: keep running in the tray when closed, start at login (Windows, Linux
  AppImage), diagnostics to copy, the version. All off at first.
- Invitation links `meety-nexus-desktop://join?url=…` fill the forms; they never sign in by
  themselves.
- A click on a call's notification brings the window back.
- When the server does not answer at the start: "Try again", and another server (after a
  confirmation while perhaps still signed in).
- Installers: an AppImage for Linux and a setup for Windows (x64), not signed.
- New versions: installed builds look for them and say so, with the release page; nothing is
  downloaded or installed by itself. Can be turned off in Settings → Desktop.
- Checks: unit tests, a smoke test of the built program (with accessibility and open streams after
  many wake-ups), gates for local use and the pipelines.

### Known limits

- Tried with Meety Nexus 0.4.2 and Meety 0.4.2.
- Not signed: Windows SmartScreen warns about an unknown publisher.
- New versions are shown, not installed: get the setup or AppImage from the release page.
- Linux without a keyring (Secret Service): the sign-in is not kept after quitting.
- Not checked yet: a stored sign-in across an upgrade, a start-at-login entry after uninstalling, a
  changed program archive at start.
