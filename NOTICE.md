# Third-party notices

The program is under the [MIT licence](LICENSE). It ships these parts of others:

| Part                                                                                        | Licence                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [Electron](https://www.electronjs.org) 45, with Chromium and Node.js                        | MIT; Chromium and Node.js under their own licences, listed in the `LICENSES.chromium.html` that Electron ships and that installers have to keep |
| [React](https://react.dev) and React DOM                                                    | MIT                                                                                                                                             |
| `@meety-labs/nexus-client`, from [meety-nexus](https://github.com/russlank/meety-nexus)     | MIT                                                                                                                                             |
| `@meety-labs/ui`, from [meety-nexus-ui](https://github.com/russlank/meety-nexus-ui)         | MIT                                                                                                                                             |
| [Lucide](https://lucide.dev) icons (`lucide-react`)                                         | ISC                                                                                                                                             |
| [uqr](https://github.com/unjs/uqr) (QR codes)                                               | MIT                                                                                                                                             |
| [Manrope](https://github.com/sharanda/manrope) font, through `@fontsource-variable/manrope` | SIL Open Font License 1.1                                                                                                                       |

The program's icon (`assets/icon.png`) and the logos of the window (`src/renderer/public/branding/`)
are those of Meety Nexus, from [meety-nexus](https://github.com/russlank/meety-nexus) (MIT).

The installers are made with electron-builder (MIT): the Windows setup contains
[NSIS](https://nsis.sourceforge.io) (zlib licence), the AppImage the AppImage runtime (MIT), the
`.deb` electron-builder's install scripts and AppArmor profile (MIT).

Used only for development and never shipped: TypeScript, Vite, Vitest, Testing Library, jsdom,
ESLint, Prettier, axe-core (MPL 2.0), electron-builder, `@electron/fuses`, `@electron/asar`.
