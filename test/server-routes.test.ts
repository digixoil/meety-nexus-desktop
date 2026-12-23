import { createRequire } from 'node:module';
import { absentOnPurpose, allowed } from '../src/main/gateway/routes.js';

/** Every route of the server needs a decision here: the gateway passes it, or `absentOnPurpose`
 * says why the app does without it. A new route of the server fails until then. */

const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';
interface Description {
  paths: Record<string, Record<string, unknown>>;
}

/** The client brings the description of the server of its release. */
const description = createRequire(import.meta.url)(
  '@meety-labs/nexus-client/openapi.json',
) as Description;
const serverRoutes = Object.entries(description.paths).flatMap(([path, operations]) =>
  Object.keys(operations).map(
    (method) => `${method.toUpperCase()} ${path.slice('/api/v1'.length)}`,
  ),
);

describe('the routes of the server', () => {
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
