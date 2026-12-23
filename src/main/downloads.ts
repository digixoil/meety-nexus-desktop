import { extname, join } from 'node:path';
import type { DownloadItem, Event } from 'electron';
import { fileAddress } from './attachments.js';

/** Files of conversations that the window downloads: saved in the downloads folder of the user
 * without asking, as browsers do, each under a name of its own. Nothing else is downloaded, and
 * nothing saved is opened: the notice only shows it in its folder. */

export interface DownloadsOptions {
  folder: () => string;
  exists: (path: string) => boolean;
  saved: (path: string) => void;
  failed: (name: string) => void;
  /** Windows and macOS do not tell `Plan.png` from `plan.png`. */
  platform?: NodeJS.Platform;
}

/** Control characters, and what some system does not take in a name. */
const unsafe = (letter: string) => {
  const code = letter.charCodeAt(0);
  return code < 32 || code === 127 || '<>:"/\\|?*'.includes(letter);
};
/** Windows also refuses these names, with any extension. */
const reserved = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
/** In UTF-8 bytes, with the extension: file systems take 255, and ` (12)` may still be added. */
const longest = 200;
const longestExtension = 40;

const bytes = (text: string) => Buffer.byteLength(text, 'utf8');

/** The start of `text` within `limit` bytes, cut between whole characters, also of emoji and accents. */
function within(text: string, limit: number) {
  let kept = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
    text,
  )) {
    if (bytes(kept + segment) > limit) break;
    kept += segment;
  }
  return kept;
}

/** The name that the sender gave, as a name of a file on every system. */
export function safeName(name: string): string {
  // The last part after a slash of either kind, the same on every system: `basename` of Windows
  // would also take `a:` for a drive.
  const last = name.split(/[/\\]/).pop() ?? '';
  let clean = [...last]
    .map((letter) => (unsafe(letter) ? '_' : letter))
    .join('')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  if (reserved.test(clean)) clean = `_${clean}`;
  if (bytes(clean) > longest) {
    const whole = extname(clean);
    const extension = bytes(whole) <= longestExtension ? whole : ''; // Else not one to keep.
    const stem = clean.slice(0, clean.length - extension.length);
    clean = within(stem, longest - bytes(extension)).trimEnd() + extension;
  }
  return clean || 'file';
}

export class Downloads {
  readonly #options: DownloadsOptions;
  /** Paths of downloads not done yet, as the system compares them: two files of the same name get two names. */
  readonly #taken = new Set<string>();
  readonly #same: (path: string) => string;

  constructor(options: DownloadsOptions) {
    this.#options = options;
    const platform = options.platform ?? process.platform;
    this.#same =
      platform === 'win32' || platform === 'darwin' ? (path) => path.toLowerCase() : (path) => path;
  }

  /** For `will-download` of the session. */
  readonly take = (event: Event, item: DownloadItem) => {
    if (!fileAddress(item.getURL())) {
      event.preventDefault();
      return;
    }
    const name = safeName(item.getFilename());
    const path = this.#free(name);
    this.#taken.add(this.#same(path));
    item.setSavePath(path);
    item.once('done', (_event, state) => {
      this.#taken.delete(this.#same(path));
      if (state === 'completed') this.#options.saved(path);
      else if (state === 'interrupted') this.#options.failed(name);
    });
  };

  #free(name: string) {
    const folder = this.#options.folder();
    const extension = extname(name);
    const stem = name.slice(0, name.length - extension.length);
    for (let number = 0; ; number++) {
      const path = join(folder, number === 0 ? name : `${stem} (${number})${extension}`);
      if (!this.#taken.has(this.#same(path)) && !this.#options.exists(path)) return path;
    }
  }
}
