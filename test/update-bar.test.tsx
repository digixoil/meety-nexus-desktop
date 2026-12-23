// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DesktopBridge, UpdateState } from '../src/shared/bridge.js';
import { UpdateBar } from '../src/renderer/UpdateBar.js';

function setup(initial: UpdateState) {
  let listener: ((state: UpdateState) => void) | null = null;
  const bridge = {
    openUpdate: vi.fn(),
    onUpdates: vi.fn((next: (state: UpdateState) => void) => {
      listener = next;
      return () => (listener = null);
    }),
  };
  render(<UpdateBar bridge={bridge as unknown as DesktopBridge} initial={initial} />);
  return { bridge, push: (next: UpdateState) => act(() => listener?.(next)) };
}

const available = (version: string): UpdateState => ({
  status: 'available',
  version,
  checkedAt: 1,
  server: null,
});

afterEach(cleanup);

describe('the bar about a new version', () => {
  it('stays while a newer version is known and leads to it', () => {
    const { bridge, push } = setup({
      status: 'idle',
      version: null,
      checkedAt: null,
      server: null,
    });
    expect(screen.queryByRole('status')).toBeNull();
    push(available('0.1.7'));
    expect(screen.getByText('Version 0.1.7 is available.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }));
    expect(bridge.openUpdate).toHaveBeenCalledOnce();
    push({ status: 'checking', version: '0.1.7', checkedAt: 1, server: null }); // Checking again: it stays.
    expect(screen.getByRole('status')).toBeTruthy();
    push({ status: 'upToDate', version: null, checkedAt: 2, server: null });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('"Later" hides it until a still newer version', () => {
    const { push } = setup(available('0.1.7'));
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('status')).toBeNull();
    push(available('0.1.7'));
    expect(screen.queryByRole('status')).toBeNull();
    push(available('0.1.8'));
    expect(screen.getByText('Version 0.1.8 is available.')).toBeTruthy();
  });

  it('says first what the server needs, and that cannot be put off', () => {
    const { bridge, push } = setup({
      ...available('0.2.1'),
      server: { verdict: 'update', version: '0.3.0', releases: null },
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'This server needs version 0.3.0 or newer.',
    );
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }));
    expect(bridge.openUpdate).toHaveBeenCalledOnce();
    push({
      ...available('0.2.1'),
      server: { verdict: 'notice', version: '0.2.1', releases: null },
    });
    expect(screen.getByText('This server recommends version 0.2.1.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText('This server recommends version 0.2.1.')).toBeNull();
    push({ ...available('0.2.1'), server: { verdict: 'older', version: null, releases: null } });
    expect(screen.getByText('This server has an older Nexus. Messages may not work.')).toBeTruthy();
  });
});
