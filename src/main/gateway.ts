import { randomBytes } from 'node:crypto';
import { filePath, filePolicy, uploadPath, uuid } from './attachments.js';
import type { Meetings } from './meetings.js';
import type { Profile } from './profile.js';

/** The window reaches the Client API of the selected server only through here, at
 * `<app origin>/api/v1/...`. The main process adds the token, which the window never sees, and
 * lets through only the routes and sizes of the Client API. */

const namespace = 'urn:meety-nexus:';
const conversation = `conversations/${uuid}`;

/** The routes of the Client API that the communication client uses. `test/client-routes.test.ts`
 * runs every request of the installed client through them. */
const routes: Record<string, RegExp> = {
  GET: new RegExp(
    `^/(?:me|devices|users(?:/${uuid}/picture/[\\w-]{1,64})?|directory|settings|events|presence|sign-in|account(?:/gravatar)?|calls(?:/current|/${uuid})?|conversations|${conversation}(?:/messages|/attachments/${uuid})?)$`,
  ),
  POST: new RegExp(
    `^/(?:devices(?:/codes)?|accounts|invitations/check|sign-in/email|account/email(?:/confirmation)?|meetings|calls(?:/seen|/${uuid}/(?:ringing|accept|decline|cancel|hang-up|join))?|conversations|${conversation}/(?:members|messages|attachments|typing))$`,
  ),
  PATCH: new RegExp(
    `^/(?:settings|account|devices/${uuid}|${conversation}(?:/members/${uuid}|/messages/${uuid})?)$`,
  ),
  PUT: new RegExp(
    `^/(?:directory/${uuid}|account/picture|${conversation}/(?:messages/${uuid}/reactions|cleared|read))$`,
  ),
  DELETE: new RegExp(
    `^/(?:devices/(?:current|${uuid})|directory/${uuid}|account/(?:email(?:/confirmation)?|picture)|calls|${conversation}(?:/members/${uuid}|/messages/${uuid}|/attachments/${uuid})?)$`,
  ),
};

/** What a request is, for its limits: an event stream, a file going up or coming down, or an
 * ordinary request with an answer in JSON. */
type Kind = 'plain' | 'stream' | 'upload' | 'download';

const kindOf = (method: string, path: string): Kind =>
  method === 'GET' && path === '/events'
    ? 'stream'
    : method === 'POST' && uploadPath.test(path)
      ? 'upload'
      : method === 'GET' && filePath.test(path)
        ? 'download'
        : 'plain';

/** A type as browsers send it for a file; the server decides what it takes. */
const fileType = /^[\w.+-]{1,63}\/[\w.+-]{1,63}$/;
/** Ranges that a player asks for. */
const range = /^bytes=[\d, -]{1,200}$/;
/** What of an answer with a file reaches the window; the server's policy comes along. */
const fileHeaders = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'content-disposition',
  'etag',
  'last-modified',
];

/** Also without a sign-in, and never with the token. */
const open = /^\/(?:sign-in(?:\/email)?|invitations\/check)$/;
/** Requests that sign in, with a code and a token from here: with a code of a user, or with an
 * invitation that creates the account. */
const signIns = /^\/(?:devices|accounts)$/;
const userPicture = /^\/users\/.+\/picture\//;
/** The only pictures that Nexus takes and gives. */
const pictureTypes = ['image/jpeg', 'image/png'];

export interface GatewayLimits {
  /** Bytes of a request body in JSON: a message has up to 4,000 characters. */
  request: number;
  /** Bytes of a file going up: the server has its own, smaller limit. */
  upload: number;
  /** Bytes of an own picture. */
  picture: number;
  /** Bytes of an answer that is not a stream: settings can hold 200 values of 2,048 characters. */
  answer: number;
  /** Requests at the same time, streams and files not counted. */
  requests: number;
  streams: number;
  /** Files going up and coming down at the same time: a player asks for parts of its file. */
  uploads: number;
  downloads: number;
  /** Milliseconds until the server has to answer; a stream has to begin. */
  timeout: number;
  /** The same for a new meeting: Nexus asks Meety first. */
  meetingTimeout: number;
  /** For a file going up, from the end of its bytes: the server stores it first. */
  uploadTimeout: number;
  /** Pictures of people that are kept in memory, and how many are fetched at the same time. */
  pictures: number;
  pictureRequests: number;
}

export const defaultLimits: GatewayLimits = {
  request: 64 * 1024,
  upload: 2_000_000_000,
  picture: 64 * 1024,
  answer: 4 * 1024 * 1024,
  requests: 16,
  streams: 2,
  uploads: 3,
  downloads: 8,
  timeout: 10_000,
  meetingTimeout: 25_000,
  uploadTimeout: 60_000,
  pictures: 300,
  pictureRequests: 6,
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
  readonly #meetings: Pick<Meetings, 'learned' | 'created'> | null;
  readonly #pictures: Pictures;
  /** The token for the code that was tried last. If the answer is lost, the same code and the same
   * token give the same device. Older servers choose a token themselves. */
  #signingIn: { server: string; code: string; token: string } | null = null;
  readonly #busy: Record<Kind, number> = { plain: 0, stream: 0, upload: 0, download: 0 };
  readonly #most: Record<Kind, number>;

  constructor(
    profile: Profile,
    fetcher: typeof fetch,
    limits: GatewayLimits = defaultLimits,
    meetings: Pick<Meetings, 'learned' | 'created'> | null = null,
  ) {
    this.#profile = profile;
    this.#fetch = fetcher;
    this.#limits = limits;
    this.#meetings = meetings;
    this.#pictures = new Pictures(limits.pictures, limits.pictureRequests);
    this.#most = {
      plain: limits.requests,
      stream: limits.streams,
      upload: limits.uploads,
      download: limits.downloads,
    };
  }

  /** Event streams that are open now. */
  get openStreams() {
    return this.#busy.stream;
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
    const { method } = request;
    const route = routes[method];
    if (!route?.test(path) || url.search.length > 1024) {
      return new Response(null, { status: 404 });
    }
    if (method === 'GET' && userPicture.test(path)) {
      return this.#picture(path);
    }
    const kind = kindOf(method, path);
    if (this.#busy[kind] >= this.#most[kind]) {
      return problem(429, 'too-many-requests', { 'Retry-After': '1' });
    }
    const signIn = method === 'POST' && signIns.test(path);
    const { server, token, lifetime } = this.#profile;
    if (server === null) {
      return problem(400, 'server-required');
    }
    const anybody = open.test(path);
    if (!anybody && (signIn ? token !== null : token === null)) {
      return signIn ? problem(409, 'already-signed-in') : problem(401, 'sign-in-required');
    }

    this.#busy[kind]++;
    // A stream or a file coming down gives its place back when it ends.
    let handedOver = false;
    // Until the answer is read; for a stream or a file coming down, until it begins; for a file
    // going up, from the end of its bytes.
    const late = new AbortController();
    // A stream or a file that the window gives up ends at the server too: cancelling the body
    // alone keeps the connection, and a few of them are all there are per server.
    const finished = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = (ms: number) => {
      timer = setTimeout(() => late.abort(), ms);
    };
    try {
      const sent = await this.#body(kind, request, path, server, signIn, () =>
        deadline(this.#limits.uploadTimeout),
      );
      if (sent instanceof Response) {
        return sent;
      }
      if (kind !== 'upload' || !sent.body) {
        deadline(path === '/meetings' ? this.#limits.meetingTimeout : this.#limits.timeout);
      }
      const headers = this.#headers(kind, request, path, sent.body !== null);
      if (token !== null && !anybody) headers.Authorization = `Bearer ${token}`;
      let upstream: Response;
      try {
        upstream = await this.#fetch(`${server}/api/v1${path}${url.search}`, {
          method,
          headers,
          body: sent.body,
          // A file goes up as it is read.
          ...(kind === 'upload' ? { duplex: 'half' } : {}),
          signal: AbortSignal.any([request.signal, lifetime, late.signal, finished.signal]),
          // A token never follows a redirect to another address.
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
        } as RequestInit);
      } catch {
        if (sent.tooLarge()) return problem(413, 'request-too-large');
        return problem(502, lifetime.aborted ? 'session-changed' : 'unreachable');
      }
      if (lifetime.aborted) {
        await upstream.body?.cancel().catch(() => undefined);
        return problem(503, 'session-changed');
      }

      const type = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const json = type === 'application/json' || type === 'application/problem+json';
      if (kind === 'stream' && upstream.ok && type === 'text/event-stream' && upstream.body) {
        // Only an accepted stream may last; an error answer on this route is read under the deadline too.
        clearTimeout(timer);
        handedOver = true;
        const ended = () => {
          this.#busy.stream--;
          finished.abort();
        };
        return new Response(this.#relay(upstream.body, ended), {
          headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
        });
      }
      if (kind === 'download' && !json && [200, 206, 416].includes(upstream.status)) {
        clearTimeout(timer);
        return this.#file(upstream, () => {
          handedOver = true;
          return () => {
            this.#busy.download--;
            finished.abort();
          };
        });
      }

      let content = new Uint8Array();
      if (upstream.status !== 204) {
        try {
          content = await readLimited(upstream.body, this.#limits.answer);
        } catch (error) {
          return problem(502, error instanceof TooLong ? 'answer-too-large' : 'unreachable');
        }
      }
      clearTimeout(timer);
      if (lifetime.aborted) {
        return problem(503, 'session-changed');
      }
      if (path === '/account/gravatar' && upstream.ok && type && pictureTypes.includes(type)) {
        return pictureAnswer({ type, content });
      }
      const text = new TextDecoder().decode(content);
      return await this.#answer(upstream, json ? text : null, { signIn, path, method, lifetime });
    } finally {
      clearTimeout(timer);
      if (!handedOver) this.#busy[kind]--;
    }
  }

  /** The body that goes to the server: a file as it is read and at most `upload` bytes, otherwise
   * read whole first. A sign-in gets the token from here. */
  async #body(
    kind: Kind,
    request: Request,
    path: string,
    server: string,
    signIn: boolean,
    ended: () => void,
  ): Promise<{ body: RequestInit['body']; tooLarge: () => boolean } | Response> {
    if (!request.body) {
      return { body: null, tooLarge: () => false };
    }
    if (kind === 'upload') {
      const limit = this.#limits.upload;
      let size = 0;
      let tooLarge = false;
      const body = request.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > limit) {
              tooLarge = true;
              controller.error(new TooLong());
            } else {
              controller.enqueue(chunk);
            }
          },
          flush: ended,
        }),
      );
      return { body, tooLarge: () => tooLarge };
    }
    let body: Uint8Array<ArrayBuffer>;
    try {
      const { picture, request: longest } = this.#limits;
      body = await readLimited(request.body, path === '/account/picture' ? picture : longest);
    } catch {
      return problem(413, 'request-too-large');
    }
    return { body: signIn ? this.#withToken(body, server) : body, tooLarge: () => false };
  }

  /** What the request asks the server for, and what it sends. */
  #headers(kind: Kind, request: Request, path: string, withBody: boolean) {
    const headers: Record<string, string> = {
      Accept:
        kind === 'stream'
          ? 'text/event-stream'
          : kind === 'download'
            ? '*/*'
            : path === '/account/gravatar'
              ? `${pictureTypes.join(', ')}, application/problem+json`
              : 'application/json, application/problem+json',
    };
    const sentType = request.headers.get('content-type') ?? '';
    if (withBody) {
      headers['Content-Type'] =
        kind === 'upload'
          ? fileType.test(sentType)
            ? sentType
            : 'application/octet-stream'
          : path === '/account/picture' && pictureTypes.includes(sentType)
            ? sentType
            : 'application/json';
    }
    if (kind === 'download') {
      const asked = request.headers.get('range');
      if (asked !== null && range.test(asked)) headers.Range = asked;
      const unchanged = request.headers.get('if-range');
      if (asked !== null && unchanged !== null && unchanged.length <= 200) {
        headers['If-Range'] = unchanged;
      }
    }
    return headers;
  }

  /** A file for the window, passed on as it comes, with the server's headers that matter for it and
   * a policy under which nothing of it runs. `handOver` gives the place of the download to the
   * stream, which gives it back when it ends. */
  #file(upstream: Response, handOver: () => () => void): Response {
    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': filePolicy,
      'Cross-Origin-Resource-Policy': 'same-origin',
    };
    for (const name of fileHeaders) {
      const value = upstream.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    const body = upstream.body ? this.#relay(upstream.body, handOver()) : null;
    return new Response(body, { status: upstream.status, headers });
  }

  /** The body of a sign-in with a token from here. What is none goes out as it is: the server says
   * what is wrong with it. */
  #withToken(body: Uint8Array<ArrayBuffer>, server: string): Uint8Array<ArrayBuffer> {
    let asked: unknown;
    try {
      asked = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return body;
    }
    if (!isRecord(asked) || typeof asked.code !== 'string') {
      return body;
    }
    const { code } = asked;
    if (this.#signingIn?.code !== code || this.#signingIn.server !== server) {
      this.#signingIn = { server, code, token: randomBytes(32).toString('base64url') };
    }
    return new TextEncoder().encode(JSON.stringify({ ...asked, token: this.#signingIn.token }));
  }

  /** A list asks for all its pictures at once. They are fetched a few at a time, and kept as long as
   * the sign-in: the content at an address never changes. */
  async #picture(path: string): Promise<Response> {
    const { server, token, lifetime } = this.#profile;
    if (server === null || token === null) {
      return new Response(null, { status: 404 });
    }
    const picture = await this.#pictures.get(path, lifetime, async () => {
      const answer = await this.#fetch(`${server}/api/v1${path}`, {
        headers: { Accept: pictureTypes.join(', '), Authorization: `Bearer ${token}` },
        signal: AbortSignal.any([lifetime, AbortSignal.timeout(this.#limits.timeout)]),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
      });
      const type = answer.headers.get('content-type')?.toLowerCase() ?? '';
      if (!answer.ok || !pictureTypes.includes(type)) {
        await answer.body?.cancel().catch(() => undefined);
        return null;
      }
      return { type, content: await readLimited(answer.body, this.#limits.picture) };
    });
    return picture && !lifetime.aborted
      ? pictureAnswer(picture)
      : new Response(null, { status: 404 });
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
        this.#signingIn = null;
      } catch {
        return problem(502, 'sign-in-unknown');
      }
      return Response.json(rest, { status: 201, headers });
    }
    if (upstream.status === 200 && path.endsWith('/join') && isRecord(answer)) {
      // The window shows the link; the main process opens it (meetings.ts).
      this.#meetings?.learned(answer.url, lifetime);
    }
    if (upstream.status === 201 && path === '/meetings' && isRecord(answer)) {
      this.#meetings?.created(answer.url, lifetime);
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

interface Picture {
  type: string;
  content: Uint8Array<ArrayBuffer>;
}

const pictureAnswer = ({ type, content }: Picture) =>
  new Response(content, {
    headers: {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });

/** Pictures of one sign-in, the last ones that were asked for. */
class Pictures {
  readonly #most: number;
  readonly #atOnce: number;
  #lifetime: AbortSignal | null = null;
  #kept = new Map<string, Promise<Picture | null>>();
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(most: number, atOnce: number) {
    this.#most = most;
    this.#atOnce = atOnce;
  }

  get(path: string, lifetime: AbortSignal, fetch: () => Promise<Picture | null>) {
    if (this.#lifetime !== lifetime) {
      this.#lifetime = lifetime;
      this.#kept = new Map();
    }
    const kept = this.#kept;
    const picture = kept.get(path) ?? this.#inTurn(lifetime, fetch).catch(() => null);
    kept.delete(path); // The latest at the end.
    kept.set(path, picture);
    const [oldest] = kept.keys();
    if (kept.size > this.#most && oldest !== undefined) {
      kept.delete(oldest);
    }
    void picture.then((known) => {
      if (!known && kept.get(path) === picture) kept.delete(path); // Another attempt may succeed.
    });
    return picture;
  }

  async #inTurn(lifetime: AbortSignal, fetch: () => Promise<Picture | null>) {
    if (this.#running >= this.#atOnce) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    } else {
      this.#running++;
    }
    try {
      return lifetime.aborted ? null : await fetch();
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#running--;
    }
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const typeOf = (value: unknown) =>
  isRecord(value) && typeof value.type === 'string' ? value.type : undefined;
