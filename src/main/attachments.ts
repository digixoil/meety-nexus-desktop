import { isAppAddress } from '../shared/bridge.js';

/** Files of conversations: the window uploads them, shows them, and downloads them through the
 * gateway, at `<app origin>/api/v1/conversations/<id>/attachments[/<file>]`. */

export const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
/** Paths below `/api/v1`. */
export const uploadPath = new RegExp(`^/conversations/${uuid}/attachments$`);
export const filePath = new RegExp(`^/conversations/${uuid}/attachments/${uuid}$`);

/** The same policy as the server's for a file that a user sent: nothing of it runs. */
export const filePolicy =
  "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'";

/** Whether an address of the window is a file of a conversation; `inline` when it is shown rather
 * than downloaded. */
export function fileAddress(address: string): { inline: boolean } | null {
  if (!isAppAddress(address)) return null;
  const url = new URL(address);
  const prefix = '/api/v1';
  if (!url.pathname.startsWith(`${prefix}/`) || !filePath.test(url.pathname.slice(prefix.length))) {
    return null;
  }
  return { inline: url.searchParams.get('inline') === 'true' };
}
