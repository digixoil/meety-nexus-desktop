import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Api, type CallAction } from '@meety-labs/nexus-client/core';
import { serveApp } from '../src/main/app-protocol.js';
import { Gateway } from '../src/main/gateway.js';
import { Profile, type Vault } from '../src/main/profile.js';

/** The gateway lists the routes of the client by hand. Here every method of the installed client goes
 * through it, so that a new client with a new route fails here and not as a 404 in the program. */

const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';
const server = 'https://nexus.example.com';

const actions: Record<CallAction, true> = {
  ringing: true,
  accept: true,
  decline: true,
  cancel: true,
  'hang-up': true,
};

/** How to call each method of the client. A method that is missing here fails the first test. */
const requests: Record<keyof Api, (api: Api) => Promise<unknown>> = {
  signInByEmail: (api) => api.signInByEmail(),
  requestSignInCode: (api) => api.requestSignInCode('a@example.com'),
  account: (api) => api.account(),
  showPresence: (api) => api.showPresence(false),
  requestEmail: (api) => api.requestEmail('a@example.com'),
  confirmEmail: (api) => api.confirmEmail('ABCD-EFGH'),
  withdrawEmail: (api) => api.withdrawEmail(),
  removeEmail: (api) => api.removeEmail(),
  setPicture: (api) => api.setPicture(new Blob(['x'], { type: 'image/jpeg' })),
  removePicture: (api) => api.removePicture(),
  gravatar: (api) => api.gravatar(),
  presence: (api) => api.presence(),
  createMeeting: (api) => api.createMeeting(),
  signIn: (api) => api.signIn('ABCD-EFGH', 'Desktop'),
  checkInvitation: (api) => api.checkInvitation('abc_DEF-123'),
  register: (api) => api.register('abc_DEF-123', 'ada', 'Ada', 'Desktop'),
  version: (api) => api.version(),
  build: (api) => api.build(),
  me: (api) => api.me(),
  devices: (api) => api.devices(),
  renameDevice: (api) => api.renameDevice(id, 'Desk'),
  removeDevice: (api) => api.removeDevice(id),
  signOut: (api) => api.signOut(),
  createCode: (api) => api.createCode(),
  search: (api) => api.search('ada & bea'),
  directory: (api) => api.directory(),
  addToDirectory: (api) => api.addToDirectory(id),
  removeFromDirectory: (api) => api.removeFromDirectory(id),
  settings: (api) => api.settings(),
  changeSettings: (api) => api.changeSettings({ tone: null }),
  current: (api) => api.current(),
  call: (api) => api.call(id),
  history: (api) => api.history({ missedOnly: true, before: id }),
  historySeen: (api) => api.historySeen(1),
  clearHistory: (api) => api.clearHistory(1),
  start: (api) => api.start({ userId: id, type: 'audio' } as never),
  act: (api) =>
    Promise.all((Object.keys(actions) as CallAction[]).map((action) => api.act(id, action))),
  join: (api) => api.join(id),
  events: (api) => api.events(id, new AbortController().signal),
};

const vault: Vault = {
  available: async () => false,
  encrypt: async (text) => Buffer.from(text),
  decrypt: async (data) => ({ text: data.toString(), again: false }),
};

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nexus-desktop-routes-'));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('the routes of the installed client', () => {
  it('every method is known here', () => {
    const methods = Object.getOwnPropertyNames(Api.prototype).filter((n) => n !== 'constructor');
    expect(Object.keys(requests).sort()).toEqual(methods.sort());
  });

  it.each(Object.keys(requests) as (keyof Api)[])('%s reaches the server', async (method) => {
    const profile = new Profile(join(folder, 'profile.json'), vault);
    await profile.selectServer(server);
    // Both sign in: a profile that is signed in already may not.
    if (method !== 'signIn' && method !== 'register') {
      await profile.signedIn('t'.repeat(40));
    }
    let reached = 0;
    const upstream = (async () => {
      reached++;
      return Response.json({});
    }) as unknown as typeof fetch;
    const serve = serveApp(folder, new Gateway(profile, upstream));
    const asked: string[] = [];
    const api = new Api({
      baseUrl: 'nexus-app://app',
      fetch: (async (url: string, init: RequestInit) => {
        asked.push(url);
        return serve(new Request(url, init));
      }) as typeof fetch,
    });

    // The empty answer is not what the client expects; only the way there counts.
    await requests[method](api).catch(() => undefined);
    expect(asked.length).toBeGreaterThan(0);
    expect(reached, `not let through: ${asked.join(', ')}`).toBe(asked.length);
  });
});
