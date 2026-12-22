import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pagePolicy, serveApp } from '../src/main/app-protocol.js';
import type { Gateway } from '../src/main/gateway.js';

const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';

let folder: string;
let serve: (request: Request) => Promise<Response>;
let handled: Request[];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nexus-desktop-app-'));
  await mkdir(join(folder, 'app', 'assets'), { recursive: true });
  await writeFile(join(folder, 'app', 'index.html'), '<!doctype html>');
  await writeFile(join(folder, 'app', 'assets', 'main.js'), 'export {}');
  await writeFile(join(folder, 'app', 'notes.md'), 'unknown type');
  await writeFile(join(folder, 'secret.txt'), 'outside');
  handled = [];
  const gateway = {
    handle: async (request: Request) => {
      handled.push(request);
      return new Response(null, { status: 204 });
    },
  } as unknown as Gateway;
  serve = serveApp(join(folder, 'app'), gateway);
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('the own pages', () => {
  it('serves the page with its policy', async () => {
    const response = await serve(new Request('nexus-app://app/'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toBe(pagePolicy);
    expect(await (await serve(new Request('nexus-app://app/assets/main.js'))).text()).toBe(
      'export {}',
    );
  });

  it.each([
    'nexus-app://app/../secret.txt',
    'nexus-app://app/%2e%2e/secret.txt',
    'nexus-app://app/assets/..%2f..%2fsecret.txt',
    'nexus-app://app/%E0%A4%A',
    'nexus-app://app/notes.md',
    'nexus-app://app/missing.js',
    'nexus-app://other/index.html',
  ])('nothing else: %s', async (address) => {
    expect((await serve(new Request(address))).status).toBe(404);
  });

  it('only reads files', async () => {
    expect((await serve(new Request('nexus-app://app/', { method: 'POST' }))).status).toBe(405);
  });

  it('the API goes to the gateway, but never as a page', async () => {
    expect((await serve(new Request('nexus-app://app/api/v1/me'))).status).toBe(204);
    expect(handled).toHaveLength(1);
    const navigation = new Request('nexus-app://app/api/v1/me', {
      headers: { 'Sec-Fetch-Mode': 'navigate' },
    });
    expect((await serve(navigation)).status).toBe(403);
    expect(handled).toHaveLength(1);
    // A file of a conversation is downloaded, or shown in a window of its own.
    const file = `nexus-app://app/api/v1/conversations/${id}/attachments/${id}`;
    for (const address of [file, `${file}?inline=true`]) {
      const opened = new Request(address, { headers: { 'Sec-Fetch-Mode': 'navigate' } });
      expect((await serve(opened)).status).toBe(204);
    }
    expect(handled).toHaveLength(3);
  });

  it('lets pictures, sound and video of the own origin play', () => {
    expect(pagePolicy).toContain("media-src 'self'");
    expect(pagePolicy).toContain("img-src 'self' data:");
  });
});
