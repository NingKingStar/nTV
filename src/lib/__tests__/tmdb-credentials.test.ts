/** @jest-environment node */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';

import type { AdminConfig } from '@/lib/admin.types';
import { safeFetch } from '@/lib/safe-http';
import {
  clientAdminConfig,
  getTmdbKey,
  preserveTmdbKey,
} from '@/lib/tmdb-credentials';
import { tmdbRequest } from '@/lib/tmdb-request';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/safe-http', () => ({ safeFetch: jest.fn() }));

// This Jest version does not expose the host fetch globals in its Node sandbox.
Object.assign(globalThis, runInThisContext('({ AbortSignal, Response })'));
const io = jest.mocked(safeFetch);
const saved = process.env;
const key = () => randomBytes(16).toString('hex');
const site = (TMDBApiKey?: string) =>
  ({ TMDBApiKey } as AdminConfig['SiteConfig']);

beforeEach(() => {
  process.env = { NODE_ENV: 'test' };
  io.mockReset();
});

afterEach(() => {
  process.env = saved;
});

test('read-only projection, blank updates, and explicit replacement', () => {
  const stored = key();
  const original = { SiteConfig: site(stored) } as AdminConfig;
  const view = clientAdminConfig(original);
  expect(view.SiteConfig).toEqual({ TMDBConfigured: true });
  for (const empty of [undefined, '', '  ']) {
    const updated = { ...view.SiteConfig, TMDBApiKey: empty };
    preserveTmdbKey(updated, original.SiteConfig);
    expect(updated.TMDBApiKey === stored).toBe(true);
    expect(updated).not.toHaveProperty('TMDBConfigured');
  }
  const replacement = key();
  const updated = site(replacement);
  preserveTmdbKey(updated, original.SiteConfig);
  expect(updated.TMDBApiKey === replacement).toBe(true);
  expect(getTmdbKey(original.SiteConfig) === stored).toBe(true);
});

test('an unreadable or empty private mount never falls back to a stored credential', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ntv-test-'));
  const file = join(dir, 'private');
  try {
    const existing = site(key());
    const runtime = key();
    process.env.TMDB_API_KEY = runtime;
    expect(getTmdbKey(existing) === runtime).toBe(true);
    for (const invalid of [dir, 'relative', file]) {
      process.env.TMDB_API_KEY_FILE = invalid;
      expect(!getTmdbKey(existing)).toBe(true);
    }
    for (const invalid of ['  ', 'a'.repeat(4097)]) {
      writeFileSync(file, invalid, { mode: 0o600 });
      expect(!getTmdbKey(existing)).toBe(true);
    }
    for (let i = 0; i < 2; i++) {
      const rotated = key();
      writeFileSync(file, rotated + '\n');
      expect(getTmdbKey(existing) === rotated).toBe(true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mounted credentials ignore editable proxies and tolerate no redirect or echoed data', async () => {
  const marker = key();
  process.env.TMDB_API_KEY = marker;
  io.mockResolvedValueOnce(new Response(JSON.stringify({ escaped: marker })));
  const attempt = () =>
    tmdbRequest(
      '/3/search/multi',
      marker,
      'https://untrusted.invalid',
      'https://untrusted.invalid'
    );
  const rejected = { ok: false, status: 502, data: null };
  expect(await attempt()).toEqual(rejected);
  const [url, options, proxy] = io.mock.calls[0];
  expect(new URL(url).origin).toBe('https://api.themoviedb.org');
  expect(options?.redirect).toBe('error');
  expect(proxy).toBeUndefined();
  io.mockRejectedValueOnce(Error(marker));
  expect(await attempt()).toEqual(rejected);
  io.mockResolvedValueOnce(
    new Response(marker, { status: 503, statusText: marker })
  );
  expect(await attempt()).toEqual({ ...rejected, status: 503 });
});

test('cleartext reverse proxies outside loopback and paths outside v3 are rejected', async () => {
  expect(
    (await tmdbRequest('/3/test', key(), undefined, 'http://untrusted.invalid'))
      .ok
  ).toBe(false);
  expect((await tmdbRequest('//untrusted.invalid', key())).ok).toBe(false);
  expect(io).not.toHaveBeenCalled();
});
