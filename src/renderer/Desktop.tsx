import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Button, ErrorMessage, TextField } from '@meety-labs/ui';
import { Api, Client } from '@meety-labs/nexus-client/core';
import { App } from '@meety-labs/nexus-client/views';
import { readServerAddress } from '../shared/addresses';
import type { DesktopBridge, DesktopState } from '../shared/bridge';
import { DesktopSettings } from './DesktopSettings';
import { Invitations } from './invitations';
import { desktopPlatform } from './platform';

/** The program's window: first the server, then the client of Nexus, the same as in a browser. */
export function Desktop({ bridge }: { bridge: DesktopBridge }) {
  const [state, setState] = useState<DesktopState | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [invitations] = useState(() => new Invitations());

  useEffect(() => {
    let current = true;
    void bridge.state().then((known) => {
      if (!current) return;
      setState(known);
      if (known.invitation) invitations.offer(known.invitation);
    });
    const stop = bridge.onInvitation((text) => invitations.offer(text));
    return () => {
      current = false;
      stop();
    };
  }, [bridge, invitations]);

  useEffect(() => {
    if (state) document.body.dataset.desktopReady = 'yes';
  }, [state]);

  if (!state) {
    return null;
  }
  if (!state.server) {
    return (
      <ChooseServer
        invitations={invitations}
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
      invitations={invitations}
      onServerForgotten={(next) => {
        setCode(null);
        setState({ ...state, server: null });
        // For the form of the next screen.
        if (next) invitations.offer(next);
      }}
    />
  );
}

function Connected({
  bridge,
  state,
  code,
  invitations,
  onServerForgotten,
}: {
  bridge: DesktopBridge;
  state: DesktopState;
  code: string | null;
  invitations: Invitations;
  /** `next`: the invitation for another server, to fill in. */
  onServerForgotten: (next?: string) => void;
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
  const [notice, setNotice] = useState('');

  // An invitation never signs in by itself: it offers the code, or leads to its server.
  useEffect(
    () =>
      invitations.listen((text) => {
        const address = readServerAddress(text);
        if (!address?.code) return;
        if (client.getState().account === 'signedIn') {
          setNotice('Sign out first to use the invitation.');
        } else if (address.origin === state.server) {
          offerCode(address.code);
        } else {
          void bridge.forgetServer().then(
            () => onServerForgotten(text),
            () => setNotice('Sign out first to use the invitation.'),
          );
        }
      }),
    [invitations, client, state.server, offerCode, bridge, onServerForgotten],
  );

  return (
    <>
      {notice && (
        <aside className="desktop-bar" role="status">
          <span>{notice}</span>
          <Button variant="secondary" onClick={() => setNotice('')}>
            OK
          </Button>
        </aside>
      )}
      {account === 'signedOut' && (
        <ServerBar bridge={bridge} state={state} onForgotten={() => onServerForgotten()} />
      )}
      <App client={client} extraSettings={<DesktopSettings bridge={bridge} state={state} />} />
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
  invitations,
  bridge,
  onChosen,
}: {
  invitations: Invitations;
  bridge: DesktopBridge;
  onChosen: (server: string, code: string | null) => void;
}) {
  const [text, setText] = useState('');
  // An invitation fills the form; the person continues.
  useEffect(() => invitations.listen(setText), [invitations]);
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
