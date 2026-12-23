import { randomBytes } from 'node:crypto';
import { pictureTypes } from './pictures.js';
import { isRecord, problem } from './problems.js';
import type { Kind } from './routes.js';

/** What goes to the server: the body within its limit, and the headers that the server needs. */

/** A type as browsers send it for a file; the server decides what it takes. */
const fileType = /^[\w.+-]{1,63}\/[\w.+-]{1,63}$/;
/** Ranges that a player asks for. */
const range = /^bytes=[\d, -]{1,200}$/;

export class TooLong extends Error {}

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

/** The token for the code that was tried last. If the answer is lost, the same code and the same
 * token give the same device. Older servers choose a token themselves. */
export class SignInTokens {
  #last: { server: string; code: string; token: string } | null = null;

  /** The body of a sign-in with a token from here. What is none goes out as it is: the server
   * says what is wrong with it. */
  add(body: Uint8Array<ArrayBuffer>, server: string): Uint8Array<ArrayBuffer> {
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
    if (this.#last?.code !== code || this.#last.server !== server) {
      this.#last = { server, code, token: randomBytes(32).toString('base64url') };
    }
    return new TextEncoder().encode(JSON.stringify({ ...asked, token: this.#last.token }));
  }

  /** Signed in: the next code gets a new token. */
  clear() {
    this.#last = null;
  }
}

export interface BodyLimits {
  request: number;
  upload: number;
  picture: number;
}

export interface Body {
  body: RequestInit['body'];
  /** For a file: whether it was stopped at the limit. */
  tooLarge: () => boolean;
}

/** The body that goes to the server: a file as it is read and at most `upload` bytes, otherwise
 * read whole first. A sign-in gets the token from `tokens`. `ended` runs after the last byte of a
 * file. */
export async function requestBody(
  kind: Kind,
  request: Request,
  path: string,
  limits: BodyLimits,
  signIn: { tokens: SignInTokens; server: string } | null,
  ended: () => void,
): Promise<Body | Response> {
  if (!request.body) {
    return { body: null, tooLarge: () => false };
  }
  if (kind === 'upload') {
    const limit = limits.upload;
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
    body = await readLimited(
      request.body,
      path === '/account/picture' ? limits.picture : limits.request,
    );
  } catch {
    return problem(413, 'request-too-large');
  }
  return { body: signIn ? signIn.tokens.add(body, signIn.server) : body, tooLarge: () => false };
}

/** What the request asks the server for, and what it sends. */
export function requestHeaders(kind: Kind, request: Request, path: string, withBody: boolean) {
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
