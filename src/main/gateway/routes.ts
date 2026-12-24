import { filePath, uploadPath, uuid } from '../attachments.js';

const conversation = `conversations/${uuid}`;

/** The routes of the Client API that the communication client uses. `test/client-routes.test.ts`
 * runs every request of the installed client through them, and every route of the server's
 * description is either here or in `absentOnPurpose`. */
const routes: Record<string, RegExp> = {
  GET: new RegExp(
    `^/(?:me|devices|users(?:/${uuid}/picture/[\\w-]{1,64})?|directory|settings|events|presence|sign-in|account(?:/gravatar)?|calls(?:/current|/${uuid})?|conversations|${conversation}(?:/messages|/changes|/threads/${uuid}/replies|/attachments/${uuid})?)$`,
  ),
  POST: new RegExp(
    `^/(?:devices(?:/codes)?|accounts|invitations/check|sign-in/email|account/email(?:/confirmation)?|meetings|calls(?:/seen|/${uuid}/(?:ringing|accept|decline|cancel|hang-up|join|join-elsewhere))?|conversations|${conversation}/(?:members|messages|attachments|typing))$`,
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

/** Routes of the server, as its description names them below `/api/v1`, that the window does not
 * reach, each with the reason. A new route of the server fails a test until it is passed above or
 * named here. */
export const absentOnPurpose: Record<string, string> = {
  'GET /devices/current/notifications': 'Push notifications: the app keeps its own event stream.',
  'PUT /devices/current/notifications/{provider}':
    'Push notifications: the app keeps its own event stream.',
  'DELETE /devices/current/notifications/{provider}':
    'Push notifications: the app keeps its own event stream.',
  'POST /calls/{id}/notified': 'Push notifications: the app keeps its own event stream.',
  'GET /devices/current/news': 'Push notifications: the app keeps its own event stream.',
  'POST /calls/{id}/media-credentials':
    'For programs that connect to the media themselves; the app joins in the meeting page.',
};

/** Whether the window may send this request at all. */
export const allowed = (method: string, path: string) => routes[method]?.test(path) === true;

/** What a request is, for its limits: an event stream, a file going up or coming down, or an
 * ordinary request with an answer in JSON. */
export type Kind = 'plain' | 'stream' | 'upload' | 'download';

export const kindOf = (method: string, path: string): Kind =>
  method === 'GET' && path === '/events'
    ? 'stream'
    : method === 'POST' && uploadPath.test(path)
      ? 'upload'
      : method === 'GET' && filePath.test(path)
        ? 'download'
        : 'plain';

/** A request to join the meeting of a call on this device; the call is the first group. */
export const joinPath = new RegExp(`^/calls/(${uuid})/join$`);

/** Also without a sign-in, and never with the token. */
export const withoutSignIn = /^\/(?:sign-in(?:\/email)?|invitations\/check)$/;
/** Requests that sign in, with a code and a token from here: with a code of a user, or with an
 * invitation that creates the account. */
export const signIns = /^\/(?:devices|accounts)$/;
export const userPicture = /^\/users\/.+\/picture\//;
