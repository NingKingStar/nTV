#!/usr/bin/env node

/* eslint-disable no-console,@typescript-eslint/no-var-requires */
const http = require('http');
const path = require('path');

// 调用 generate-manifest.js 生成 manifest.json
function generateManifest() {
  console.log('Generating manifest.json for Docker deployment...');

  try {
    const generateManifestScript = path.join(
      __dirname,
      'scripts',
      'generate-manifest.js'
    );
    require(generateManifestScript);
  } catch (error) {
    console.error('❌ Error calling generate-manifest.js:', error);
    throw error;
  }
}

generateManifest();

// 内置定时任务的口令：不再提供任何默认值。
// 未设置 CRON_PASSWORD 时，本进程的每小时定时任务直接停用（/api/cron/<password>
// 在未配置时同样会拒绝请求），避免用可猜测的固定口令暴露定时任务接口。
const cronPassword = (process.env.CRON_PASSWORD || '').trim();

// 直接在当前进程中启动 standalone Server（`server.js`）
require('./server.js');

// Probe the same listener as server.js. Do not send cron credentials to a public hostname.
const bind = process.env.NTV_BIND_ADDRESS || '0.0.0.0';
const localHost =
  bind === '0.0.0.0' ? '127.0.0.1' : bind === '::' ? '::1' : bind;
const authority = localHost.includes(':') ? '[' + localHost + ']' : localHost;
const origin = 'http://' + authority + ':' + (process.env.PORT || 3000);

function waitForServer() {
  // Next may still be preparing its routes on a cold start. Never overlap probes
  // or register two jobs if timeout, response and error notifications race.
  let settled = false;
  const finish = (ready) => {
    if (settled) return;
    settled = true;
    if (!ready) {
      setTimeout(waitForServer, 1000);
      return;
    }
    if (!cronPassword) {
      console.warn('[cron] CRON_PASSWORD 未设置，内置每小时任务已停用。');
      return;
    }
    setTimeout(executeCronJob, 3000);
    setInterval(executeCronJob, 60 * 60 * 1000);
  };
  const req = http.get(origin + '/login', (res) => {
    res.once('error', () => finish(false));
    res.once('end', () =>
      finish(res.statusCode >= 200 && res.statusCode < 300)
    );
    res.resume();
  });
  req.once('error', () => finish(false));
  req.setTimeout(2000, () => {
    finish(false);
    req.destroy();
  });
}

setTimeout(waitForServer, 1000);

function executeCronJob() {
  const url = origin + '/api/cron/' + encodeURIComponent(cronPassword);
  const req = http.get(url, (res) => {
    res.once('error', () => console.error('[cron] Response interrupted'));
    res.once('end', () => {
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      if (ok) console.log('[cron] Completed', res.statusCode);
      else console.error('[cron] Failed', res.statusCode);
    });
    res.resume();
  });
  req.once('error', () => console.error('[cron] Internal request failed'));
  req.setTimeout(30000, () => req.destroy());
}
