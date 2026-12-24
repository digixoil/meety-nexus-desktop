// @vitest-environment jsdom
import { isSeen, onSeen } from '../src/renderer/seen.js';

describe('whether somebody looks at the window', () => {
  it('needs the focus, also while the page says it is visible (as in the tray)', () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    expect(document.visibilityState).toBe('visible');
    expect(isSeen()).toBe(false);
    focus.mockReturnValue(true);
    expect(isSeen()).toBe(true);
    focus.mockRestore();
  });

  it('tells when the window gets the focus, and stops telling', () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const listener = vi.fn();
    const stop = onSeen(listener);
    window.dispatchEvent(new Event('focus'));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    window.dispatchEvent(new Event('focus'));
    expect(listener).toHaveBeenCalledTimes(1);
    focus.mockRestore();
  });
});
