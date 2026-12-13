import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Button, ErrorMessage, TextField } from '@meety-labs/ui';
import { Api, Client } from '@meety-labs/nexus-client/core';
import { App } from '@meety-labs/nexus-client/views';
import type { DesktopBridge, DesktopState } from '../shared/bridge';
import { desktopPlatform } from './platform';

/** The program's window: first the server, then the client of Nexus, the same as in a browser. */
export function Desktop({ bridge }: { bridge: DesktopBridge }) {
  const [state, setState] = useState<DesktopState | null>(null);
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void bridge.state().then((known) => current && setState(known));
    return () => {
      current = false;
    };
  }, [bridge]);

  useEffect(() => {
    if (state) document.body.dataset.desktopReady = 'yes';
  }, [state]);

  if (!state) {
    return null;
  }
  if (!state.server) {
    return (
      <ChooseServer
        bridge={bridge}
        onChosen={(server, offeredCode) => {
          setCode(offeredCode);
          setState({ ...state, server });
        }}
      />
    );
  }
  return (
    <Connected
      key={state.server}
      bridge={bridge}
      state={state}
      code={code}
      onServerForgotten={() => {
        setCode(null);
        setState({ ...state, server: null });
      }}
    />
  );
}

function Connected({
  bridge,
  state,
  code,
  onServerForgotten,
}: {
  bridge: DesktopBridge;
  state: DesktopState;
  code: string | null;
  onServerForgotten: () => void;
}) {
  // One client for one server; the gateway carries its requests there.
  const { client, offerCode } = useMemo(() => {
    const { platform, offerCode: offer } = desktopPlatform(bridge, state.deviceName);
    return { client: new Client(new Api(), platform), offerCode: offer };
  }, [bridge, state.deviceName]);
  useEffect(() => {
    if (code) offerCode(code);
  }, [code, offerCode]);
  const { account } = useSyncExternalStore(client.subscribe, client.getState);
  return (
    <>
      {account === 'signedOut' && (
        <ServerBar bridge={bridge} state={state} onForgotten={onServerForgotten} />
      )}
      <App client={client} />
    </>
  );
}

/** While signed out: which server, and the way to another one. */
function ServerBar({
  bridge,
  state,
  onForgotten,
}: {
  bridge: DesktopBridge;
  state: DesktopState;
  onForgotten: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <aside className="desktop-bar" aria-label="Server">
      <span>{state.server}</span>
      {!state.savedSignIn && <span>Sign-in lasts until you quit: no keyring.</span>}
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void bridge.forgetServer().then(onForgotten, () => setBusy(false));
        }}
      >
        Other server
      </Button>
    </aside>
  );
}

function ChooseServer({
  bridge,
  onChosen,
}: {
  bridge: DesktopBridge;
  onChosen: (server: string, code: string | null) => void;
}) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <main className="desktop-start">
      <form
        className="signin"
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void bridge.selectServer(text).then(
            (result) => {
              setBusy(false);
              if (result.ok) onChosen(result.server, result.code);
              else setProblem(result.problem);
            },
            () => {
              setBusy(false);
              setProblem('That did not work. Try again.');
            },
          );
        }}
      >
        <h2>Your Nexus server</h2>
        <TextField
          label="Address or invitation link"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="https://nexus.example.com"
          spellCheck={false}
          autoFocus
          required
        />
        <ErrorMessage>{problem}</ErrorMessage>
        <Button type="submit" variant="primary" disabled={busy}>
          Continue
        </Button>
      </form>
    </main>
  );
}
