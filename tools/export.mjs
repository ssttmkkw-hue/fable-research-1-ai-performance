// 把一段演出导出成 mp4（逐帧离线渲染 → ffmpeg 编码；有 audio/out/<id>.m4a 就一并混入）。
//   node tools/export.mjs <show> [out.mp4] [fps=30] [workers=3]
// 画面是 t 的纯函数，所以可以分段并行渲染再拼接，结果与实时播放逐帧一致。
import fs from 'fs'; import path from 'path'; import os from 'os'; import { spawn, execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
import { compile } from '../director/compile.js'; import { CAST } from '../engine/cast.js'; import { SETS } from '../sets/index.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [, , id, outArg, fpsArg, wArg] = process.argv; if (!id) { console.error('用法：node tools/export.mjs <show> [out.mp4] [fps] [workers]'); process.exit(2); }
const fps = +(fpsArg || 30), W = +(wArg || 3); const out = outArg || path.join(ROOT, 'docs/media/video', id + '.mp4'); fs.mkdirSync(path.dirname(out), { recursive: true });
const S = JSON.parse(fs.readFileSync(path.join(ROOT, 'shows', id + '.json'), 'utf8')); const r = compile(S, { sets: SETS, cast: CAST }); if (!r.ok) { console.error(r.log.errors.join('\n')); process.exit(1); }
const frames = Math.floor(r.dur * fps); const per = Math.ceil(frames / W); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'export-'));
const run = (i) => new Promise((res, rej) => { const f0 = i * per, f1 = Math.min(frames, f0 + per); if (f0 >= f1) return res();
  const c = spawn('node', [path.join(ROOT, 'tools/capture.mjs'), 'frames', id, path.join(tmp, 'p' + i), String(fps), String(f0 / fps), String(f1 / fps)], { stdio: ['ignore', 'pipe', 'inherit'] });
  c.stdout.on('data', (d) => process.stdout.write(`[${i}] ${d}`)); c.on('exit', (code) => (code ? rej(new Error('capture failed')) : res())); });
await Promise.all([...Array(W).keys()].map(run));
let n = 0; const all = path.join(tmp, 'all'); fs.mkdirSync(all);
for (let i = 0; i < W; i++) { const d = path.join(tmp, 'p' + i); if (!fs.existsSync(d)) continue; for (const f of fs.readdirSync(d).sort()) fs.renameSync(path.join(d, f), path.join(all, `f${String(n++).padStart(5, '0')}.jpg`)); }
const audio = path.join(ROOT, 'audio/out', id + '.m4a'); const args = ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(all, 'f%05d.jpg')];
if (fs.existsSync(audio)) args.push('-i', audio, '-c:a', 'aac', '-b:a', '160k', '-shortest');
args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'medium', '-movflags', '+faststart', out);
execFileSync('ffmpeg', args, { stdio: 'inherit' }); fs.rmSync(tmp, { recursive: true });
console.log(`导出 ${out}  ${n} 帧 @${fps}fps  ${(fs.statSync(out).size / 1e6).toFixed(1)} MB  ${fs.existsSync(audio) ? '含声音' : '无声（没有 audio/out/' + id + '.m4a）'}`);
