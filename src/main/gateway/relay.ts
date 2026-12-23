import { filePolicy } from '../attachments.js';

/** Streams and files for the window, passed on as they come. */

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

/** Passes a stream on until the window, the server or `lifetime` ends it; then `ended` runs once. */
export function relay(
  body: ReadableStream<Uint8Array>,
  lifetime: AbortSignal,
  ended: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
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

/** A file for the window, with the server's headers that matter for it and a policy under which
 * nothing of it runs. `handOver` gives the place of the download to the stream, which gives it
 * back when it ends. */
export function fileAnswer(
  upstream: Response,
  lifetime: AbortSignal,
  handOver: () => () => void,
): Response {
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
  const body = upstream.body ? relay(upstream.body, lifetime, handOver()) : null;
  return new Response(body, { status: upstream.status, headers });
}

/** An event stream for the window. */
export const streamAnswer = (body: ReadableStream<Uint8Array>) =>
  new Response(body, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' },
  });
