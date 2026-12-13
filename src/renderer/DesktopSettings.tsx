import { useState } from 'react';
import { Button, ErrorMessage, ItemRow, SectionHeading, Switch } from '@meety-labs/ui';
import type { DesktopBridge, DesktopPreferences, DesktopState } from '../shared/bridge';

/** The program's own settings, on the Settings page of the client, before "About". */
export function DesktopSettings({ bridge, state }: { bridge: DesktopBridge; state: DesktopState }) {
  const [preferences, setPreferences] = useState(state.preferences);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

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
