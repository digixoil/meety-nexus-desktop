import type { Meetings } from './meetings.js';
import type { Profile } from './profile.js';

/** The window reaches the Client API of the selected server only through here, at
 * `<app origin>/api/v1/...`. The main process adds the token, which the window never sees, and
 * lets through only the routes and sizes of the Client API. */

const namespace = 'urn:meety-nexus:';
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

/** The routes of the Client API that the communication client uses. `test/client-routes.test.ts`
 * runs every request of the installed client through them. */
const routes: Record<string, RegExp> = {
  GET: new RegExp(`^/(?:me|devices|users|directory|settings|events|calls(?:/current|/${uuid})?)$`),
  POST: new RegExp(
    `^/(?:devices(?:/codes)?|calls(?:/seen|/${uuid}/(?:ringing|accept|decline|cancel|hang-up|join))?)$`,
  ),
  PATCH: new RegExp(`^/(?:settings|devices/${uuid})$`),
  PUT: new RegExp(`^/directory/${uuid}$`),
  DELETE: new RegExp(`^/(?:devices/(?:current|${uuid})|directory/${uuid}|calls)$`),
};

export interface GatewayLimits {
  /** Bytes of a request body. */
  request: number;
  /** Bytes of an answer that is not a stream: settings can hold 200 values of 2,048 characters. */
  answer: number;
  /** Requests at the same time, streams not counted. */
  requests: number;
  streams: number;
  /** Milliseconds until the server has to answer; a stream has to begin. */
  timeout: number;
}

export const defaultLimits: GatewayLimits = {
  request: 16 * 1024,
  answer: 4 * 1024 * 1024,
  requests: 16,
  streams: 2,
  timeout: 10_000,
};

const problem = (status: number, type: string, headers: Record<string, string> = {}) =>
  Response.json({ type: namespace + type }, { status, headers });

const longestVersionAnswer = 4096;
/** Also keeps text of another program at this address out of the diagnostics. */
const versionPattern = /^\d[0-9A-Za-z.+-]{0,63}$/;

class TooLong extends Error {}

/** Reads a body of at most `limit` bytes; a longer one is cancelled and throws. */
export async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!body) {
    return new Uint8Array();
  }
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > limit) {
        throw new TooLong();
      }
      parts.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.byteLength;
  }
  return all;
}

export class Gateway {
  readonly #profile: Profile;
  readonly #fetch: typeof fetch;
  readonly #limits: GatewayLimits;
  readonly #meetings: Pick<Meetings, 'learned'> | null;
  #requests = 0;
  #streams = 0;

  constructor(
    profile: Profile,
    fetcher: typeof fetch,
    limits: GatewayLimits = defaultLimits,
    meetings: Pick<Meetings, 'learned'> | null = null,
  ) {
    this.#profile = profile;
    this.#fetch = fetcher;
    this.#limits = limits;
    this.#meetings = meetings;
  }

  /** Event streams that are open now. */
  get openStreams() {
    return this.#streams;
  }

  /** What the selected server says about its version, or `null` if it does not answer like Nexus in
   * time. Public on the server: asked without the token. */
  async serverVersion(timeout = this.#limits.timeout): Promise<string | null> {
    const { server, lifetime } = this.#profile;
    if (server === null) {
      return null;
    }
    try {
      const answer = await this.#fetch(`${server}/version`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.any([lifetime, AbortSignal.timeout(timeout)]),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
      });
      const text = new TextDecoder().decode(await readLimited(answer.body, longestVersionAnswer));
      const body: unknown = answer.ok ? JSON.parse(text) : null;
      const version = isRecord(body) ? body.version : null;
      return typeof version === 'string' && versionPattern.test(version) ? version : null;
    } catch {
      return null;
    }
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/v1'.length);
    const route = routes[request.method];
    if (!route?.test(path) || url.search.length > 1024) {
      return new Response(null, { status: 404 });
    }
    const stream = request.method === 'GET' && path === '/events';
    if (stream ? this.#streams >= this.#limits.streams : this.#requests >= this.#limits.requests) {
      return problem(429, 'too-many-requests', { 'Retry-After': '1' });
    }
    const signIn = request.method === 'POST' && path === '/devices';
    const { server, token, lifetime } = this.#profile;
    if (server === null) {
      return problem(400, 'server-required');
    }
    if (signIn ? token !== null : token === null) {
      return signIn ? problem(409, 'already-signed-in') : problem(401, 'sign-in-required');
    }

    if (stream) this.#streams++;
    else this.#requests++;
    let streaming = false;
    try {
      let body: Uint8Array<ArrayBuffer> | undefined;
      if (request.body) {
        try {
          body = await readLimited(request.body, this.#limits.request);
        } catch {
          return problem(413, 'request-too-large');
        }
      }
      // Until the answer is read; for a stream, until it begins.
      const late = new AbortController();
      const timer = setTimeout(() => late.abort(), this.#limits.timeout);
      const headers: Record<string, string> = {
        Accept: stream ? 'text/event-stream' : 'application/json, application/problem+json',
      };
      if (token !== null) headers.Authorization = `Bearer ${token}`;
      if (body) headers['Content-Type'] = 'application/json';
      let upstream: Response;
      try {
        upstream = await this.#fetch(`${server}/api/v1${path}${url.search}`, {
          method: request.method,
          headers,
          body: body ?? null,
          signal: AbortSignal.any([request.signal, lifetime, late.signal]),
          // A token never follows a redirect to another address.
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
        });
      } catch {
        clearTimeout(timer);
        return problem(502, lifetime.aborted ? 'session-changed' : 'unreachable');
      }
      if (stream) {
        clearTimeout(timer);
      }
      if (lifetime.aborted) {
        clearTimeout(timer);
        await upstream.body?.cancel().catch(() => undefined);
        return problem(503, 'session-changed');
      }

      const type = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      if (stream && upstream.ok && type === 'text/event-stream' && upstream.body) {
        streaming = true;
        return new Response(
          this.#relay(upstream.body, () => this.#streams--),
          {
            headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
          },
        );
      }

      let text = '';
      if (upstream.status !== 204) {
        try {
          text = new TextDecoder().decode(await readLimited(upstream.body, this.#limits.answer));
        } catch (error) {
          return problem(502, error instanceof TooLong ? 'answer-too-large' : 'unreachable');
        } finally {
          clearTimeout(timer);
        }
      }
      clearTimeout(timer);
      if (lifetime.aborted) {
        return problem(503, 'session-changed');
      }
      const json = type === 'application/json' || type === 'application/problem+json';
      return await this.#answer(upstream, json ? text : null, {
        signIn,
        path,
        method: request.method,
        lifetime,
      });
    } finally {
      if (stream && !streaming) this.#streams--;
      if (!stream) this.#requests--;
    }
  }

  /** The answer for the window, after what the main process learns from it. */
  async #answer(
    upstream: Response,
    text: string | null,
    {
      signIn,
      path,
      method,
      lifetime,
    }: { signIn: boolean; path: string; method: string; lifetime: AbortSignal },
  ) {
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    const retryAfter = upstream.headers.get('retry-after');
    if (retryAfter !== null && /^\d{1,10}$/.test(retryAfter)) headers['Retry-After'] = retryAfter;

    if (upstream.status === 204) {
      if (method === 'DELETE' && path === '/devices/current') {
        await this.#profile.forgetToken();
      }
      return new Response(null, { status: 204, headers });
    }
    if (text === null) {
      // Not from Nexus: a proxy, or another program at this address.
      return problem(upstream.status === 429 ? 429 : 502, 'not-nexus', headers);
    }
    let answer: unknown;
    try {
      answer = JSON.parse(text);
    } catch {
      return problem(502, 'invalid-response');
    }
    if (upstream.status === 401) {
      // Only this type means that the token is of no use any more; others come from a proxy.
      if (typeOf(answer) !== `${namespace}sign-in-required`) {
        return problem(502, 'not-nexus');
      }
      await this.#profile.forgetToken();
      return problem(401, 'sign-in-required');
    }
    if (signIn && upstream.status === 201) {
      const { token, ...rest } = isRecord(answer) ? answer : {};
      if (typeof token !== 'string') {
        return problem(502, 'sign-in-unknown');
      }
      try {
        await this.#profile.signedIn(token);
      } catch {
        return problem(502, 'sign-in-unknown');
      }
      return Response.json(rest, { status: 201, headers });
    }
    if (upstream.status === 200 && path.endsWith('/join') && isRecord(answer)) {
      // The window shows the link; the main process opens it (meetings.ts).
      this.#meetings?.learned(answer.url, lifetime);
    }
    headers['Content-Type'] = upstream.headers.get('content-type') ?? 'application/json';
    return new Response(text, { status: upstream.status, headers });
  }

  /** Passes a stream on until the window, the server or the lifetime ends it. */
  #relay(body: ReadableStream<Uint8Array>, ended: () => void) {
    const reader = body.getReader();
    const lifetime = this.#profile.lifetime;
    let open = true;
    // The sign-in outlives many streams: each takes its listener along when it ends.
    const end = () => {
      if (open) {
        open = false;
        lifetime.removeEventListener('abort', onSessionChange);
        ended();
        void reader.cancel().catch(() => undefined);
      }
    };
    let onSessionChange = () => end();
    return new ReadableStream<Uint8Array>({
      start(controller) {
        onSessionChange = () => {
          controller.error(new Error('session changed'));
          end();
        };
        lifetime.addEventListener('abort', onSessionChange);
      },
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (!open) return;
          if (done) {
            controller.close();
            end();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          if (open) controller.error(error);
          end();
        }
      },
      cancel: end,
    });
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const typeOf = (value: unknown) =>
  isRecord(value) && typeof value.type === 'string' ? value.type : undefined;
