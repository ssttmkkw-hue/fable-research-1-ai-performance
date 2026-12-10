// 逐帧截取（无头浏览器里按时刻渲染，画面是 t 的纯函数，所以可以离线逐帧导出）
//   node tools/capture.mjs frames <show> <outDir> [fps=30] [t0] [t1] [scale=1]
//   node tools/capture.mjs sheet  <show> <out.jpg> <t1,t2,...|every:N> [cols=4] [extraQuery]
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'fs'; import path from 'path'; import os from 'os'; import { execFileSync } from 'child_process';
import { serve } from './shot.mjs';
const [, , mode, showId, out, a3, a4, a5, a6] = process.argv;
const s = await serve(); const port = s.address().port;
const b = await chromium.launch(); const errors = [];
async function open(scale = 1, extra = '') {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('console', (m) => { if (m.type() === 'error' && !/m4a|404/.test(m.text())) errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${port}/index.html?noui=1&t=0&scale=${scale}&show=${showId}${extra ? '&' + extra : ''}`);
  await p.waitForFunction(() => document.title === 'ready', null, { timeout: 20000 }).catch(() => errors.push('timeout waiting ready'));
  // 演出没加载出来（多半是 id 写错了）就直说，别渲一张空图出来
  if (typeof (await p.evaluate(() => window.DUR)) !== 'number') { console.error(`演出 "${showId}" 没有加载出来（id 写错了？）` + (errors.length ? '\n' + errors.slice(0, 3).join('\n') : '')); await b.close(); s.close(); process.exit(1); }
  return p;
}
const grab = async (p, t) => { const d = await p.evaluate(async (t) => { await window.renderAt(t); return document.getElementById('c').toDataURL('image/jpeg', 0.92); }, t); return Buffer.from(d.split(',')[1], 'base64'); };
if (mode === 'frames') {
  const fps = +(a3 || 30), scale = +(a6 || 1); const p = await open(scale);
  const dur = await p.evaluate(() => window.DUR); const t0 = +(a4 || 0), t1 = +(a5 || dur);
  fs.mkdirSync(out, { recursive: true }); let i = 0; const st = Date.now();
  for (let t = t0; t < t1 - 1e-6; t += 1 / fps) fs.writeFileSync(path.join(out, `f${String(i++).padStart(5, '0')}.jpg`), await grab(p, t));
  console.log(`frames ${i}  ${((Date.now() - st) / i).toFixed(0)} ms/frame  dur ${dur.toFixed(2)}`);
} else if (mode === 'sheet') {
  const cols = +(a4 || 4); const p = await open(1, a5 || '');
  const dur = await p.evaluate(() => window.DUR);
  let times; if (a3.startsWith('every:')) { const n = +a3.slice(6); times = []; for (let t = n / 2; t < dur; t += n) times.push(+t.toFixed(2)); } else if (a3.includes('-') && a3.includes('/')) { const [r, n] = a3.split('/'); const [x, y] = r.split('-').map(Number); times = []; for (let k = 0; k < +n; k++) times.push(+(x + ((y - x) * k) / (+n - 1)).toFixed(2)); } else times = a3.split(',').map(Number);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')); const files = [];
  for (let i = 0; i < times.length; i++) { const f = path.join(tmp, `s${String(i).padStart(3, '0')}.jpg`); fs.writeFileSync(f, await grab(p, times[i])); files.push(f); }
  const labels = times.map((t, i) => `[${i}:v]scale=640:360,drawtext=text='${t.toFixed(2)}':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5[l${i}]`).join(';');
  const layout = times.map((_, i) => `${(i % cols) * 640}_${Math.floor(i / cols) * 360}`).join('|');
  const fc = `${labels};${times.map((_, i) => `[l${i}]`).join('')}xstack=inputs=${times.length}:layout=${layout}:fill=black[o]`;
  const args = ['-y', '-loglevel', 'error']; for (const f of files) args.push('-i', f); args.push('-filter_complex', times.length > 1 ? fc : `[0:v]scale=1280:720[o]`, '-map', '[o]', '-q:v', '3', out);
  execFileSync('ffmpeg', args); fs.rmSync(tmp, { recursive: true }); console.log('sheet', times.length, 'frames, dur', dur.toFixed(1));
}
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
await b.close(); s.close();
