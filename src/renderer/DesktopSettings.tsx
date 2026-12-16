import { useEffect, useState } from 'react';
import { Button, ErrorMessage, ItemRow, SectionHeading, Switch } from '@meety-labs/ui';
import type {
  DesktopBridge,
  DesktopPreferences,
  DesktopState,
  UpdateState,
} from '../shared/bridge';

const updateTexts: Record<UpdateState['status'], string> = {
  unsupported: '',
  idle: 'Not checked yet.',
  checking: 'Checking…',
  upToDate: 'Up to date.',
  available: 'A new version is available.',
  failed: 'Could not check.',
};

/** The program's own settings, on the Settings page of the client, before "About". */
export function DesktopSettings({ bridge, state }: { bridge: DesktopBridge; state: DesktopState }) {
  const [preferences, setPreferences] = useState(state.preferences);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);
  const [updates, setUpdates] = useState(state.updates);
  useEffect(() => bridge.onUpdates(setUpdates), [bridge]);

  const change = (wanted: Partial<DesktopPreferences>) => {
    setBusy(true);
    setProblem('');
    void bridge.setPreferences(wanted).then(
      (now) => {
        setBusy(false);
        setPreferences(now);
        // The system may refuse; the switch shows what holds.
        if (wanted.startAtLogin !== undefined && now.startAtLogin !== wanted.startAtLogin) {
          setProblem('The system did not allow it.');
        }
      },
      () => {
        setBusy(false);
        setProblem('That did not work. Try again.');
      },
    );
  };

  return (
    <section aria-labelledby="desktop">
      <SectionHeading id="desktop">Desktop</SectionHeading>
      <ItemRow
        title="Keep running when closed"
        meta="In the tray, where calls still ring."
        labelFor="tray"
        trailing={
          <Switch
            id="tray"
            checked={preferences.closeToTray}
            disabled={busy}
            onChange={({ target }) => change({ closeToTray: target.checked })}
          />
        }
      />
      <ItemRow
        title="Meetings in a window of their own"
        meta="Instead of the browser."
        labelFor="meetings"
        trailing={
          <Switch
            id="meetings"
            checked={preferences.meetingsHere}
            disabled={busy}
            onChange={({ target }) => change({ meetingsHere: target.checked })}
          />
        }
      />
      <ItemRow
        title="Start at login"
        meta={state.startAtLoginSupported ? undefined : 'Not available in this version.'}
        labelFor="login"
        trailing={
          <Switch
            id="login"
            checked={preferences.startAtLogin}
            disabled={busy || !state.startAtLoginSupported}
            onChange={({ target }) => change({ startAtLogin: target.checked })}
          />
        }
      />
      {updates.status !== 'unsupported' && (
        <>
          <ItemRow
            title="Check for updates"
            meta="Tells you about a new version; you install it from its page."
            labelFor="updates"
            trailing={
              <Switch
                id="updates"
                checked={preferences.checkUpdates}
                disabled={busy}
                onChange={({ target }) => change({ checkUpdates: target.checked })}
              />
            }
          />
          <ItemRow
            title={
              updates.status === 'available' && updates.version
                ? `Version ${updates.version} is available.`
                : updateTexts[updates.status]
            }
            trailing={
              updates.status === 'available' ? (
                <Button onClick={() => bridge.openUpdate()}>Get it</Button>
              ) : (
                <Button
                  disabled={updates.status === 'checking'}
                  onClick={() => bridge.checkUpdates()}
                >
                  Check now
                </Button>
              )
            }
          />
        </>
      )}
      <ItemRow
        title="Diagnostics"
        meta="Versions and state, without codes or links."
        trailing={
          <Button
            onClick={() =>
              void bridge
                .diagnostics()
                .then((text) => navigator.clipboard.writeText(text))
                .then(
                  () => setCopied(true),
                  () => setProblem('Copying did not work.'),
                )
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        }
      />
      <ItemRow
        density="tight"
        title="Meety Nexus Desktop"
        trailing={<strong className="version">{state.versions.desktop}</strong>}
      />
      <ErrorMessage>{problem}</ErrorMessage>
    </section>
  );
}
