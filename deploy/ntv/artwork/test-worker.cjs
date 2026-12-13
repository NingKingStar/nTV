'use strict';
const { letteredCover, key, digest } = require('./worker.cjs');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process'),
  sharp = require('sharp');
async function check() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ntv-hero-test-'));
  try {
    const home = path.join(scratch, 'copy'),
      cache = path.join(scratch, 'cache');
    fs.mkdirSync(home);
    fs.mkdirSync(cache);
    const chart = path.join(home, 'chart.json');
    const rows = [];
    for (const [n, title] of ['One', 'Two', 'Three'].entries()) {
      const item = {
        title,
        year: '2025',
        kind: 'movie',
        image_fit: 'backdrop',
      };
      item.cover_url = '/api/home-hero/image/' + (await letteredCover(item));
      const b = await sharp({
        create: {
          width: 640,
          height: 360,
          channels: 3,
          background: ['red', 'blue', 'green'][n],
        },
      })
        .webp()
        .toBuffer();
      const id = digest(b);
      fs.writeFileSync(path.join(cache, id + '.webp'), n === 1 ? 'broken' : b);
      fs.writeFileSync(
        path.join(cache, key(item) + '.json'),
        JSON.stringify({ id, fit: 'backdrop' })
      );
      if (n === 2) item.cover_url = '/api/home-hero/image/' + digest('manual');
      rows.push(item);
    }
    const state = {
      day: '2025-06-10',
      published: rows,
      preview: rows.map((item) => ({ item })),
    };
    fs.writeFileSync(chart, JSON.stringify(state));
    const before = fs.readFileSync(chart);
    const run = (mode) =>
      spawnSync(process.execPath, [path.join(__dirname, 'worker.cjs'), mode], {
        encoding: 'utf8',
        timeout: 15000,
        env: { ...process.env, NTV_ART_SANDBOX: home, NTV_ART_CACHE: cache },
        input: '',
      });
    assert.equal(run('apply').status, 1);
    assert.deepEqual(fs.readFileSync(chart), before);
    fs.writeFileSync(path.join(home, '.ntv-art-sandbox'), '');
    const result = run('apply');
    assert.equal(result.status, 3, result.stderr);
    const bytes = fs.readFileSync(chart),
      after = JSON.parse(bytes);
    assert.notEqual(after.published[0].cover_url, rows[0].cover_url);
    assert.deepEqual(after.published.slice(1), rows.slice(1));
    assert.deepEqual(
      after.published,
      after.preview.map((r) => r.item)
    );
    assert.equal(run('apply').status, 2);
    assert.deepEqual(fs.readFileSync(chart), bytes);
    console.log(
      'Artwork sandbox, partial failure, manual cover and repeat run passed.'
    );
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
