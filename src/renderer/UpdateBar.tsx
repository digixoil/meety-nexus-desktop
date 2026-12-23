import { useEffect, useState } from 'react';
import { Button } from '@meety-labs/ui';
import type { DesktopBridge, UpdateState } from '../shared/bridge';

/** Stays above the client while a newer version is known, after the system notification has gone.
 * What the selected server says comes first: a version it needs cannot be put off. "Later" hides the
 * rest until the next start, or until a still newer version. */
export function UpdateBar({ bridge, initial }: { bridge: DesktopBridge; initial: UpdateState }) {
  const [updates, setUpdates] = useState(initial);
  const [later, setLater] = useState<string | null>(null);
  useEffect(() => bridge.onUpdates(setUpdates), [bridge]);
  const { status, version, server } = updates;

  if (server?.verdict === 'update') {
    return (
      <aside className="desktop-bar" role="alert">
        <span>
          {server.version
            ? `This server needs version ${server.version} or newer.`
            : 'This server needs a newer version.'}
        </span>
        <Button onClick={() => bridge.openUpdate()}>Get it</Button>
      </aside>
    );
  }
  if (server?.verdict === 'notice' && server.version && server.version !== later) {
    const recommended = server.version;
    return (
      <aside className="desktop-bar" role="status">
        <span>This server recommends version {recommended}.</span>
        <Button onClick={() => bridge.openUpdate()}>Get it</Button>
        <Button variant="secondary" onClick={() => setLater(recommended)}>
          Later
        </Button>
      </aside>
    );
  }
  if (server?.verdict === 'older' && later !== 'older') {
    return (
      <aside className="desktop-bar" role="status">
        <span>This server has an older Nexus. Messages may not work.</span>
        <Button variant="secondary" onClick={() => setLater('older')}>
          OK
        </Button>
      </aside>
    );
  }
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
