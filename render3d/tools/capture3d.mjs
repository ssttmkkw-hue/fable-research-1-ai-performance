// 逐帧截取三维播放器（与 tools/capture.mjs 同一套约定；多了并行分片和 2D/3D 对照）
//   node render3d/tools/capture3d.mjs sheet  <show> <out.jpg> <t1,t2,...|every:N|a-b/n> [cols=4] [extraQuery] [page=index3d.html]
//   node render3d/tools/capture3d.mjs frames <show> <outDir> [fps=24] [t0] [t1] [part=i/n] [extraQuery]
//   node render3d/tools/capture3d.mjs pair   <show> <out.jpg> <t>                 （左 2D 右 3D）
//   node render3d/tools/capture3d.mjs still  <show> <out.jpg> <t> [extraQuery] [evalJS]
//   node render3d/tools/capture3d.mjs bench  <show> [extraQuery]
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'fs'; import path from 'path'; import os from 'os'; import { execFileSync } from 'child_process';
import { serve } from '../../tools/shot.mjs';
const [, , mode, showId, out, a3, a4, a5, a6, a7] = process.argv;
const s = await serve(); const port = s.address().port;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const errors = [];
async function open(page = 'index3d.html', extra = '') {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('console', (m) => { if (m.type() === 'error' && !/m4a|404/.test(m.text())) errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${port}/${page}?noui=1&t=0&show=${showId}${extra ? '&' + extra : ''}`);
  await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 }).catch(() => errors.push('timeout waiting ready'));
  return p;
}
const grab = async (p, t, q = 0.92) => { const d = await p.evaluate(async ([t, q]) => { await window.renderAt(t); return document.getElementById('c').toDataURL('image/jpeg', q); }, [t, q]); return Buffer.from(d.split(',')[1], 'base64'); };
const parseTimes = (a, dur) => { let times; if (a.startsWith('every:')) { const n = +a.slice(6); times = []; for (let t = n / 2; t < dur; t += n) times.push(+t.toFixed(2)); } else if (a.includes('-') && a.includes('/')) { const [r, n] = a.split('/'); const [x, y] = r.split('-').map(Number); times = []; for (let k = 0; k < +n; k++) times.push(+(x + ((y - x) * k) / (+n - 1)).toFixed(2)); } else times = a.split(',').map(Number); return times; };
function sheet(files, times, cols, outFile, cw = 640, ch = 360) {
  const labels = times.map((t, i) => `[${i}:v]scale=${cw}:${ch},drawtext=text='${typeof t === 'number' ? t.toFixed(2) : t}':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5[l${i}]`).join(';');
  const layout = times.map((_, i) => `${(i % cols) * cw}_${Math.floor(i / cols) * ch}`).join('|');
  const fc = `${labels};${times.map((_, i) => `[l${i}]`).join('')}xstack=inputs=${times.length}:layout=${layout}:fill=black[o]`;
  const args = ['-y', '-loglevel', 'error']; for (const f of files) args.push('-i', f); args.push('-filter_complex', times.length > 1 ? fc : `[0:v]scale=1280:720[o]`, '-map', '[o]', '-q:v', '3', outFile);
  execFileSync('ffmpeg', args);
}
if (mode === 'frames') {
  const fps = +(a3 || 24); const [pi, pn] = (a6 || '0/1').split('/').map(Number); const p = await open('index3d.html', a7 || '');
  const dur = await p.evaluate(() => window.DUR); const t0 = +(a4 || 0), t1 = +(a5 || 0) || dur;
  fs.mkdirSync(out, { recursive: true }); let n = 0; const st = Date.now(); const N = Math.ceil((t1 - t0) * fps - 1e-6);
  for (let i = 0; i < N; i++) { if (i % pn !== pi) continue; const f = path.join(out, `f${String(i).padStart(5, '0')}.jpg`); if (fs.existsSync(f)) continue; fs.writeFileSync(f, await grab(p, t0 + i / fps, 0.95)); n++; }
  console.log(`frames ${n}/${N}  ${((Date.now() - st) / Math.max(1, n)).toFixed(0)} ms/frame  dur ${dur.toFixed(2)}`);
} else if (mode === 'sheet') {
  const cols = +(a4 || 4); const p = await open(a6 || 'index3d.html', a5 || ''); const dur = await p.evaluate(() => window.DUR); const times = parseTimes(a3, dur);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')); const files = [];
  for (let i = 0; i < times.length; i++) { const f = path.join(tmp, `s${String(i).padStart(3, '0')}.jpg`); fs.writeFileSync(f, await grab(p, times[i])); files.push(f); }
  sheet(files, times, cols, out); fs.rmSync(tmp, { recursive: true }); console.log('sheet', times.length, 'frames, dur', dur.toFixed(1));
} else if (mode === 'pair') {
  const times = a3.split(',').map(Number); const p2 = await open('index.html', 'scale=1'), p3 = await open('index3d.html', a4 || '');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-')); const files = [], labels = [];
  for (const t of times) { const f2 = path.join(tmp, `a${t}.jpg`), f3 = path.join(tmp, `b${t}.jpg`); fs.writeFileSync(f2, await grab(p2, t)); fs.writeFileSync(f3, await grab(p3, t)); files.push(f2, f3); labels.push(`2D ${t.toFixed(2)}`, `3D ${t.toFixed(2)}`); }
  sheet(files, labels, 2, out, +(a5 || 640), +(a5 || 640) * 9 / 16); fs.rmSync(tmp, { recursive: true }); console.log('pair', times.join(','));
} else if (mode === 'still') {
  const p = await open('index3d.html', a4 || ''); if (a5) await p.evaluate(a5);
  fs.writeFileSync(out, await grab(p, +a3, 0.93)); console.log('still', a3, JSON.stringify(await p.evaluate(() => window.__info)));
} else if (mode === 'bench') {
  const p = await open('index3d.html', out || ''); const dur = await p.evaluate(() => window.DUR); const ms = [];
  for (let i = 0; i < 30; i++) { const t = 2 + (i * (dur - 6)) / 29; const st = Date.now(); await p.evaluate(async (t) => { await window.renderAt(t); }, t); ms.push(Date.now() - st); }
  const v = ms.slice(4).sort((x, y) => x - y); console.log(`bench ${out || ''}: median ${v[v.length >> 1]} ms  min ${v[0]}  max ${v[v.length - 1]}`, JSON.stringify(await p.evaluate(() => window.__info)));
}
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].slice(0, 10).join('\n'));
await b.close(); s.close();
