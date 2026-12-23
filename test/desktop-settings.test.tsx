// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DesktopBridge, DesktopState, UpdateState } from '../src/shared/bridge.js';
import { DesktopSettings } from '../src/renderer/DesktopSettings.js';

function setup(updates: UpdateState) {
  let listener: ((state: UpdateState) => void) | null = null;
  const bridge = {
    checkUpdates: vi.fn(),
    openUpdate: vi.fn(),
    onUpdates: vi.fn((next: (state: UpdateState) => void) => {
      listener = next;
      return () => (listener = null);
    }),
    setPreferences: vi.fn(async (change: object) => ({ ...state.preferences, ...change })),
  };
  const state = {
    preferences: {
      closeToTray: false,
      startAtLogin: false,
      checkUpdates: true,
      meetingsHere: false,
    },
    startAtLoginSupported: true,
    versions: { desktop: '0.1.0', electron: '45', chrome: '145' },
    updates,
  } as unknown as DesktopState;
  render(<DesktopSettings bridge={bridge as unknown as DesktopBridge} state={state} />);
  return { bridge, push: (next: UpdateState) => act(() => listener?.(next)) };
}

afterEach(cleanup);

describe('updates in the settings', () => {
  it('none in a development build', () => {
    setup({ status: 'unsupported', version: null, checkedAt: null, server: null });
    expect(screen.queryByText('Check for updates')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('checks on request and follows the state', () => {
    const { bridge, push } = setup({
      status: 'idle',
      version: null,
      checkedAt: null,
      server: null,
    });
    expect(screen.getByText('Not checked yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(bridge.checkUpdates).toHaveBeenCalledOnce();

    push({ status: 'checking', version: null, checkedAt: null, server: null });
    expect(screen.getByRole('button', { name: 'Check now' })).toHaveProperty('disabled', true);
    push({ status: 'available', version: '0.2.0', checkedAt: 1, server: null });
    expect(screen.getByText('Version 0.2.0 is available.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }));
    expect(bridge.openUpdate).toHaveBeenCalledOnce();
  });

  it('turns the checks off', async () => {
    const { bridge } = setup({ status: 'upToDate', version: null, checkedAt: 1, server: null });
    expect(screen.getByText('Up to date.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Check for updates'));
    await vi.waitFor(() =>
      expect(bridge.setPreferences).toHaveBeenCalledWith({ checkUpdates: false }),
    );
  });
});
