// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DesktopBridge, DesktopState } from '../src/shared/bridge.js';
import { ServerBar } from '../src/renderer/Desktop.js';

const state = {
  server: 'https://nexus.example.com',
  savedSignIn: true,
} as DesktopState;

function setup(signedIn: boolean) {
  const forgetServer = vi.fn(async () => undefined);
  const onForgotten = vi.fn();
  const bridge = { forgetServer } as unknown as DesktopBridge;
  render(<ServerBar bridge={bridge} state={state} signedIn={signedIn} onForgotten={onForgotten} />);
  return { forgetServer, onForgotten };
}

afterEach(cleanup);

describe('the server bar', () => {
  it('signed out: another server at once', async () => {
    const { forgetServer, onForgotten } = setup(false);
    fireEvent.click(screen.getByRole('button', { name: 'Other server' }));
    await vi.waitFor(() => expect(onForgotten).toHaveBeenCalledOnce());
    expect(forgetServer).toHaveBeenCalledWith(false);
  });

  it('perhaps still signed in where nothing answers: only after a confirmation', async () => {
    const { forgetServer, onForgotten } = setup(true);
    fireEvent.click(screen.getByRole('button', { name: 'Other server' }));
    expect(forgetServer).not.toHaveBeenCalled();
    expect(screen.getByText(/stays in the server's list/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Other server' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forget server' }));
    await vi.waitFor(() => expect(onForgotten).toHaveBeenCalledOnce());
    expect(forgetServer).toHaveBeenCalledWith(true);
  });
});
