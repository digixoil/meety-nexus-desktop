import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  Menu: { buildFromTemplate: () => ({}) },
  nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
  Tray: class {
    setToolTip() {}
    setContextMenu() {}
    on() {}
    destroy() {}
  },
}));

const { Presence } = await import('../src/main/presence.js');

describe('a meeting has opened in the browser', () => {
  it.each([
    [false, ['minimize']],
    [true, ['hide']],
  ])('with the tray %s, the window only does: %s', (tray, expected) => {
    const presence = new Presence({ icon: '', show: () => undefined, quit: () => undefined });
    presence.setTray(tray);
    const done: string[] = [];
    presence.stepAside({ hide: () => done.push('hide'), minimize: () => done.push('minimize') });
    expect(done).toEqual(expected);
  });
});
