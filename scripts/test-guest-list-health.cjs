'use strict';
// Run with node scripts/test-guest-list-health.cjs on Node 20 or later.
// Only synthetic guest records. The VM has no host process or real fetch.
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  assert = require('node:assert/strict'),
  crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const ts = require('node:module').createRequire(
  path.join(root, 'package.json')
)('typescript');
function compile(file) {
  const src = fs.readFileSync(path.resolve(root, file), 'utf8');
  return new vm.Script(
    ts.transpileModule(src, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText
  );
}
const json = compile('src/lib/json.ts'),
  work = compile('src/lib/public-work.ts');
const after = compile('src/app/api/guest-catalog/route.ts');
const synthetic = (code) => {
  const exports = {};
  code.runInNewContext({
    exports,
    require: (n) => {
      assert.equal(n, 'crypto');
      return crypto;
    },
  });
  return exports;
};
const deps = {
  'next/server': {
    NextResponse: {
      json: (body, opt) => ({
        body: JSON.parse(JSON.stringify(body)),
        status: opt?.status ?? 200,
        headers: new Headers(opt?.headers),
      }),
    },
  },
  '@/lib/json': synthetic(json),
  '@/lib/public-work': synthetic(work),
  '@/lib/yellow': { yellowWords: ['hidden-type'] },
  '@/lib/cc0-catalog': { cc0CatalogEnabled: () => false },
  crypto,
};
const videos = 'op=videos&source=A&categoryId=1',
  categories = 'op=categories&source=A',
  recent = 'op=recent';
const syntheticRow = (site, name = site) => ({
  vod_id: '123',
  vod_name: name,
  vod_pic: 'https://img.invalid/test.webp',
  vod_year: 2025,
  type_name: 'Drama',
  vod_play_url: 'EP 1$https://media.invalid/private.m3u8',
});
function env(code = after) {
  const state = {
    clock: 1000,
    filter: true,
    calls: 0,
    mode: {},
    sites: ['A', 'B', 'C'].map((key) => ({
      key,
      name: key,
      api: 'https://' + key + '.invalid/list',
    })),
  };
  const exports = {},
    variables = { DESKTOP_GUEST_SOURCE_KEYS: 'A,B,C', PASSWORD: true };
  const config = {
    getAvailableApiSites: async () => state.sites,
    getConfig: async () => ({
      SiteConfig: { DisableYellowFilter: !state.filter },
    }),
    API_CONFIG: { search: { headers: {} } },
  };
  const fetch = async (url, init) => {
    assert(url.hostname.endsWith('.invalid'));
    assert.equal(init.redirect, 'manual');
    state.calls++;
    const key = url.hostname[0].toUpperCase(),
      mode = state.mode[key];
    if (mode === 'offline')
      throw Object.assign(Error('simulated'), { cause: { code: 'ETIMEDOUT' } });
    if (mode === 'tls')
      throw Object.assign(Error('simulated'), {
        cause: { code: 'ERR_TLS_CERT_ALTNAME_INVALID' },
      });
    if (mode === 'unknown') throw Error('unknown');
    if (mode === 'body')
      return {
        status: 200,
        ok: true,
        text: async () => {
          throw Object.assign(Error('truncated'), { code: 'ECONNRESET' });
        },
      };
    if (typeof mode === 'number') return { status: mode, ok: false };
    if (typeof mode === 'function') return mode();
    const list =
      mode === 'empty'
        ? []
        : mode === 'hidden'
        ? [{ ...syntheticRow(key), type_name: 'hidden-type' }]
        : mode === 'oversize'
        ? Array.from({ length: 60 }, () => ({
            ...syntheticRow(key),
            vod_content: '字'.repeat(1200),
          }))
        : [syntheticRow(key, mode)];
    const payload = {
      list,
      class: [{ type_id: '1', type_name: 'Drama' }],
      pagecount: key === 'A' ? 7 : 2,
      total: key === 'A' ? 53 : list.length,
    };
    return {
      status: 200,
      ok: true,
      text: async () => (mode === 'invalid' ? '{}' : JSON.stringify(payload)),
    };
  };
  code.runInNewContext({
    exports,
    URL,
    fetch,
    AbortSignal,
    Buffer,
    Date: { now: () => state.clock },
    process: { env: variables },
    require: (n) => {
      if (n === '@/lib/config') return config;
      assert(Object.hasOwn(deps, n));
      return deps[n];
    },
  });
  return Object.assign(state, {
    variables,
    get: (query = videos, signal = new AbortController().signal) =>
      exports.GET({
        nextUrl: new URL('https://guest.invalid/?' + query),
        signal,
      }),
  });
}
function stale(r, n = 1) {
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('X-NTV-Stale-Sources'), String(n));
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
}
function fresh(r) {
  assert.equal(r.status, 200);
  assert(!r.headers.has('X-NTV-Stale-Sources'));
}
const pause = () => {
  let entered, release;
  const started = new Promise((resolve) => (entered = resolve));
  const waiting = new Promise((resolve) => (release = resolve));
  return {
    started,
    release,
    run: () => {
      entered();
      return waiting;
    },
  };
};
function ok(key) {
  return {
    status: 200,
    ok: true,
    text: async () =>
      JSON.stringify({ list: [syntheticRow(key)], pagecount: 2, total: 1 }),
  };
}
const nextTask = () => new Promise((resolve) => setImmediate(resolve));
let count = 0;
async function test(name, run) {
  await run();
  console.log('PASS', ++count, name);
}
(async () => {
  await test('candidate preserves only public metadata', async () => {
    const e = env();
    const first = await e.get();
    e.mode.A = 'offline';
    const r = await e.get();
    stale(r);
    assert.deepEqual(r.body, first.body);
    assert(!JSON.stringify(r.body).includes('media.invalid'));
    assert(!JSON.stringify(r.body).includes('private.m3u8'));
  });
  await test('categories, response body interruption and transient statuses', async () => {
    for (const x of ['body', 408, 429, 503]) {
      const e = env();
      fresh(await e.get(categories));
      e.mode.A = x;
      const r = await e.get(categories);
      stale(r);
      assert.equal(r.body.categories[0].id, '1');
    }
  });
  await test('two failures trigger short cooldown and recovery', async () => {
    const e = env();
    await e.get();
    e.mode.A = 503;
    stale(await e.get());
    stale(await e.get());
    e.mode.A = 'restored';
    stale(await e.get());
    assert.equal(e.calls, 3);
    e.clock += 15000;
    const r = await e.get();
    fresh(r);
    assert.equal(r.body.results[0].title, 'restored');
  });
  await test('expiry never slides on errors', async () => {
    const e = env();
    await e.get();
    e.clock += 1799999;
    e.mode.A = 'offline';
    stale(await e.get());
    e.clock += 1;
    assert.equal((await e.get()).status, 502);
  });
  await test('page, category, source, operation and search isolation', async () => {
    const e = env();
    await e.get();
    e.mode.A = e.mode.B = 'offline';
    for (const q of [
      videos + '&page=2',
      videos.replace('Id=1', 'Id=2'),
      videos.replace('source=A', 'source=B'),
      categories,
      'op=detail&source=A&id=123',
      'op=search&source=A&q=Fixture',
    ])
      assert.equal((await e.get(q)).status, 502);
  });
  await test('revoked, changed and re-enabled feeds cannot reuse old listings', async () => {
    const e = env();
    await e.get();
    e.variables.DESKTOP_GUEST_SOURCE_KEYS = 'B';
    assert.equal((await e.get()).status, 404);
    e.variables.DESKTOP_GUEST_SOURCE_KEYS = 'A,B';
    e.mode.A = 'offline';
    assert.equal((await e.get()).status, 502);
    e.mode.A = 'recovered';
    await e.get();
    e.sites[0].api = 'https://new.invalid/v2';
    e.mode.N = 'offline';
    assert.equal((await e.get()).status, 502);
  });
  await test('filter changes fence old metadata', async () => {
    const e = env();
    e.filter = false;
    e.mode.A = 'hidden';
    assert.equal((await e.get()).body.results.length, 1);
    e.filter = true;
    e.mode.A = 'offline';
    assert.equal((await e.get()).status, 502);
    e.mode.A = 'hidden';
    assert.equal((await e.get()).body.results.length, 0);
  });
  await test('denial, not found and invalid schema invalidate fallback', async () => {
    for (const x of [401, 403, 404, 410, 'invalid']) {
      const e = env();
      await e.get();
      e.mode.A = x;
      assert.equal((await e.get()).status, 502);
      e.mode.A = 'offline';
      assert.equal((await e.get()).status, 502);
    }
  });
  await test('intentional empty page clears old entries', async () => {
    const e = env();
    await e.get();
    e.mode.A = 'empty';
    assert.deepEqual((await e.get()).body.results, []);
    e.mode.A = 'offline';
    assert.equal((await e.get()).status, 502);
  });
  await test('only stale recent results move behind healthy peers', async () => {
    const e = env();
    fresh(await e.get(recent));
    e.mode.A = 'offline';
    const r = await e.get(recent);
    stale(r);
    assert.deepEqual(
      r.body.results.map((x) => x.source),
      ['B', 'C', 'A']
    );
    e.mode.A = 'live';
    assert.deepEqual(
      (await e.get(recent)).body.results.map((x) => x.source),
      ['A', 'B', 'C']
    );
  });
  await test('bound page count and serialized byte size', async () => {
    const e = env();
    for (let i = 1; i <= 97; i++) fresh(await e.get(videos + '&page=' + i));
    e.mode.A = 'offline';
    assert.equal((await e.get()).status, 502);
    stale(await e.get(videos + '&page=97'));
    const big = env();
    big.mode.A = 'oversize';
    fresh(await big.get());
    big.mode.A = 'offline';
    assert.equal((await big.get()).status, 502);
  });
  await test('new denial wins over a late older success', async () => {
    const e = env();
    let start, release;
    const waiter = new Promise((resolve) => (start = resolve));
    e.mode.A = () =>
      new Promise((resolve) => {
        release = resolve;
        start();
      });
    const old = e.get();
    await waiter;
    e.mode.A = 403;
    assert.equal((await e.get()).status, 502);
    release({
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ list: [syntheticRow('A')] }),
    });
    assert.equal((await old).status, 502);
    e.mode.A = 503;
    assert.equal((await e.get()).status, 502);
  });
  await test('caller abort never revives stale data', async () => {
    const e = env();
    await e.get();
    e.mode.A = 503;
    const c = new AbortController();
    c.abort();
    assert.equal((await e.get(videos, c.signal)).status, 502);
  });
  await test('manual redirects, untrusted TLS and unknown errors fail closed', async () => {
    for (const mode of [301, 302, 303, 307, 308, 'tls', 'unknown']) {
      const e = env();
      fresh(await e.get());
      e.mode.A = mode;
      assert.equal((await e.get()).status, 502);
      e.mode.A = 503;
      assert.equal((await e.get()).status, 502);
    }
  });
  await test('older denial invalidates a newer in-flight timeout', async () => {
    const e = env();
    fresh(await e.get());
    const a = pause(),
      b = pause();
    e.mode.A = a.run;
    const first = e.get();
    await a.started;
    e.mode.A = b.run;
    const second = e.get();
    await b.started;
    a.release({ status: 403, ok: false });
    assert.equal((await first).status, 502);
    b.release({ status: 503, ok: false });
    assert.equal((await second).status, 502);
    e.mode.A = 503;
    assert.equal((await e.get()).status, 502);
  });
  await test('a denial also fences another category or page of that source', async () => {
    const e = env();
    fresh(await e.get(categories));
    fresh(await e.get());
    e.mode.A = 401;
    assert.equal((await e.get(categories)).status, 502);
    e.mode.A = 'offline';
    assert.equal((await e.get()).status, 502);
  });
  await test('parallel recent query drops a stale page revoked while waiting for another source', async () => {
    const e = env();
    fresh(await e.get(recent));
    const b = pause();
    e.mode.A = 503;
    e.mode.B = b.run;
    const aggregate = e.get(recent);
    await b.started;
    await nextTask();
    e.mode.A = 403;
    assert.equal((await e.get()).status, 502);
    b.release(ok('B'));
    const r = await aggregate;
    fresh(r);
    assert.deepEqual(
      r.body.results.map((x) => x.source),
      ['B', 'C']
    );
  });
  await test('parallel recent rechecks allowlist and filter even without another request', async () => {
    for (const action of [
      (e) => (e.filter = true),
      (e) => (e.variables.DESKTOP_GUEST_SOURCE_KEYS = 'B,C'),
      (e) => (e.sites = e.sites.slice(1)),
      (e) => (e.variables.PASSWORD = false),
    ]) {
      const e = env();
      e.filter = false;
      fresh(await e.get(recent));
      const b = pause();
      e.mode.A = 503;
      e.mode.B = b.run;
      const aggregate = e.get(recent);
      await b.started;
      await nextTask();
      action(e);
      b.release(ok('B'));
      assert.equal((await aggregate).status, 502);
    }
  });
  await test('scope generation protects A to B to A changes', async () => {
    const e = env();
    fresh(await e.get(recent));
    const b = pause();
    e.mode.A = 503;
    e.mode.B = b.run;
    const aggregate = e.get(recent);
    await b.started;
    await nextTask();
    e.variables.DESKTOP_GUEST_SOURCE_KEYS = 'B';
    fresh(await e.get('op=sources'));
    e.variables.DESKTOP_GUEST_SOURCE_KEYS = 'A,B,C';
    fresh(await e.get('op=sources'));
    b.release(ok('B'));
    assert.equal((await aggregate).status, 502);
  });
  await test('stale recent ranking keeps original pagination', async () => {
    const e = env();
    const first = await e.get(recent);
    assert.equal(first.body.pageCount, 7);
    assert.equal(first.body.total, 53);
    e.mode.A = 503;
    const r = await e.get(recent);
    stale(r);
    assert.equal(r.body.results[0].source, 'B');
    assert.equal(r.body.pageCount, first.body.pageCount);
    assert.equal(r.body.total, first.body.total);
  });
  await test('stale data expiring during aggregate response is withheld', async () => {
    const e = env();
    fresh(await e.get(recent));
    const b = pause();
    e.mode.A = 503;
    e.mode.B = b.run;
    const aggregate = e.get(recent);
    await b.started;
    await nextTask();
    e.clock += 1800001;
    b.release(ok('B'));
    const r = await aggregate;
    fresh(r);
    assert.deepEqual(
      r.body.results.map((x) => x.source),
      ['B', 'C']
    );
  });
  console.log(
    'Verified',
    count,
    'isolated scenarios; no real network, storage or sessions.'
  );
})().catch((e) => {
  console.error(
    e.name,
    e.message.slice(0, 180),
    e.stack.split('\n').slice(1, 4).join('\n')
  );
  process.exitCode = 1;
});
