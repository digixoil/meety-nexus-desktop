import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { absentOnPurpose, allowed } from '../src/main/gateway/routes.js';

/** Every route of the server needs a decision here: the gateway passes it, or `absentOnPurpose`
 * says why the app does without it. A new route of the server fails until then. */

const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';
/** Until the client brings the description of its server along: of the release that it is from. */
const copy = new URL('./client-openapi-0.4.8.json', import.meta.url);

interface Description {
  paths: Record<string, Record<string, unknown>>;
}

function packaged(): Description | null {
  try {
    return createRequire(import.meta.url)('@meety-labs/nexus-client/openapi.json') as Description;
  } catch {
    return null;
  }
}

const description = packaged() ?? (JSON.parse(readFileSync(copy, 'utf8')) as Description);
const serverRoutes = Object.entries(description.paths).flatMap(([path, operations]) =>
  Object.keys(operations).map(
    (method) => `${method.toUpperCase()} ${path.slice('/api/v1'.length)}`,
  ),
);

describe('the routes of the server', () => {
  it('the copy goes once the client brings the description along', () => {
    expect(packaged() !== null && existsSync(copy)).toBe(false);
  });

  it('each is passed or left out on purpose, not both', () => {
    const undecided = serverRoutes.filter((route) => {
      const [method = '', template = ''] = route.split(' ');
      const passed = allowed(method, template.replace(/\{[^}]+\}/g, id));
      return passed === route in absentOnPurpose;
    });
    expect(undecided).toEqual([]);
  });

  it('only routes of the server are left out on purpose', () => {
    expect(Object.keys(absentOnPurpose).filter((route) => !serverRoutes.includes(route))).toEqual(
      [],
    );
  });
});
