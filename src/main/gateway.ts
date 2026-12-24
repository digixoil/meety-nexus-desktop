import { contract, isDiscovery, type Discovery } from '@meety-labs/nexus-client/core';
import type { Meetings } from './meetings.js';
import type { Profile } from './profile.js';
import { Answers } from './gateway/answers.js';
import {
  readLimited,
  requestBody,
  requestHeaders,
  SignInTokens,
  TooLong,
} from './gateway/bodies.js';
import { pictureAnswer, Pictures, pictureTypes } from './gateway/pictures.js';
import { isRecord, problem } from './gateway/problems.js';
import { fileAnswer, relay, streamAnswer } from './gateway/relay.js';
import {
  allowed,
  joinPath,
  kindOf,
  signIns,
  userPicture,
  withoutSignIn,
  type Kind,
} from './gateway/routes.js';

export { readLimited } from './gateway/bodies.js';

/** The window reaches the Client API of the selected server only through here, at
 * `<app origin>/api/v1/...`. The main process adds the token, which the window never sees, and
 * lets through only the routes and sizes of the Client API. Its parts are in `gateway/`: which
 * routes pass, what goes to the server, how answers come back, and how streams and files are
 * relayed. */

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

const longestVersionAnswer = 4096;
/** The server keeps its discovery document below 16 KiB. */
const longestDiscovery = 16 * 1024;
const discoveryPath = '/.well-known/meety-nexus';
/** Also keeps text of another program at this address out of the diagnostics. */
const versionPattern = /^\d[0-9A-Za-z.+-]{0,63}$/;

export class Gateway {
  readonly #profile: Profile;
  readonly #fetch: typeof fetch;
  readonly #limits: GatewayLimits;
  readonly #pictures: Pictures;
  readonly #tokens = new SignInTokens();
  readonly #answers: Answers;
  readonly #meetings: Pick<Meetings, 'departure'> | null;
  readonly #busy: Record<Kind, number> = { plain: 0, stream: 0, upload: 0, download: 0 };
  readonly #most: Record<Kind, number>;
  readonly #client: string | null;
  readonly #tooOld: () => void;

  /** `client`: this program as `desktop/<version>`, sent as `Nexus-Client` for the server's counts.
   * `tooOld`: the server has answered `410 client-too-old`. */
  constructor(
    profile: Profile,
    fetcher: typeof fetch,
    limits: GatewayLimits = defaultLimits,
    meetings: Pick<Meetings, 'learned' | 'created' | 'current' | 'departure'> | null = null,
    {
      client = null,
      tooOld = () => undefined,
    }: { client?: string | null; tooOld?: () => void } = {},
  ) {
    this.#client = client === null ? null : `${client} contract=${contract}`;
    this.#tooOld = tooOld;
    this.#profile = profile;
    this.#fetch = fetcher;
    this.#limits = limits;
    this.#answers = new Answers(profile, meetings, this.#tokens);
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

  /** The discovery document of `server` (by default the selected one): `absent` for a server from
   * before it, `null` if the server does not answer like Nexus in time. Public: asked without the
   * token. */
  async discovery(
    server = this.#profile.server,
    timeout = this.#limits.timeout,
  ): Promise<Discovery | 'absent' | null> {
    if (server === null) {
      return null;
    }
    try {
      const answer = await this.#fetch(`${server}${discoveryPath}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.any([this.#profile.lifetime, AbortSignal.timeout(timeout)]),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
      });
      if (answer.status === 404) {
        await answer.body?.cancel().catch(() => undefined);
        return 'absent';
      }
      const text = new TextDecoder().decode(await readLimited(answer.body, longestDiscovery));
      const body: unknown = answer.ok ? JSON.parse(text) : null;
      return isDiscovery(body) ? body : null;
    } catch {
      return null;
    }
  }

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/v1'.length);
    const { method } = request;
    if (!allowed(method, path) || url.search.length > 1024) {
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
    const anybody = withoutSignIn.test(path);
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
      let sent = await requestBody(
        kind,
        request,
        path,
        this.#limits,
        signIn ? { tokens: this.#tokens, server } : null,
        () => deadline(this.#limits.uploadTimeout),
      );
      if (sent instanceof Response) {
        return sent;
      }
      if (method === 'POST' && joinPath.test(path) && this.#meetings !== null) {
        // Only the main process knows where the meeting opens, so it says how its page ends.
        const onLeave = this.#meetings.departure;
        sent = {
          body: new TextEncoder().encode(JSON.stringify({ onLeave })),
          tooLarge: () => false,
        };
      }
      if (kind !== 'upload' || !sent.body) {
        deadline(path === '/meetings' ? this.#limits.meetingTimeout : this.#limits.timeout);
      }
      const headers = requestHeaders(kind, request, path, sent.body !== null);
      if (token !== null && !anybody) headers.Authorization = `Bearer ${token}`;
      if (this.#client !== null) headers['Nexus-Client'] = this.#client;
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
      if (upstream.status === 410) {
        // Most likely `client-too-old`: the server is newer than this program. It is asked again.
        this.#tooOld();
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
        return streamAnswer(relay(upstream.body, lifetime, ended));
      }
      if (kind === 'download' && !json && [200, 206, 416].includes(upstream.status)) {
        clearTimeout(timer);
        return fileAnswer(upstream, lifetime, () => {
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
      return await this.#answers.map(upstream, json ? text : null, {
        signIn,
        path,
        method,
        lifetime,
      });
    } finally {
      clearTimeout(timer);
      if (!handedOver) this.#busy[kind]--;
    }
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
        headers: {
          Accept: pictureTypes.join(', '),
          Authorization: `Bearer ${token}`,
          ...(this.#client === null ? {} : { 'Nexus-Client': this.#client }),
        },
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
}
