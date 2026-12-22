import { Readable, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { net } from 'electron';

/** How the gateway reaches the server. `net.fetch` reads a body that is a stream whole before it
 * sends anything; a file going up is sent as it is read instead, with `net.request` in chunks. */
export const upstreamFetch = ((input: string | URL | Request, init: RequestInit = {}) => {
  const address = String(input);
  return init.body instanceof ReadableStream
    ? streamed(address, init, init.body)
    : net.fetch(address, init);
}) as typeof fetch;

/** Answers that never have a body. */
const empty = [101, 204, 205, 304];

function streamed(
  address: string,
  init: RequestInit,
  body: ReadableStream<Uint8Array>,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const { signal } = init;
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const request = net.request({
      method: init.method ?? 'POST',
      url: address,
      redirect: init.redirect === 'error' ? 'error' : 'manual',
      credentials: 'omit',
      cache: 'no-store',
      useSessionCookies: false,
    });
    request.chunkedEncoding = true;
    for (const [name, value] of Object.entries((init.headers ?? {}) as Record<string, string>)) {
      request.setHeader(name, value);
    }
    let settled = false;
    const fail = (error: unknown) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
      request.abort();
    };
    const onAbort = () => fail(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    request.on('error', fail);
    request.on('response', (answer) => {
      settled = true;
      const headers = new Headers();
      for (const [name, value] of Object.entries(answer.headers)) {
        for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
      }
      const content = empty.includes(answer.statusCode)
        ? null
        : (Readable.toWeb(answer as unknown as Readable) as ReadableStream<Uint8Array>);
      // From now on the signal ends the answer, as with fetch.
      signal?.removeEventListener('abort', onAbort);
      signal?.addEventListener('abort', () => request.abort(), { once: true });
      resolve(new Response(content, { status: answer.statusCode, headers }));
    });
    // A writable stream at run time, as the request of Node.js: written as fast as it sends.
    pipeline(
      Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
      request as unknown as Writable,
    ).catch(fail);
  });
}
