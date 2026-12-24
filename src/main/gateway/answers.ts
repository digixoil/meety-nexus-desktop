import type { Meetings } from '../meetings.js';
import type { Profile } from '../profile.js';
import type { SignInTokens } from './bodies.js';
import { isRecord, namespace, problem, typeOf } from './problems.js';
import { joinPath } from './routes.js';

/** An answer of the server in JSON for the window, after what the main process learns from it: a
 * token, a sign-out, the link of a meeting. */
export class Answers {
  readonly #profile: Profile;
  readonly #meetings: Pick<Meetings, 'learned' | 'created' | 'current'> | null;
  readonly #tokens: SignInTokens;

  constructor(
    profile: Profile,
    meetings: Pick<Meetings, 'learned' | 'created' | 'current'> | null,
    tokens: SignInTokens,
  ) {
    this.#profile = profile;
    this.#meetings = meetings;
    this.#tokens = tokens;
  }

  /** `text` is `null` when the answer was not JSON. */
  async map(
    upstream: Response,
    text: string | null,
    {
      signIn,
      path,
      method,
      lifetime,
    }: { signIn: boolean; path: string; method: string; lifetime: AbortSignal },
  ): Promise<Response> {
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
        this.#tokens.clear();
      } catch {
        return problem(502, 'sign-in-unknown');
      }
      return Response.json(rest, { status: 201, headers });
    }
    const call = joinPath.exec(path)?.[1];
    if (upstream.status === 200 && call !== undefined && isRecord(answer)) {
      // The window shows the link; the main process opens it (meetings.ts).
      this.#meetings?.learned(answer.url, lifetime, call);
    }
    // What is true now, with the answers about calls: a meeting of another call is over.
    if (
      path.startsWith('/calls') &&
      isRecord(answer) &&
      'current' in answer &&
      typeof answer.revision === 'number'
    ) {
      const { current, revision } = answer;
      this.#meetings?.current(
        isRecord(current) && current.state === 'ready' && typeof current.id === 'string'
          ? current.id
          : null,
        revision,
        lifetime,
      );
    }
    if (upstream.status === 201 && path === '/meetings' && isRecord(answer)) {
      this.#meetings?.created(answer.url, lifetime);
    }
    headers['Content-Type'] = upstream.headers.get('content-type') ?? 'application/json';
    return new Response(text, { status: upstream.status, headers });
  }
}
