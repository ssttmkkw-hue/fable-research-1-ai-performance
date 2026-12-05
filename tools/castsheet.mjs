// 角色造型检查表（配合 tools/castsheet.html）。
//   node tools/castsheet.mjs sheet   <id|all> <outDir> [--parts] [--scale=0.8] [--q=0.8]   每个角色一张：转面/走坐拿/表情/手势/真实灯光
//   node tools/castsheet.mjs lineup  <out.jpg> [ids,逗号分隔] [--parts] [--scale=..]        全体并排（夜景、暖色室内、小尺寸）
//   node tools/castsheet.mjs regress <baseEngineDir> <out.jpg> [ids]                          用另一份 engine/ 副本画同样的姿势逐像素比较
// --parts：除整张外，把每一行另存一张（<id>_turn.jpg 等），方便放大看细节。
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import http from 'http'; import fs from 'fs'; import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2); const flags = {}; const pos = [];
for (const a of args) { const m = /^--([\w-]+)(?:=(.*))?$/.exec(a); if (m) flags[m[1]] = m[2] ?? true; else pos.push(a); }
const [mode = 'sheet', a1, a2, a3] = pos;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const alias = {}; // url 前缀 → 目录（regress 用）
const server = await new Promise((res) => { const s = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]); let f = path.join(root, u); for (const k in alias) if (u.startsWith(k + '/')) f = path.join(alias[k], u.slice(k.length)); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end('nf'); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(d); } }); }); s.listen(0, () => res(s)); });
const port = server.address().port;
const browser = await chromium.launch(); const errors = [];
async function open(query) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${port}/tools/castsheet.html?${query}`);
  await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 }).catch(() => errors.push('timeout waiting ready'));
  const err = await p.evaluate(() => window.ERR); if (err) errors.push(err);
  return p;
}
const save = async (p, file, x, y, w, h, scale, quality) => { const d = await p.evaluate(([x, y, w, h, s, q]) => window.grab(x, y, w, h, s, q), [x, y, w, h, scale, quality]); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(d.split(',')[1], 'base64')); return fs.statSync(file).size; };
const scale = +(flags.scale || 0.8), quality = +(flags.q || 0.8);
async function dump(p, file) {
  const [W, H] = await p.evaluate(() => window.SIZE); const rows = await p.evaluate(() => window.ROWS);
  const kb = await save(p, file, 0, 0, W, H, scale, quality); console.log(path.relative(process.cwd(), file), `${(kb / 1024).toFixed(0)} KB`);
  if (flags.parts) for (const r of rows) await save(p, file.replace(/\.jpg$/, `_${r.name}.jpg`), 0, r.y, W, r.h, +(flags.pscale || 1), 0.9);
}
if (mode === 'sheet') {
  const outDir = a2 || 'docs/media/cast'; let ids = [a1 || 'all'];
  if (ids[0] === 'all') { const p = await open('id=xiaoman'); ids = await p.evaluate(() => window.IDS); await p.close(); } else ids = ids[0].split(',');
  for (const id of ids) { const p = await open(`id=${id}`); await dump(p, path.resolve(outDir, `${id}.jpg`)); await p.close(); }
} else if (mode === 'lineup') {
  const p = await open(`mode=lineup${a2 ? '&ids=' + a2 : ''}`); await dump(p, path.resolve(a1 || 'docs/media/cast/lineup.jpg'));
} else if (mode === 'regress') {
  alias['/_base'] = path.resolve(a1);
  const p = await open(`mode=regress&base=/_base${a3 ? '&ids=' + a3 : ''}`); const r = await p.evaluate(() => window.REGRESS); const [W, H] = await p.evaluate(() => window.SIZE);
  if (a2) await save(p, path.resolve(a2), 0, 0, W, H, 1, 0.85);
  console.log('regress', JSON.stringify(r), r && r.diffPixels === 0 ? 'IDENTICAL' : 'DIFFERENT');
}
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
await browser.close(); server.close();
