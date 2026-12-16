import { useEffect, useState } from 'react';
import { Button, EmptyState } from '@meety-labs/ui';
import type { PickerBridge, ShareSource } from '../shared/picker';

const groups = [
  ['screen', 'Screens'],
  ['window', 'Windows'],
] as const;

/** Which screen or window the others in the meeting will see. One click shares it. */
export function Picker({ bridge }: { bridge: PickerBridge }) {
  const [sources, setSources] = useState<ShareSource[] | null>(null);
  useEffect(() => {
    let current = true;
    const show = (found: ShareSource[]) => {
      if (current) setSources(found);
    };
    void bridge.sources().then(show, () => show([]));
    return () => {
      current = false;
    };
  }, [bridge]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') bridge.choose(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [bridge]);

  return (
    <main className="picker">
      <h1>Share your screen</h1>
      <div className="picker-list">
        {sources?.length === 0 && <EmptyState>Nothing to share was found.</EmptyState>}
        {groups.map(([kind, title]) => {
          const shown = (sources ?? []).filter((source) => source.kind === kind);
          return (
            shown.length > 0 && (
              <section key={kind} aria-labelledby={kind}>
                <h2 id={kind}>{title}</h2>
                <ul>
                  {shown.map((source) => (
                    <li key={source.id}>
                      <button type="button" onClick={() => bridge.choose(source.id)}>
                        {source.picture && <img alt="" src={source.picture} />}
                        <span>{source.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
      </div>
      <footer>
        <Button onClick={() => bridge.choose(null)}>Cancel</Button>
      </footer>
    </main>
  );
}
