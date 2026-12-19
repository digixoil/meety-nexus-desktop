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
});

afterEach(cleanup);

describe('the bar about a new version', () => {
  it('stays while a newer version is known and leads to it', () => {
    const { bridge, push } = setup({ status: 'idle', version: null, checkedAt: null });
    expect(screen.queryByRole('status')).toBeNull();
    push(available('0.1.7'));
    expect(screen.getByText('Version 0.1.7 is available.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Get it' }));
    expect(bridge.openUpdate).toHaveBeenCalledOnce();
    push({ status: 'checking', version: '0.1.7', checkedAt: 1 }); // Checking again: it stays.
    expect(screen.getByRole('status')).toBeTruthy();
    push({ status: 'upToDate', version: null, checkedAt: 2 });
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
});
