// 逐帧截取：node tools/capture.mjs frames <outDir> [fps=30] [t0] [t1] [scale]
//           node tools/capture.mjs sheet <out.jpg> t1,t2,t3... [cols] [page=index.html]
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process';
import { serve } from './shot.mjs';
const [, , mode, out, a3, a4, a5, a6] = process.argv;
const s = await serve(); const port = s.address().port;
const b = await chromium.launch(); 
const errors = [];
async function open(scale = 1, page = 'index.html') {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${port}/${page}${page.includes('?') ? '&' : '?'}noui=1&t=0&scale=${scale}`);
  await p.waitForFunction(() => document.title === 'ready', null, { timeout: 20000 }).catch(() => {});
  return p;
}
const grab = async (p, t) => { const d = await p.evaluate(async (t) => { await window.renderAt(t); return document.getElementById('c').toDataURL('image/jpeg', 0.92); }, t); return Buffer.from(d.split(',')[1], 'base64'); };
if (mode === 'frames') {
  const fps = +(a3 || 30), scale = +(a6 || 1); const p = await open(scale);
  const dur = await p.evaluate(() => window.DUR); const t0 = +(a4 || 0), t1 = +(a5 || dur);
  fs.mkdirSync(out, { recursive: true }); let i = 0; const st = Date.now();
  for (let t = t0; t < t1 - 1e-6; t += 1 / fps) fs.writeFileSync(path.join(out, `f${String(i++).padStart(5, '0')}.jpg`), await grab(p, t));
  console.log(`frames ${i}  ${((Date.now() - st) / i).toFixed(0)} ms/frame`);
} else if (mode === 'sheet') {
  const times = a3.split(',').map(Number), cols = +(a4 || 4); const p = await open(1, a5 || 'index.html');
  const tmp = fs.mkdtempSync('/tmp/claude-0/s/144916958495/scratchpad/sheet-'); const files = [];
  for (let i = 0; i < times.length; i++) { const f = path.join(tmp, `s${String(i).padStart(3, '0')}.jpg`); fs.writeFileSync(f, await grab(p, times[i])); files.push(f); }
  const rows = Math.ceil(times.length / cols);
  const labels = times.map((t, i) => `[${i}:v]scale=640:360,drawtext=text='${t.toFixed(2)}':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5[l${i}]`).join(';');
  const layout = times.map((_, i) => `${(i % cols) * 640}_${Math.floor(i / cols) * 360}`).join('|');
  const fc = `${labels};${times.map((_, i) => `[l${i}]`).join('')}xstack=inputs=${times.length}:layout=${layout}:fill=black[o]`;
  const args = ['-y', '-loglevel', 'error']; for (const f of files) args.push('-i', f); args.push('-filter_complex', times.length > 1 ? fc : `[0:v]scale=1280:720[o]`, '-map', '[o]', '-q:v', '3', out);
  execFileSync('ffmpeg', args); fs.rmSync(tmp, { recursive: true });
}
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].slice(0, 8).join('\n'));
await b.close(); s.close();
