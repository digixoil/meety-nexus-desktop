// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Picker } from '../src/renderer/Picker.js';
import type { ShareSource } from '../src/shared/picker.js';

const sources: ShareSource[] = [
  { id: 'window:7:0', name: 'Notes', kind: 'window', picture: '' },
  { id: 'screen:0:0', name: 'Entire screen', kind: 'screen', picture: 'data:image/png;base64,AA' },
];

function setup(found: Promise<ShareSource[]>) {
  const bridge = { sources: () => found, choose: vi.fn() };
  render(<Picker bridge={bridge} />);
  return bridge;
}

afterEach(cleanup);

describe('choosing what to share', () => {
  it('shares what is clicked', async () => {
    const bridge = setup(Promise.resolve(sources));
    fireEvent.click(await screen.findByRole('button', { name: 'Entire screen' }));
    expect(bridge.choose).toHaveBeenCalledExactlyOnceWith('screen:0:0');
    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'Share your screen',
      'Screens',
      'Windows',
    ]);
  });

  it.each([
    ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
  ])('%s shares nothing', async (_name, act) => {
    const bridge = setup(Promise.resolve(sources));
    await screen.findByRole('button', { name: 'Notes' });
    act();
    expect(bridge.choose).toHaveBeenCalledExactlyOnceWith(null);
  });

  it.each([
    ['nothing', () => Promise.resolve([])],
    ['a failure', () => Promise.reject(new Error('no'))],
  ])('says so after %s', async (_name, found) => {
    setup(found());
    expect(await screen.findByText('Nothing to share was found.')).toBeTruthy();
  });
});
