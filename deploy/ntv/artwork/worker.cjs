'use strict';
const fs = require('node:fs'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict'),
  dns = require('node:dns').promises;
const path = require('node:path'),
  https = require('node:https'),
  net = require('node:net'),
  sharp = require('sharp');
const api = 'api.themoviedb.org',
  images = 'image.tmdb.org';
const hashRe = /^[a-f0-9]{64}$/;
const digest = (bytes) =>
  crypto.createHash('sha256').update(bytes).digest('hex');
const invalid = new net.BlockList();
for (const x of [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/3',
]) {
  const [v, n] = x.split('/');
  invalid.addSubnet(v, +n);
}
const safe = (ip) => net.isIPv4(ip) && !invalid.check(ip);
const resolver = new dns.Resolver({ timeout: 2000, tries: 1 });
const records = async (host) =>
  (await resolver.resolve4(host)).filter(safe).slice(0, 4);
// Only official api.themoviedb.org DNS records are eligible. Every request uses verified TLS.
function get(host, ip, url, token = '', timeout = 8000) {
  assert(safe(ip));
  const isApi = host === api;
  assert(
    isApi
      ? /^\/3\/(?:configuration$|search\/(?:tv|movie)\?|(?:tv|movie)\/\d+\/(?:images|season\/\d+)\?)/.test(
          url
        )
      : host === images &&
          !token &&
          /^\/t\/p\/(?:w780|w1280)\/[a-zA-Z0-9_-]+\.(?:jpg|png|webp)$/.test(url)
  );
  const headers = {
    'User-Agent': 'nTV-R2-home-art/1.0',
    Accept: isApi ? 'application/json' : 'image/*',
  };
  if (token) {
    assert(isApi);
    headers.Authorization = 'Bearer ' + token;
  }
  const limit = (isApi ? 2 : 8) * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const req = https.get(
      {
        hostname: host,
        servername: host,
        port: 443,
        family: 4,
        agent: false,
        rejectUnauthorized: true,
        autoSelectFamily: false,
        lookup: (_, opt, cb) => cb(null, ip, 4),
        path: url,
        headers,
        signal: AbortSignal.timeout(timeout),
      },
      (res) => {
        const chunks = [];
        let n = 0;
        res.on('error', reject);
        if (
          !res.socket.authorized ||
          !(
            isApi ? /^application\/json\b/i : /^image\/(?:jpeg|webp|png)\b/i
          ).test(res.headers['content-type'] || '')
        ) {
          res.destroy();
          return reject(Error('content'));
        }
        res.on('data', (b) => {
          n += b.length;
          if (n > limit) {
            res.destroy();
            reject(Error('size'));
          } else chunks.push(b);
        });
        res.on('end', () => {
          const b = Buffer.concat(chunks);
          if (token && b.includes(Buffer.from(token)))
            return reject(Error('unexpected'));
          resolve([res.statusCode, b]);
        });
      }
    );
    req.on('error', reject);
  });
}
async function endpoint() {
  const addresses = await records(api);
  for (const ip of addresses.slice(0, 4)) {
    try {
      const [status, b] = await get(api, ip, '/3/configuration', '', 3300);
      if (status === 401 && JSON.parse(b).status_code === 7)
        return { ip, route: 'primary' };
    } catch {}
  }
  throw Error('origin unavailable');
}
let selected,
  token = '',
  halt = false;
async function metadata(url) {
  if (halt) throw Error();
  const [status, b] = await get(api, selected.ip, '/3/' + url, token);
  if ([401, 403, 418, 429].includes(status)) halt = true;
  if (status !== 200) throw Error('bad status');
  return JSON.parse(b);
}
async function auth() {
  selected = await endpoint();
  token = fs.readFileSync(0, 'utf8').trim();
  assert(/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(token) && token.length < 2048);
  assert.equal(
    (await metadata('configuration')).images.secure_base_url,
    'https://image.tmdb.org/t/p/'
  );
  return selected.route;
}

const palettes = [
  ['#081c30', '#16546b', '#82e0cc', '#ffda9a'],
  ['#230f30', '#813452', '#ffae88', '#ffda9a'],
  ['#101731', '#373c80', '#b0b3ff', '#a1ece1'],
  ['#062124', '#176356', '#b4df89', '#f5da93'],
];

const escape = (s) =>
  Array.from(s, (c) => (c.charCodeAt(0) < 32 ? ' ' : c))
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

async function letteredCover(item) {
  const seed = parseInt(
    digest(Buffer.from(item.title + item.year)).slice(0, 8),
    16
  );
  const [ink, sky, light, sun] = palettes[seed % palettes.length];
  const title = Array.from(item.title);
  const length = Math.min(
    12,
    Math.ceil(title.length / (title.length > 11 ? 2 : 1))
  );
  const lines = [
    title.slice(0, length).join(''),
    title.slice(length, 2 * length).join(''),
  ].filter(Boolean);
  if (title.length > 24) lines[1] = title.slice(12, 23).join('') + '…';
  const size = Math.min(100, Math.floor(800 / Math.max(1, length)));
  const label =
    item.kind === 'anime' ? '动漫' : item.kind === 'tv' ? '剧集' : '电影';
  const x = 850 + (seed % 220);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <defs>
      <linearGradient id="d" x2="1" y2="0.75"><stop stop-color="${ink}"/><stop offset="1" stop-color="${sky}"/></linearGradient>
      <linearGradient id="s" x2="0" y2="1"><stop stop-color="${sun}"/><stop offset="1" stop-color="${light}" stop-opacity=".08"/></linearGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#d)"/>
    <circle cx="${x}" cy="270" r="190" fill="url(#s)"/>
    ${[210, 238, 305, 380]
      .map(
        (r) =>
          `<circle cx="${x}" cy="270" r="${r}" fill="none" stroke="${light}" opacity=".22"/>`
      )
      .join('')}
    ${Array.from(
      { length: 54 },
      (_, i) =>
        `<circle cx="${(i * 179 + seed) % 1280}" cy="${
          (i * i * 37 + seed) % 460
        }" r="${1 + (i % 3) / 2}" fill="white" opacity=".55"/>`
    ).join('')}
    <path d="M0 545 Q350 310 710 475 T1280 255 V720 H0Z" fill="${light}" opacity=".21"/>
    <path d="M0 560 Q420 480 720 535 T1280 380 V720 H0Z" fill="${ink}" opacity=".82"/>
    <path d="M0 590 Q650 720 1280 458 V720 H0Z" fill="${ink}"/>
    <g font-family="Microsoft YaHei, Noto Sans CJK SC, WenQuanYi Zen Hei, sans-serif">
      <path d="M96 148 H150" stroke="${light}" stroke-width="4"/>
      <text x="172" y="158" font-size="30" letter-spacing="5" fill="${light}">${escape(
    item.year || ''
  )}  /  ${label}</text>
      ${lines
        .map(
          (line, i) =>
            `<text x="90" y="${
              lines.length === 1 ? 344 : 283 + i * (size + 22)
            }" fill="#fffaf1" font-size="${size}" font-weight="700">${escape(
              line
            )}</text>`
        )
        .join('')}
    </g>
  </svg>`;
  return digest(await sharp(Buffer.from(svg)).webp().toBuffer());
}

const normalize = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const safeFile = (f) =>
  typeof f === 'string' && /^\/[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(f);
const validItem = (item) =>
  !!item &&
  typeof item.title === 'string' &&
  item.title.length <= 160 &&
  item.title.trim() &&
  !/[\x00-\x1f]|https?:\/\/|@/i.test(item.title) &&
  /^(?:19|20)\d{2}$/.test(String(item.year)) &&
  ['tv', 'movie', 'anime'].includes(item.kind);
const key = (i) =>
  digest(JSON.stringify([normalize(i.title), String(i.year), i.kind]));
const same = (t, v) => typeof t === 'string' && normalize(t) === normalize(v);
async function search(kind, title, year) {
  const q = new URLSearchParams({
    query: title,
    language: 'zh-CN',
    include_adult: 'false',
  });
  if (year) q.set(kind === 'tv' ? 'first_air_date_year' : 'year', String(year));
  const res = await metadata('search/' + kind + '?' + q);
  if (!Array.isArray(res.results) || res.total_pages > 1)
    throw Error('incomplete result');
  return res.results.filter(
    (e) =>
      e &&
      !e.adult &&
      Number.isSafeInteger(e.id) &&
      e.id > 0 &&
      same(kind === 'tv' ? e.name : e.title, title) &&
      (!year ||
        String(kind === 'tv' ? e.first_air_date : e.release_date).startsWith(
          year + '-'
        ))
  );
}
async function findArt(item) {
  const { kind, title, year } = item;
  const matches = [];
  for (const type of kind === 'anime' ? ['tv', 'movie'] : [kind]) {
    for (const r of await search(type, title, year)) matches.push({ type, r });
  }
  if (matches.length === 0 && kind !== 'movie') {
    const m = normalize(title).match(
      /^(.+?)(?:第([一二三四五六七八九十]|[1-9][0-9]?)季|([2-9]))$/
    );
    if (!m) return;
    const season =
      Number(m[2] || m[3]) || '零一二三四五六七八九十'.indexOf(m[2]);
    if (!season || season < 1) return;
    const shows = await search('tv', m[1]);
    if (shows.length !== 1) return;
    const id = shows[0].id,
      data = await metadata(
        'tv/' + id + '/season/' + season + '?language=zh-CN'
      );
    if (
      data.season_number === season &&
      String(data.air_date).startsWith(year + '-') &&
      safeFile(data.poster_path)
    )
      return { id, type: 'tv', season, file: data.poster_path, fit: 'poster' };
    return;
  }
  if (matches.length !== 1) return;
  const { type, r } = matches[0];
  const data = await metadata(
    type + '/' + r.id + '/images?include_image_language=zh,null'
  );
  if (data.id !== r.id) return;
  const pick = (list, language) =>
    Array.isArray(list) &&
    list
      .filter(
        (v) =>
          v.iso_639_1 === language &&
          safeFile(v.file_path) &&
          v.width > 0 &&
          v.height > 0 &&
          v.width * v.height <= 32000000
      )
      .sort((a, b) => b.width - a.width)[0]?.file_path;
  for (const [file, fit] of [
    [pick(data.backdrops, 'zh'), 'backdrop'],
    [pick(data.posters, 'zh'), 'poster'],
    [pick(data.backdrops, null), 'backdrop'],
    [r.backdrop_path, 'backdrop'],
    [r.poster_path, 'poster'],
  ])
    if (safeFile(file)) return { id: r.id, type, file, fit };
}
async function download(art) {
  const isPoster = art.fit === 'poster';
  const [addr] = await records(images);
  const [status, b] = await get(
    images,
    addr,
    '/t/p/' + (isPoster ? 'w780' : 'w1280') + art.file,
    '',
    13000
  );
  assert.equal(status, 200);
  const img = sharp(b, { limitInputPixels: 32000000, failOn: 'error' });
  const m = await img.metadata();
  assert(['jpeg', 'png', 'webp'].includes(m.format));
  assert.equal(m.height > m.width, isPoster);
  assert(m.height >= 160 && m.width >= 160);
  const content = await img
    .rotate()
    .resize(
      isPoster
        ? { width: 720, height: 1280, fit: 'inside' }
        : { width: 1280, height: 720 }
    )
    .webp()
    .toBuffer();
  await validate(content, art.fit);
  return content;
}
async function validate(b, fit) {
  assert(
    ['poster', 'backdrop'].includes(fit) &&
      b.length >= 128 &&
      b.length < 8388608
  );
  const img = sharp(b, { limitInputPixels: 32000000, failOn: 'error' });
  const m = await img.metadata();
  assert.equal(m.format, 'webp');
  assert.equal(m.height > m.width, fit === 'poster');
  assert((await img.raw().toBuffer()).length >= m.width * m.height * 3);
}

const home = process.env.NTV_ART_SANDBOX || '/sandbox',
  cache = process.env.NTV_ART_CACHE || '/cache',
  chart = path.join(home, 'chart.json');
const prefix = '/api/home-hero/image/';

const mode = process.argv[2];
function bytes(file, limit = 8388608) {
  const info = fs.lstatSync(file);
  assert(info.isFile() && info.size > 0 && info.size <= limit);
  return fs.readFileSync(file);
}
function persist(file, data, guard = () => true) {
  const folder = path.dirname(file);
  const tmp = folder + '/.r2-art-' + crypto.randomUUID();
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    assert.equal(digest(bytes(tmp)), digest(data));
    assert(guard());
    fs.renameSync(tmp, file);
    if (process.platform !== 'win32') {
      const dir = fs.openSync(folder, 'r');
      try {
        fs.fsyncSync(dir);
      } finally {
        fs.closeSync(dir);
      }
    }
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
const currentId = (item) =>
  typeof item.cover_url === 'string' &&
  item.cover_url.startsWith(prefix) &&
  hashRe.test(item.cover_url.slice(prefix.length))
    ? item.cover_url.slice(prefix.length)
    : null;
const cachedRecord = (k) => cache + '/' + k + '.json';
const record = (k, r) => persist(cachedRecord(k), JSON.stringify(r));
function remember(k, b, fit, extra = {}) {
  const id = digest(b);
  const file = cache + '/' + id + '.webp';
  if (!fs.existsSync(file) || digest(bytes(file)) !== id) persist(file, b);
  record(k, { id, fit, ...extra });
  return { id, fit };
}
async function cached(k) {
  if (!fs.existsSync(cachedRecord(k))) return null;
  const r = JSON.parse(bytes(cachedRecord(k), 2048));
  if (!r.id) return r.retryAfter > Date.now() ? { defer: true } : null;
  assert(hashRe.test(r.id));
  const b = bytes(cache + '/' + r.id + '.webp');
  assert.equal(digest(b), r.id);
  await validate(b, r.fit);
  return r;
}
async function applyOne(item, r, oldId) {
  const file = home + '/' + r.id;
  const data = bytes(cache + '/' + r.id + '.webp');
  assert.equal(digest(data), r.id);
  await validate(data, r.fit);
  assert.equal(oldId, currentId(item));
  if (mode === 'apply') {
    if (!fs.existsSync(file)) persist(file, data);
    assert.equal(digest(bytes(file)), r.id);
  }
  item.cover_url = prefix + r.id;
  item.image_fit = r.fit;
}
function entries(state) {
  return [...state.published, ...state.preview.map((row) => row.item)];
}
function strip(state) {
  const copy = structuredClone(state);
  for (const item of entries(copy)) {
    delete item.cover_url;
    delete item.image_fit;
  }
  return JSON.stringify(copy);
}
function commit(old, next) {
  const oldState = JSON.parse(old);
  assert.equal(strip(oldState), strip(next));
  const data = Buffer.from(JSON.stringify(next));
  if (mode !== 'apply') return;
  const saved = home + '/chart-before-' + digest(old) + '.json';
  const check = () => digest(bytes(chart)) === digest(old);
  assert(check());
  if (!fs.existsSync(saved)) persist(saved, old);
  assert.equal(digest(bytes(saved)), digest(old));
  persist(chart, data, check);
  assert.equal(digest(bytes(chart)), digest(data));
}
async function run() {
  process.umask(0o077);
  assert(['apply', 'audit'].includes(mode));
  assert(
    path.isAbsolute(home) &&
      path.isAbsolute(cache) &&
      fs.realpathSync(home) !== fs.realpathSync(cache)
  );
  assert(
    fs.existsSync(path.join(home, '.ntv-art-sandbox')),
    'Use a marked, disposable chart copy'
  );
  const old = bytes(chart);
  const s = JSON.parse(old);
  assert(
    !s.catalog &&
      Array.isArray(s.published) &&
      s.published.length <= 6 &&
      Array.isArray(s.preview) &&
      s.preview.length <= 24
  );
  const report = {
    mode,
    day: s.day,
    published: s.published.length,
    preview: s.preview.length,
    hits: 0,
    matched: 0,
    uncertain: 0,
    errors: 0,
    untouched: 0,
    liveUpdates: 0,
    candidateUpdates: 0,
  };
  const unique = new Map();
  for (const item of entries(s)) {
    if (!validItem(item) || !currentId(item)) continue;
    const k = key(item);
    if (!unique.has(k)) unique.set(k, []);
    unique.get(k).push(item);
  }

  let budget = 12,
    tried = false;
  for (const [k, items] of unique) {
    try {
      const i = items[0],
        prior = currentId(i);
      const known = await cached(k);
      if (
        known?.id &&
        items.every(
          (it) => currentId(it) === known.id && it.image_fit === known.fit
        )
      ) {
        assert.equal(digest(bytes(home + '/' + known.id)), known.id);
        report.hits++;
        continue;
      }
      if (known?.defer) {
        report.uncertain++;
        continue;
      }
      if (
        items.some(
          (x) => x.image_fit !== 'backdrop' || currentId(x) !== prior
        ) ||
        prior !== (await letteredCover(i))
      ) {
        report.untouched++;
        continue;
      }
      let art = known;
      if (!art) {
        if (mode === 'audit' || halt || budget-- <= 0) {
          report.uncertain++;
          continue;
        }
        if (!tried) {
          tried = true;
          try {
            report.route = await auth();
          } catch {
            halt = true;
            throw Error('metadata unavailable');
          }
        }
        const m = await findArt(i);
        if (!m) {
          record(k, { retryAfter: Date.now() + 3 * 86400000 });
          report.uncertain++;
          continue;
        }
        const data = await download(m);
        art = remember(k, data, m.fit, {
          tmdbId: m.id,
          type: m.type,
          season: m.season || null,
        });
        report.matched++;
      } else report.hits++;
      const next = items.map((x) => ({ ...x }));
      for (const x of next) await applyOne(x, art, prior);
      items.forEach((x, index) => {
        x.image_fit = next[index].image_fit;
        x.cover_url = next[index].cover_url;
        if (s.published.includes(x)) report.liveUpdates++;
        else report.candidateUpdates++;
      });
    } catch {
      report.errors++;
    }
  }
  const changed = report.liveUpdates + report.candidateUpdates;
  if (changed && (mode === 'apply' || !report.errors)) commit(old, s);
  if (mode !== 'apply' || !changed)
    assert.equal(digest(bytes(chart)), digest(old));
  if (mode === 'audit') {
    const live = new Set(s.published.map(key));
    const decisions = [];
    for (const { item } of s.preview) {
      if (live.has(key(item))) continue;
      const found = await cached(key(item));
      decisions.push(
        found?.id
          ? [found.tmdbId, found.type, found.season || 0, found.fit]
          : null
      );
    }
    console.log('NTV decisions ' + JSON.stringify(decisions));
  }
  report.entries = fs
    .readdirSync(cache)
    .filter((f) => /^[0-9a-f]{64}\.webp$/.test(f)).length;
  console.log('NTV ' + JSON.stringify(report));
  if (report.errors) process.exitCode = mode === 'apply' && changed ? 3 : 2;
}
if (require.main === module)
  run().catch((e) => {
    console.error(
      'NTV operation halted',
      e.name,
      Number.isSafeInteger(e.errno) ? e.errno : 0
    );
    process.exitCode = 1;
  });

module.exports = { letteredCover, key, digest };
