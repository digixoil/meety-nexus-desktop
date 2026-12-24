import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultLimits, Gateway, type GatewayLimits } from '../src/main/gateway.js';
import { Profile, type Vault } from '../src/main/profile.js';

const server = 'https://nexus.example.com';
const token = 't'.repeat(40);
const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';
const app = 'nexus-app://app/api/v1';

const vault: Vault = {
  available: async () => true,
  encrypt: async (text) => Buffer.from(text),
  decrypt: async (data) => ({ text: data.toString(), again: false }),
};

interface Sent {
  url: string;
  init: RequestInit;
}

let folder: string;
let profile: Profile;
let sent: Sent[];
let answer: (sent: Sent) => Promise<Response> | Response;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const fetcher = (async (url: string, init: RequestInit) => {
  const one = { url, init };
  sent.push(one);
  return answer(one);
}) as typeof fetch;

const gateway = (limits: Partial<GatewayLimits> = {}) =>
  new Gateway(profile, fetcher, { ...defaultLimits, ...limits });

/** The one request that went out. */
function only(): Sent {
  expect(sent).toHaveLength(1);
  return sent[0] as Sent;
}

const header = (one: Sent, name: string) => (one.init.headers as Record<string, string>)[name];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nexus-desktop-gateway-'));
  profile = new Profile(join(folder, 'profile.json'), vault);
  await profile.load();
  await profile.selectServer(server);
  sent = [];
  answer = () => json({ ok: true });
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('the gateway', () => {
  it('signs in: the token stays in the main process', async () => {
    answer = () => json({ token, device: { id } }, 201);
    const response = await gateway().handle(
      new Request(`${app}/devices`, { method: 'POST', body: '{"code":"ABCD-EFGH"}' }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ device: { id } });
    expect(profile.token).toBe(token);
    expect(only().url).toBe(`${server}/api/v1/devices`);
    expect(header(only(), 'Authorization')).toBeUndefined();
  });

  it('creates an account with an invitation like a sign-in: the token from here stays here', async () => {
    const gate = gateway();
    answer = () => json({ expiresAt: '2026-12-24T10:00:00Z', email: null });
    const check = await gate.handle(
      new Request(`${app}/invitations/check`, { method: 'POST', body: '{"code":"abc_DEF-123"}' }),
    );
    expect(check.status).toBe(200);
    answer = (one) => {
      const asked = JSON.parse(new TextDecoder().decode(one.init.body as Uint8Array)) as {
        token: string;
      };
      return json({ token: asked.token, device: { id } }, 201);
    };
    const created = await gate.handle(
      new Request(`${app}/accounts`, {
        method: 'POST',
        body: '{"code":"abc_DEF-123","loginName":"ada","displayName":"Ada","deviceName":"Desk"}',
      }),
    );
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ device: { id } });
    expect(profile.token).toMatch(/^[\w-]{43}$/);
    expect(sent.map((one) => one.url)).toEqual([
      `${server}/api/v1/invitations/check`,
      `${server}/api/v1/accounts`,
    ]);
    expect(sent.map((one) => header(one, 'Authorization'))).toEqual([undefined, undefined]);
    // Signed in now: a second account from this profile is refused here.
    const again = await gate.handle(
      new Request(`${app}/accounts`, { method: 'POST', body: '{"code":"abc_DEF-123"}' }),
    );
    expect(again.status).toBe(409);
  });

  it('tries a code again with the same token, so a lost answer costs no code', async () => {
    const signIn = (code: string) =>
      gate.handle(
        new Request(`${app}/devices`, {
          method: 'POST',
          body: JSON.stringify({ code, deviceName: 'Desk' }),
        }),
      );
    const tokenOf = (one: Sent | undefined) =>
      (JSON.parse(new TextDecoder().decode(one?.init.body as Uint8Array)) as { token: string })
        .token;
    const gate = gateway();
    answer = () => Promise.reject(new Error('lost'));
    expect((await signIn('ABCD-EFGH')).status).toBe(502);
    await signIn('ABCD-EFGH');
    await signIn('OTHE-RONE');
    expect(tokenOf(sent[0])).toMatch(/^[\w-]{43}$/);
    expect(tokenOf(sent[1])).toBe(tokenOf(sent[0]));
    expect(tokenOf(sent[2])).not.toBe(tokenOf(sent[0]));
    answer = (one) => json({ token: tokenOf(one), device: { id } }, 201);
    expect((await signIn('OTHE-RONE')).status).toBe(201);
    expect(profile.token).toBe(tokenOf(sent[3]));
  });

  it('asks for a code by e-mail without a sign-in, and never with the token', async () => {
    const ask = () =>
      gateway().handle(
        new Request(`${app}/sign-in/email`, { method: 'POST', body: '{"address":"a@b.c"}' }),
      );
    expect((await ask()).status).toBe(200);
    await profile.signedIn(token);
    expect((await ask()).status).toBe(200);
    expect(sent.map((one) => header(one, 'Authorization'))).toEqual([undefined, undefined]);
  });

  it('fetches pictures a few at a time, once each, until the sign-in ends', async () => {
    await profile.signedIn(token);
    let running = 0;
    let most = 0;
    answer = async () => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running--;
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png' } });
    };
    const gate = gateway({ pictureRequests: 2, requests: 1 });
    const picture = (version: number) =>
      gate.handle(new Request(`${app}/users/${id}/picture/v${version}`));
    const answers = await Promise.all([1, 2, 3, 4, 1].map(picture));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    expect(answers[0]?.headers.get('content-type')).toBe('image/png');
    expect((await answers[4]?.arrayBuffer())?.byteLength).toBe(3);
    expect(most).toBe(2);
    expect(sent).toHaveLength(4);
    await profile.forgetToken();
    expect((await picture(1)).status).toBe(404);
  });

  it('keeps no picture that did not come, and passes on nothing else as one', async () => {
    await profile.signedIn(token);
    const gate = gateway();
    const picture = () => gate.handle(new Request(`${app}/users/${id}/picture/v1`));
    answer = () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } });
    expect((await picture()).status).toBe(404);
    answer = () => Promise.reject(new Error('offline'));
    expect((await picture()).status).toBe(404);
    answer = () => new Response('x', { headers: { 'Content-Type': 'image/jpeg' } });
    expect((await picture()).status).toBe(200);
  });

  it('sends the own picture as it is, up to its own limit', async () => {
    await profile.signedIn(token);
    const put = (size: number) =>
      gateway({ request: 8, picture: 100 }).handle(
        new Request(`${app}/account/picture`, {
          method: 'PUT',
          headers: { 'Content-Type': 'image/jpeg' },
          body: new Uint8Array(size),
        }),
      );
    expect((await put(100)).status).toBe(200);
    expect(header(only(), 'Content-Type')).toBe('image/jpeg');
    expect((await put(101)).status).toBe(413);
  });

  it('adds the token, never follows a redirect, sends no cookies', async () => {
    await profile.signedIn(token);
    const response = await gateway().handle(new Request(`${app}/calls/${id}`));
    expect(response.status).toBe(200);
    expect(header(only(), 'Authorization')).toBe(`Bearer ${token}`);
    expect(only().init.redirect).toBe('error');
    expect(only().init.credentials).toBe('omit');
  });

  it.each([
    ['GET', '/admin'],
    ['GET', '/calls/not-an-id'],
    ['GET', '/meetings/x/join'],
    ['POST', '/me'],
    ['DELETE', '/settings'],
    ['GET', '/me/../admin'],
  ])('only routes of the client: %s %s is not found', async (method, path) => {
    await profile.signedIn(token);
    const response = await gateway().handle(new Request(`${app}${path}`, { method }));
    expect(response.status).toBe(404);
    expect(sent).toEqual([]);
  });

  it('names this program and its contract to the server, and reports a refusal as too old', async () => {
    await profile.signedIn(token);
    const tooOld = vi.fn();
    const named = new Gateway(profile, fetcher, defaultLimits, null, {
      client: 'desktop/0.2.0',
      tooOld,
    });
    answer = () => json({ type: 'urn:meety-nexus:client-too-old' }, 410);
    await named.handle(new Request(`${app}/conversations/${id}/messages`));
    expect(header(only(), 'Nexus-Client')).toBe('desktop/0.2.0 contract=0.5');
    expect(tooOld).toHaveBeenCalledOnce();
  });

  it('reads the discovery document without the token, and knows servers from before it', async () => {
    await profile.signedIn(token);
    const document = {
      format: 1,
      product: 'meety-nexus',
      server: { version: '0.5.0' },
      apis: { client: { base: '/api/v1', contract: '0.5', oldest: '0.5' } },
      clients: { web: { url: `${server}/` } },
      links: {},
    };
    answer = () => json(document);
    expect(await gateway().discovery()).toEqual(document);
    const one = only();
    expect(one.url).toBe(`${server}/.well-known/meety-nexus`);
    expect(header(one, 'Authorization')).toBeUndefined();
    expect(one.init.redirect).toBe('error');
    answer = () => new Response(null, { status: 404 });
    expect(await gateway().discovery('https://old.example.com')).toBe('absent');
    answer = () => json({ product: 'other' });
    expect(await gateway().discovery()).toBeNull();
  });

  it('without a sign-in only signing in goes out', async () => {
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(401);
    await profile.signedIn(token);
    const again = await gateway().handle(
      new Request(`${app}/devices`, { method: 'POST', body: '{}' }),
    );
    expect(again.status).toBe(409);
    expect(sent).toEqual([]);
  });

  it('without a server nothing goes out', async () => {
    await profile.forgetAll();
    expect((await gateway().handle(new Request(`${app}/me`))).status).toBe(400);
  });

  it('refuses a request that is too large', async () => {
    await profile.signedIn(token);
    const response = await gateway({ request: 8 }).handle(
      new Request(`${app}/settings`, { method: 'PATCH', body: '{"a":"0123456789"}' }),
    );
    expect(response.status).toBe(413);
    expect(sent).toEqual([]);
  });

  it('refuses an answer that is too large', async () => {
    await profile.signedIn(token);
    answer = () => json({ text: 'x'.repeat(100) });
    const response = await gateway({ answer: 50 }).handle(new Request(`${app}/me`));
    expect(response.status).toBe(502);
    expect((await response.json()).type).toBe('urn:meety-nexus:answer-too-large');
  });

  it('passes the largest page of messages that Nexus sends', async () => {
    await profile.signedIn(token);
    // Nexus keeps an answer with messages below 2 MiB; emoji are 12 bytes in JSON for 2 characters.
    const text = '\\ud83d\\ude00'.repeat(2000);
    const page = `{"messages":[${Array.from({ length: 87 }, () => `{"text":"${text}"}`).join(',')}],"complete":false}`;
    expect(page.length).toBeGreaterThan(2 * 1024 * 1024 - 30 * 1024);
    answer = () => new Response(page, { headers: { 'Content-Type': 'application/json' } });
    const response = await gateway().handle(
      new Request(`${app}/conversations/${id}/messages?limit=100`),
    );
    expect(response.status).toBe(200);
    expect((await response.text()).length).toBe(page.length);
  });

  it('limits requests at the same time', async () => {
    await profile.signedIn(token);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    answer = async () => {
      await held;
      return json({});
    };
    const limited = gateway({ requests: 1 });
    const first = limited.handle(new Request(`${app}/me`));
    const second = await limited.handle(new Request(`${app}/me`));
    expect(second.status).toBe(429);
    release();
    expect((await first).status).toBe(200);
    expect((await limited.handle(new Request(`${app}/me`))).status).toBe(200);
  });

  it('a server that does not answer in time', async () => {
    await profile.signedIn(token);
    answer = ({ init }) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    const response = await gateway({ timeout: 20 }).handle(new Request(`${app}/me`));
    expect(response.status).toBe(502);
    expect((await response.json()).type).toBe('urn:meety-nexus:unreachable');
  });

  it('forgets the token when the server no longer knows the device', async () => {
    await profile.signedIn(token);
    answer = () => json({ type: 'urn:meety-nexus:sign-in-required' }, 401);
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(401);
    expect(profile.token).toBeNull();
    expect(profile.server).toBe(server);
  });

  it('keeps the token when a proxy answers 401', async () => {
    await profile.signedIn(token);
    answer = () =>
      new Response('<html>login</html>', { status: 401, headers: { 'Content-Type': 'text/html' } });
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(502);
    expect((await response.json()).type).toBe('urn:meety-nexus:not-nexus');
    expect(profile.token).toBe(token);
  });

  it('signing out forgets the token', async () => {
    await profile.signedIn(token);
    answer = () => new Response(null, { status: 204 });
    const response = await gateway().handle(
      new Request(`${app}/devices/current`, { method: 'DELETE' }),
    );
    expect(response.status).toBe(204);
    expect(profile.token).toBeNull();
  });

  it('passes on a sensible Retry-After only', async () => {
    await profile.signedIn(token);
    answer = () => json({ type: 'urn:meety-nexus:too-many-requests' }, 429, { 'Retry-After': '7' });
    expect((await gateway().handle(new Request(`${app}/me`))).headers.get('retry-after')).toBe('7');
    answer = () =>
      json({ type: 'urn:meety-nexus:too-many-requests' }, 429, { 'Retry-After': 'soon' });
    expect(
      (await gateway().handle(new Request(`${app}/me`))).headers.get('retry-after'),
    ).toBeNull();
  });

  it('a request of an earlier sign-in gets no answer', async () => {
    await profile.signedIn(token);
    answer = async () => {
      await profile.forgetToken();
      return json({ user: 'old' });
    };
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(503);
  });

  it('tells the meetings the link that the server gave for joining', async () => {
    await profile.signedIn(token);
    const learned: unknown[] = [];
    const current: (string | null)[] = [];
    const joining = new Gateway(profile, fetcher, defaultLimits, {
      learned: (link, lifetime, call) => learned.push([link, lifetime.aborted, call]),
      created: (link) => learned.push(['created', link]),
      current: (call) => current.push(call),
      departure: 'closeOrReturn',
    });
    let asked = '';
    answer = ({ init }) => {
      asked = new TextDecoder().decode(init.body as Uint8Array);
      return json({ url: 'https://meet.example.com/r/abc' });
    };
    const response = await joining.handle(
      new Request(`${app}/calls/${id}/join`, { method: 'POST' }),
    );
    expect(await response.json()).toEqual({ url: 'https://meet.example.com/r/abc' });
    expect(learned).toEqual([['https://meet.example.com/r/abc', false, id]]);
    // Where the meeting opens decides how its page ends.
    expect(asked).toBe('{"onLeave":"closeOrReturn"}');

    // A personal link for another device is shown, never opened here.
    answer = () => json({ url: 'https://meet.example.com/r/other', expiresInSeconds: 300 });
    await joining.handle(new Request(`${app}/calls/${id}/join-elsewhere`, { method: 'POST' }));
    expect(learned).toHaveLength(1);

    // The answers about calls say which call is ready now.
    const ready = { id, state: 'ready' };
    answer = () => json({ revision: 3, settingsVersion: 1, current: ready });
    await joining.handle(new Request(`${app}/calls/current`));
    answer = () => json({ revision: 4, settingsVersion: 1, current: null, call: ready });
    await joining.handle(new Request(`${app}/calls/${id}/hang-up`, { method: 'POST' }));
    expect(current).toEqual([id, null]);
    answer = () => json({ type: 'urn:meety-nexus:call-not-ready' }, 409);
    await joining.handle(new Request(`${app}/calls/${id}/join`, { method: 'POST' }));
    expect(learned).toHaveLength(1);
    answer = () => json({ url: 'https://meet.example.com/r/new' }, 201);
    await joining.handle(new Request(`${app}/meetings`, { method: 'POST' }));
    expect(learned[1]).toEqual(['created', 'https://meet.example.com/r/new']);
  });

  it('relays a stream until the sign-in ends, and counts streams', async () => {
    await profile.signedIn(token);
    let push!: ReadableStreamDefaultController<Uint8Array>;
    answer = () =>
      new Response(
        new ReadableStream<Uint8Array>({ start: (controller) => void (push = controller) }),
        {
          headers: { 'Content-Type': 'text/event-stream' },
        },
      );
    const limited = gateway({ streams: 1, timeout: 20 });
    const response = await limited.handle(new Request(`${app}/events`));
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect((await limited.handle(new Request(`${app}/events`))).status).toBe(429);

    if (!response.body) throw new Error('no stream');
    const reader = response.body.getReader();
    push.enqueue(new TextEncoder().encode('event: sync\n\n'));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('event: sync\n\n');
    // The timeout applies until the stream begins, not to the stream itself.
    await new Promise((resolve) => setTimeout(resolve, 40));
    push.enqueue(new TextEncoder().encode('data: x\n\n'));
    expect((await reader.read()).done).toBe(false);

    await profile.forgetToken();
    await expect(reader.read()).rejects.toThrow();
    await profile.signedIn(token);
    expect((await limited.handle(new Request(`${app}/events`))).status).toBe(200);
  });

  it('an error answer on the stream route that stalls is cut off at the deadline', async () => {
    await profile.signedIn(token);
    // As fetch does: the abort of the request also ends the reading of its body.
    answer = ({ init }) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start: (controller) =>
            init.signal?.addEventListener('abort', () =>
              controller.error(new DOMException('late', 'AbortError')),
            ),
        }),
        { status: 503, headers: { 'Content-Type': 'application/problem+json' } },
      );
    const limited = gateway({ streams: 2, timeout: 20 });
    const answers = await Promise.all(
      [1, 2].map(() => limited.handle(new Request(`${app}/events`))),
    );
    expect(answers.map(({ status }) => status)).toEqual([502, 502]);
    expect(limited.openStreams).toBe(0);

    // Still signed in, and a stream that is accepted outlives the deadline.
    answer = () =>
      new Response(new ReadableStream<Uint8Array>(), {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    const response = await limited.handle(new Request(`${app}/events`));
    expect(response.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(limited.openStreams).toBe(1);
    await response.body?.cancel();
    expect(limited.openStreams).toBe(0);
  });

  it('an ended stream leaves no listener on the sign-in', async () => {
    await profile.signedIn(token);
    const added = vi.spyOn(profile.lifetime, 'addEventListener');
    const removed = vi.spyOn(profile.lifetime, 'removeEventListener');
    answer = () =>
      new Response('data: x\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    const relaying = gateway();
    for (let round = 0; round < 20; round++) {
      await (await relaying.handle(new Request(`${app}/events`))).text();
      await (await relaying.handle(new Request(`${app}/events`))).body?.cancel();
    }
    expect(relaying.openStreams).toBe(0);
    expect(added).toHaveBeenCalledTimes(40);
    expect(removed.mock.calls.map(([, listener]) => listener)).toEqual(
      added.mock.calls.map(([, listener]) => listener),
    );
  });

  it('asks for the version of the server without the token', async () => {
    await profile.signedIn(token);
    answer = () => json({ product: 'Meety Nexus', version: '0.4.2', commit: 'a21c45eacb' });
    expect(await gateway().serverVersion()).toBe('0.4.2');
    expect(only().url).toBe(`${server}/version`);
    expect(header(only(), 'Authorization')).toBeUndefined();
    expect(only().init.redirect).toBe('error');
  });

  it.each([
    ['an error', () => json({ version: '0.4.2' }, 500)],
    ['no version', () => json({})],
    ['other text', () => json({ version: 'see https://example.com' })],
    ['a page', () => new Response('<html>')],
    ['a long answer', () => json({ version: '0.4.2', more: 'x'.repeat(5000) })],
    ['nothing', () => Promise.reject(new Error('offline'))],
  ])('no version from %s', async (_, given) => {
    answer = given;
    expect(await gateway().serverVersion()).toBeNull();
  });
});

describe('files of conversations', () => {
  const files = `${app}/conversations/${id}/attachments`;
  const upload = (body: BodyInit, type = 'image/png') =>
    new Request(`${files}?name=plan.png`, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body,
      duplex: 'half',
    } as RequestInit);
  /** The server reads the whole file before it answers. */
  const reading =
    (status = 201) =>
    async ({ init }: Sent) => {
      const bytes = await new Response(init.body as ReadableStream).arrayBuffer();
      return json({ id, size: bytes.byteLength }, status);
    };
  const file = (status = 200, headers: Record<string, string> = {}) =>
    new Response(status === 416 ? null : 'file', {
      status,
      headers: { 'Content-Type': 'image/png', ...headers },
    });

  beforeEach(async () => {
    await profile.signedIn(token);
  });

  it('sends a file as it is read, with its type and the token', async () => {
    answer = reading();
    const response = await gateway({ request: 4 }).handle(upload('x'.repeat(1000)));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id, size: 1000 });
    expect(only().url).toBe(`${server}/api/v1/conversations/${id}/attachments?name=plan.png`);
    expect(header(only(), 'Content-Type')).toBe('image/png');
    expect(header(only(), 'Authorization')).toBe(`Bearer ${token}`);
    expect((only().init as { duplex?: string }).duplex).toBe('half');
  });

  it('sends a strange type as bytes; the server decides', async () => {
    answer = reading();
    await gateway().handle(upload('x', 'text/html; charset=utf-8'));
    expect(header(only(), 'Content-Type')).toBe('application/octet-stream');
  });

  it('stops a file over the limit', async () => {
    answer = reading();
    const response = await gateway({ upload: 10 }).handle(upload('x'.repeat(100)));
    expect(response.status).toBe(413);
    expect((await response.json()).type).toBe('urn:meety-nexus:request-too-large');
  });

  it('waits for the server from the end of the file', async () => {
    answer = async (one) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return reading()(one);
    };
    // The file takes longer than the deadline of other requests.
    const slow = new ReadableStream<Uint8Array>({
      async start(controller) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        controller.enqueue(new TextEncoder().encode('xy'));
        controller.close();
      },
    });
    const response = await gateway({ timeout: 20, uploadTimeout: 500 }).handle(upload(slow));
    expect(response.status).toBe(201);
  });

  it('counts files going up apart from other requests', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    answer = async (one) => {
      if (one.init.method === 'POST') await held;
      return one.init.method === 'POST' ? reading()(one) : json({});
    };
    const limited = gateway({ uploads: 1, requests: 1 });
    const first = limited.handle(upload('x'));
    expect((await limited.handle(upload('y'))).status).toBe(429);
    expect((await limited.handle(new Request(`${app}/me`))).status).toBe(200);
    release();
    expect((await first).status).toBe(201);
  });

  it('passes a file on with the headers that matter for it, under the policy for files', async () => {
    answer = () =>
      file(206, {
        'Content-Length': '4',
        'Content-Range': 'bytes 0-3/10',
        'Accept-Ranges': 'bytes',
        'Content-Disposition': "inline; filename*=UTF-8''plan.png",
        ETag: '"ab"',
        'Set-Cookie': 'a=b',
        'X-Other': '1',
      });
    const response = await gateway().handle(
      new Request(`${files}/${id}?inline=true`, {
        headers: { Range: 'bytes=0-3', 'If-Range': '"ab"', Cookie: 'c=d' },
      }),
    );
    expect(response.status).toBe(206);
    expect(await response.text()).toBe('file');
    expect(only().url).toBe(`${server}/api/v1/conversations/${id}/attachments/${id}?inline=true`);
    expect(header(only(), 'Range')).toBe('bytes=0-3');
    expect(header(only(), 'If-Range')).toBe('"ab"');
    expect(header(only(), 'Cookie')).toBeUndefined();
    expect(header(only(), 'Authorization')).toBe(`Bearer ${token}`);
    const got = Object.fromEntries(response.headers);
    expect(got).toMatchObject({
      'content-type': 'image/png',
      'content-range': 'bytes 0-3/10',
      'accept-ranges': 'bytes',
      'content-disposition': "inline; filename*=UTF-8''plan.png",
      etag: '"ab"',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    });
    expect(got['content-security-policy']).toContain('sandbox');
    expect(got['set-cookie']).toBeUndefined();
    expect(got['x-other']).toBeUndefined();
  });

  it('asks for no strange range', async () => {
    answer = () => file();
    await gateway().handle(new Request(`${files}/${id}`, { headers: { Range: 'lines=1\r\n' } }));
    expect(header(only(), 'Range')).toBeUndefined();
  });

  it('a range beyond the file, and a file that is gone', async () => {
    answer = () => file(416, { 'Content-Range': 'bytes */10' });
    const beyond = await gateway().handle(new Request(`${files}/${id}`));
    expect(beyond.status).toBe(416);
    expect(beyond.headers.get('content-range')).toBe('bytes */10');
    answer = () => json({ type: 'urn:meety-nexus:gone' }, 410);
    const gone = await gateway().handle(new Request(`${files}/${id}`));
    expect(gone.status).toBe(410);
    expect((await gone.json()).type).toBe('urn:meety-nexus:gone');
  });

  it('counts files coming down until they end', async () => {
    answer = () => file();
    const limited = gateway({ downloads: 1 });
    const first = await limited.handle(new Request(`${files}/${id}`));
    expect((await limited.handle(new Request(`${files}/${id}`))).status).toBe(429);
    await first.text();
    expect((await limited.handle(new Request(`${files}/${id}`))).status).toBe(200);
  });

  it('a file stops when the sign-in ends', async () => {
    answer = () =>
      new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) }), {
        headers: { 'Content-Type': 'video/mp4' },
      });
    const response = await gateway().handle(new Request(`${files}/${id}`));
    const reader = response.body?.getReader();
    if (!reader) throw new Error('no file');
    await reader.read();
    await profile.forgetToken();
    await expect(reader.read()).rejects.toThrow();
  });

  it.each([
    ['a file', `${files}/${id}`, 'video/mp4'],
    ['a stream', `${app}/events`, 'text/event-stream'],
  ])('%s that the window gives up ends at the server too', async (_, address, type) => {
    answer = () =>
      new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) }), {
        headers: { 'Content-Type': type },
      });
    const response = await gateway().handle(new Request(address));
    const signal = only().init.signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    await response.body?.cancel();
    expect(signal.aborted).toBe(true);
  });

  it.each([
    ['GET', `/conversations/${id}/attachments`],
    ['PUT', `/conversations/${id}/attachments/${id}`],
    ['GET', `/conversations/${id}/attachments/${id}/x`],
    ['POST', `/conversations/${id}/messages/${id}`],
  ])('only routes of the client: %s %s is not found', async (method, path) => {
    const response = await gateway().handle(new Request(`${app}${path}`, { method }));
    expect(response.status).toBe(404);
  });
});
