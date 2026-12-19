import { useEffect, useState } from 'react';
import { Button } from '@meety-labs/ui';
import type { DesktopBridge, UpdateState } from '../shared/bridge';

/** Stays above the client while a newer version is known, after the system notification has gone.
 * "Later" hides it until the next start, or until a still newer version. */
export function UpdateBar({ bridge, initial }: { bridge: DesktopBridge; initial: UpdateState }) {
  const [updates, setUpdates] = useState(initial);
  const [later, setLater] = useState<string | null>(null);
  useEffect(() => bridge.onUpdates(setUpdates), [bridge]);
  const { status, version } = updates;
  // Also while it checks again: the version found stays known.
  if (!['available', 'checking'].includes(status) || !version || version === later) return null;
  return (
    <aside className="desktop-bar" role="status">
      <span>Version {version} is available.</span>
      <Button onClick={() => bridge.openUpdate()}>Get it</Button>
      <Button variant="secondary" onClick={() => setLater(version)}>
        Later
      </Button>
    </aside>
  );
}
