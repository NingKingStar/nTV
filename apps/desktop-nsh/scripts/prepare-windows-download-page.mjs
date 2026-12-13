// Build the two download links from the same authenticated Windows release.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, writeFileSync, createReadStream } from 'node:fs';
import { basename, join } from 'node:path';
import { strict as assert } from 'node:assert';

const [feed, zip, output] = process.argv.slice(2);
assert(feed && zip && output, 'Expected FEED_DIR PORTABLE_ZIP OUTPUT_HTML');
const key = new URL('../keys/windows-update-public.txt', import.meta.url);
const pub = createPublicKey({
  key: Buffer.concat([
    Buffer.from('302a300506032b6570032100', 'hex'),
    Buffer.from(readFileSync(key, 'utf8').trim(), 'base64'),
  ]),
  type: 'spki',
  format: 'der',
});
const raw = readFileSync(join(feed, 'latest.json'));
const signature = readFileSync(join(feed, 'latest.json.sig'), 'utf8').trim();
assert(verify(null, Buffer.concat([Buffer.from('nsh-updater-manifest\0'), raw]),
  pub, Buffer.from(signature, 'base64')), 'Invalid channel signature');
const { id, version, platforms } = JSON.parse(raw);
assert.equal(id, 'org.moontvplus.desktop-nsh.appearance-trial');
assert.match(version, /^\d{1,6}\.\d{1,6}\.\d{1,6}$/);
const { url, size, sha256 } = platforms['windows-x86_64'];
const filename = `MoonTVPlus-${version}-Windows-x64-portable.zip`;
assert.equal(basename(zip), filename);
const asset = `releases/download/windows-nsh-v${version}/${filename}`;
assert.equal(url, `https://github.com/NingKingStar/MoonTVPlus/${asset}`);
const hash = createHash('sha256');
let bytes = 0;
for await (const b of createReadStream(zip)) {
  bytes += b.length;
  hash.update(b);
}
assert.equal(size, bytes);
assert.equal(sha256, hash.digest('hex'));
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>下载 nTV ${version} · Windows</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#f7f7fc;background:#11121b;font:16px/1.7 system-ui,"Microsoft YaHei",sans-serif}
main{max-width:700px;padding:clamp(40px,10vh,110px) 24px 48px;margin:auto}
header{display:flex;align-items:center;gap:12px;color:#b9bcd2;font-size:14px}
strong{color:#fff;font-size:22px;letter-spacing:-1px}header span{border-left:1px solid #494a5f;padding-left:12px}
h1{font-size:clamp(28px,6vw,44px);line-height:1.25;margin:34px 0 8px;letter-spacing:-.04em}h2{font-size:18px;margin:0 0 8px}
p{margin:0;color:#c3c5d6}nav{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:28px 0 14px}
a{border:1px solid #565973;color:white;text-decoration:none;font-weight:650;display:block;text-align:center;padding:15px 8px;border-radius:12px;background:#26283a}
a:first-child{background:#6743ce;border-color:#8866ec}a:hover{filter:brightness(1.15)}a:focus-visible{outline:3px solid #acdbff;outline-offset:4px}
section{margin-top:30px;border-top:1px solid #38394a;padding-top:24px}section p+p{margin-top:12px}
code{color:#efedff;overflow-wrap:anywhere}small{color:#afb3cc;display:block;margin-top:12px;font-size:14px}
@media(max-width:510px){nav{grid-template-columns:1fr;gap:10px}}
</style>
</head>
<body><main>
<header><strong>nTV</strong><span>MoonTVPlus · Windows x64</span></header>
<h1>下载 nTV ${version}</h1>
<p>Windows 便携版 · ZIP · ${(size/1048576).toFixed(1)} MiB</p>
<nav aria-label="选择下载线路">
<a href="/downloads/windows/packages/${filename}" download>腾讯云直连下载</a>
<a href="https://github.com/NingKingStar/nTV/${asset}">从 GitHub 下载</a>
</nav>
<p>两条线路提供相同的安装包。下载较慢时，可以换另一条线路。</p>
<section><h2>安装与更新</h2>
<p>完整解压到新目录，保留 <code>runtime</code> 和随附的 DLL。关闭旧版后，打开新目录中的 <code>moontvplus.exe</code>。</p>
<p>在应用中打开「设置 → 关于与快捷键 → 检查更新」，按提示安装到独立目录。${version==='1.0.9'?'如果 GitHub 无法连接，请使用上方的腾讯云直连下载。':'从 1.0.10 起，应用优先使用腾讯云，失败时自动尝试 GitHub。旧版无法连接 GitHub 时，请先从上方直连下载并手动升级一次。'}</p></section>
<section><h2>文件校验 · SHA-256</h2><code>${sha256}</code>
<small>应用会验证更新清单签名及安装包哈希。此版本未做 Windows 代码签名。</small></section>
</main></body>
</html>
`;
writeFileSync(output, html, { flag: 'wx' });
console.log(version, Buffer.byteLength(html), createHash('sha256').update(html).digest('hex'));
