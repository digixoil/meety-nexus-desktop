# Changelog

All notable changes are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- The window shows the communication client of a Nexus server: choose a server, sign in with a code,
  calls, contacts and settings as on the web.
- The device's sign-in stays in the main process, encrypted by the system's store for secrets.
- Meetings open in the browser of the system: by themselves after a call or accept on this device,
  otherwise with "Open meeting". Only links that the server gave open.
- While signed out: the server, a note when the sign-in cannot be kept, and another server.
- Checks: unit tests, a smoke test of the built program, gates for local use and the pipelines.
