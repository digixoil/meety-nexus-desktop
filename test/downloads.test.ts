import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import type { DownloadItem, Event } from 'electron';
import { Downloads, safeName } from '../src/main/downloads.js';

const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';
const fileUrl = `nexus-app://app/api/v1/conversations/${id}/attachments/${id}`;
const folder = join('/home', 'ada', 'Downloads');

class Item extends EventEmitter {
  savePath = '';
  constructor(
    readonly url: string,
    readonly name: string,
  ) {
    super();
  }
  getURL = () => this.url;
  getFilename = () => this.name;
  setSavePath = (path: string) => {
    this.savePath = path;
  };
}

function setUp(existing: string[] = [], platform: NodeJS.Platform = 'linux') {
  const saved: string[] = [];
  const failed: string[] = [];
  const downloads = new Downloads({
    folder: () => folder,
    exists: (path) => existing.includes(path),
    saved: (path) => saved.push(path),
    failed: (name) => failed.push(name),
    platform,
  });
  const take = (url: string, name: string) => {
    const item = new Item(url, name);
    let prevented = false;
    downloads.take(
      { preventDefault: () => (prevented = true) } as unknown as Event,
      item as unknown as DownloadItem,
    );
    return { item, prevented };
  };
  return { take, saved, failed };
}

describe('downloads', () => {
  it('saves files of conversations in the folder, without asking', () => {
    const { take, saved } = setUp();
    const { item, prevented } = take(fileUrl, 'plan.png');
    expect(prevented).toBe(false);
    expect(item.savePath).toBe(join(folder, 'plan.png'));
    item.emit('done', {}, 'completed');
    expect(saved).toEqual([join(folder, 'plan.png')]);
  });

  it.each([
    'https://example.com/plan.png',
    'nexus-app://app/api/v1/me',
    'nexus-app://other/api/v1/conversations/x/attachments/y',
  ])('downloads nothing else: %s', (url) => {
    const { take } = setUp();
    const { item, prevented } = take(url, 'plan.png');
    expect(prevented).toBe(true);
    expect(item.savePath).toBe('');
  });

  it('gives each file a name of its own, also two at the same time', () => {
    const { take } = setUp([join(folder, 'plan.png')]);
    const first = take(fileUrl, 'plan.png').item;
    const second = take(fileUrl, 'plan.png').item;
    expect(first.savePath).toBe(join(folder, 'plan (1).png'));
    expect(second.savePath).toBe(join(folder, 'plan (2).png'));
    first.emit('done', {}, 'cancelled');
    expect(take(fileUrl, 'plan.png').item.savePath).toBe(join(folder, 'plan (1).png'));
  });

  it.each(['win32', 'darwin'] as const)(
    'on %s, names that differ only in case are one name',
    (platform) => {
      const { take } = setUp([], platform);
      const first = take(fileUrl, 'Plan.png').item;
      const second = take(fileUrl, 'plan.png').item;
      expect(first.savePath).toBe(join(folder, 'Plan.png'));
      expect(second.savePath).toBe(join(folder, 'plan (1).png'));
    },
  );

  it('on Linux, they are two names', () => {
    const { take } = setUp();
    take(fileUrl, 'Plan.png');
    expect(take(fileUrl, 'plan.png').item.savePath).toBe(join(folder, 'plan.png'));
  });

  it('tells when a download fails, not when it is cancelled', () => {
    const { take, saved, failed } = setUp();
    take(fileUrl, 'a.txt').item.emit('done', {}, 'interrupted');
    take(fileUrl, 'b.txt').item.emit('done', {}, 'cancelled');
    expect(failed).toEqual(['a.txt']);
    expect(saved).toEqual([]);
  });
});

describe('the name of a saved file', () => {
  it.each([
    ['plan.png', 'plan.png'],
    ['../../.bashrc', 'bashrc'],
    ['..\\..\\start.bat', 'start.bat'],
    ['a:b*c?.txt', 'a_b_c_.txt'],
    ['C:report.txt', 'C_report.txt'],
    ['C:\\Users\\ada\\plan.png', 'plan.png'],
    ['line\nbreak.txt', 'line_break.txt'],
    ['CON.txt', '_CON.txt'],
    ['nul', '_nul'],
    ['report. ', 'report'],
    ['', 'file'],
    ['...', 'file'],
  ])('%j becomes %j', (given, expected) => {
    expect(safeName(given)).toBe(expected);
  });

  it('keeps a long name short, with its extension', () => {
    const name = safeName(`${'x'.repeat(300)}.pdf`);
    expect(name).toHaveLength(200);
    expect(name.endsWith('.pdf')).toBe(true);
  });

  it.each([
    ['Chinese', '计划'.repeat(100)],
    ['emoji', '👩‍👩‍👧‍👦🇸🇪'.repeat(40)],
    ['accents', 'é'.repeat(300)],
  ])('keeps a long name in %s within 200 bytes, of whole characters', (_kind, stem) => {
    const name = safeName(`${stem}.pdf`);
    expect(Buffer.byteLength(name, 'utf8')).toBeLessThanOrEqual(200);
    expect(name.endsWith('.pdf')).toBe(true);
    const kept = name.slice(0, -4);
    expect(stem.startsWith(kept)).toBe(true); // Nothing cut inside a character.
    expect(kept.length).toBeGreaterThan(0);
  });

  it('drops an extension that is too long to be one', () => {
    const name = safeName(`report.${'x'.repeat(300)}`);
    expect(Buffer.byteLength(name, 'utf8')).toBeLessThanOrEqual(200);
    expect(name.startsWith('report.')).toBe(true);
  });
});
