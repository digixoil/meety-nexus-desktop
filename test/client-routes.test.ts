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

/** How to call each method of the client. A method that is missing here fails the first test.
 * `get` loads an address as the window does, for a method that only names one. */
const requests: Record<
  keyof Api,
  (api: Api, get: (url: string) => Promise<unknown>) => Promise<unknown>
> = {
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
  notifyMessages: (api) => api.notifyMessages(false),
  removePhotoLocation: (api) => api.removePhotoLocation(true),
  presence: (api) => api.presence(),
  createMeeting: (api) => api.createMeeting(),
  signIn: (api) => api.signIn('ABCD-EFGH', 'Desktop'),
  checkInvitation: (api) => api.checkInvitation('abc_DEF-123'),
  register: (api) => api.register('abc_DEF-123', 'ada', 'Ada', 'Desktop'),
  version: (api) => api.version(),
  discovery: (api) => api.discovery(),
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
  joinElsewhere: (api) => api.joinElsewhere(id),
  events: (api) => api.events(id, new AbortController().signal),
  conversations: (api) => api.conversations('next-page'),
  conversation: (api) => api.conversation(id),
  openDirect: (api) => api.openDirect(id),
  createGroup: (api) => api.createGroup('Team', [id], 'all' as never),
  changeConversation: (api) => api.changeConversation(id, { name: 'Team' }),
  addMembers: (api) => api.addMembers(id, [id]),
  setRole: (api) => api.setRole(id, id, 'owner' as never),
  removeMember: (api) => api.removeMember(id, id),
  messages: (api) => Promise.all([api.messages(id), api.messages(id, { before: 10, limit: 5 })]),
  replies: (api) => Promise.all([api.replies(id, id), api.replies(id, id, { before: 10 })]),
  changes: (api) => api.changes(id, '57.0', 20),
  sendMessage: (api) => api.sendMessage(id, id, 'Hello', id, undefined, [id]),
  editMessage: (api) => api.editMessage(id, id, 3, 'Hello', [id]),
  react: (api) => api.react(id, id, '👍', true),
  deleteMessage: (api) => api.deleteMessage(id, id),
  uploadAttachment: (api) =>
    api.uploadAttachment(id, new Blob(['picture'], { type: 'image/png' }), 'plan & notes.png'),
  removeAttachment: (api) => api.removeAttachment(id, id),
  attachmentUrl: (api, get) =>
    Promise.all([get(api.attachmentUrl(id, id)), get(api.attachmentUrl(id, id, true))]),
  typing: (api) => api.typing(id, id),
  deleteConversation: (api) => api.deleteConversation(id),
  clearConversation: (api) => api.clearConversation(id, 3),
  markRead: (api) => api.markRead(id, 3),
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
    const load = (async (url: string, init?: RequestInit) => {
      asked.push(url);
      return serve(new Request(url, init));
    }) as typeof fetch;
    const api = new Api({ baseUrl: 'nexus-app://app', fetch: load });

    // The empty answer is not what the client expects; only the way there counts.
    await requests[method](api, (url) => load(url)).catch(() => undefined);
    expect(asked.length).toBeGreaterThan(0);
    expect(reached, `not let through: ${asked.join(', ')}`).toBe(asked.length);
  });
});
