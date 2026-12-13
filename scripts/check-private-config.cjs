/* eslint-disable @typescript-eslint/no-var-requires, no-console */
'use strict';
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const CryptoJS = require('crypto-js');
const { createClient } = require('redis');

// Only ever called with the disposable loopback Redis started by check-home-hero.
module.exports = async function checkConfig({
  req,
  post,
  headers,
  viewer,
  redis,
  legacy,
  origin,
  mode,
  clean,
  traffic,
  production,
}) {
  assert.equal(new URL(redis).hostname, '127.0.0.1');
  const db = createClient({ url: redis });
  db.on('error', () => {
    throw Error('Fixture Redis error');
  });
  await db.connect();
  const sitePath = '/api/admin/site';
  const admin = '/api/admin/config';
  const config = async () => {
    const { Config } = await (await req(admin, { headers })).json();
    assert.ok(!('TMDBApiKey' in Config.SiteConfig));
    return Config;
  };
  const dbSite = async () =>
    JSON.parse(await db.get('admin:config'))?.SiteConfig;
  try {
    const original = await config();
    assert.equal(original.SiteConfig.TMDBConfigured, mode !== '--stored');
    clean((await db.get('admin:config')) || '', 'Redis bootstrap');
    await post(sitePath, {
      ...original.SiteConfig,
      TMDBApiKey: legacy,
      TMDBReverseProxy: origin,
    });
    for (const input of [{ TMDBApiKey: '  ' }, {}, { TMDBApiKey: '' }]) {
      const { SiteConfig } = await config();
      assert.equal(SiteConfig.TMDBConfigured, true);
      await post(sitePath, { ...SiteConfig, ...input });
      assert.ok(
        (await dbSite()).TMDBApiKey === legacy,
        'Site save lost stored key'
      );
    }
    const full = await config();
    await post(admin, full);
    assert.ok(
      (await dbSite()).TMDBApiKey === legacy,
      'Full save lost stored key'
    );
    full.SiteConfig.TMDBApiKey = '';
    await post(admin, full);
    const persisted = await dbSite();
    assert.ok(
      persisted.TMDBApiKey === legacy && !('TMDBConfigured' in persisted)
    );
    const pass = randomBytes(24).toString('hex');
    const file = await post('/api/admin/data_migration/export', {
      password: pass,
    });
    const compressed = CryptoJS.AES.decrypt(await file.text(), pass).toString(
      CryptoJS.enc.Utf8
    );
    const decrypted = gunzipSync(Buffer.from(compressed, 'base64')).toString();
    clean(decrypted, 'decrypted admin export');
    assert.ok(decrypted.includes('SiteConfig'));
  } finally {
    await db.quit();
  }
  await req(admin, {}, 401);
  await req(admin, { headers: viewer }, 401);
  assert.equal(
    (await (await req('/api/server-config', { headers })).json()).WatchRoom
      .enabled,
    false
  );
  await req('/api/admin/home-hero', { headers });
  if (production) {
    for (const [route, auth] of [
      ['/login', {}],
      ['/', headers],
      ['/admin', headers],
      ['/', viewer],
    ]) {
      for (const rsc of [false, true]) {
        const response = await req(route, {
          headers: {
            ...auth,
            Accept: rsc ? 'text/x-component' : 'text/html',
            ...(rsc ? { rsc: '1' } : {}),
          },
        });
        assert.ok(
          response.headers
            .get('content-type')
            .startsWith(rsc ? 'text/x-component' : 'text/html'),
          'Expected page representation ' + route
        );
        assert.ok(
          !(await response.text()).includes('tmdbApiKey'),
          'Obsolete key field in page'
        );
      }
    }
    console.log(
      'Production HTML and RSC passed for login, signed-in home (owner/member) and admin.'
    );
  }
  if (mode !== '--no-hosts') {
    const search = '/api/tmdb/search?query=fixture-';
    await req(search + 'ok', {}, 401);
    const start = traffic.length;
    await req(search + 'ok', { headers });
    await req(search + 'failure', { headers }, 503);
    await req(search + 'echo', { headers }, 502);
    await req(search + 'redirect', { headers }, 502);
    assert.deepEqual(
      traffic.slice(start),
      [true, true, true, true],
      'Wrong runtime key or unexpected redirect'
    );
  }
  console.log(
    'Private configuration passed. No marker in responses or decrypted export. Blank, whitespace and omitted secrets preserved. Runtime precedence checked.'
  );
};
