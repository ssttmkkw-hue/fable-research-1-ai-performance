#!/usr/bin/env node
// 离线声音管线入口：
//   node audio/build.mjs <showId | shows/xxx.json> [更多 id…] [--novoice] [--nomusic] [--voice 角色=音色] [--tag .alt]
//   node audio/build.mjs --all            构建 shows/index.json 里列出的全部演出
//   node audio/build.mjs --check [--all | id…]   只检查：audio/out 里的声音和“当前时间轴”还对得上吗（不构建；有过期/缺失时退出码 1）
// 做的事：按“当前代码”重新编译演出脚本 → 导出声音事件（tools/events.mjs）→ 交给 audio/build.py 合成并混音。
// 产物：audio/out/<showId>.m4a（播放器 main.js 会自动加载并与时间轴同步）和 audio/out/<showId>.json（清单/自检报告）。
// 没有 audio/scores/<showId>.json 的演出，配乐按布景 + 剧目类型 + 节拍说明自动编配。
// 环境变量：AUDIO_CACHE = 模型/缓存/分轨所在目录（默认见下）；AUDIO_PYTHON = 指定 python。
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const CACHE = process.env.AUDIO_CACHE || path.join(os.homedir(), '.cache/ai-theatre-audio');

const args = process.argv.slice(2);
const VALUE_FLAGS = new Set(['--voice', '--tag', '--target']);
const ids = []; const pass = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--all' || a === '--check') continue;
  if (a.startsWith('--')) { pass.push(a); if (VALUE_FLAGS.has(a) && i + 1 < args.length) pass.push(args[++i]); continue; }
  ids.push(a);
}
const index = readIndex();
if (args.includes('--all')) for (const s of index) if (!ids.includes(s.id)) ids.push(s.id);
if (!ids.length) { console.error('用法：node audio/build.mjs <showId | shows/xxx.json> [...] [--all] [--novoice] [--nomusic] [--voice 角色=音色]'); process.exit(2); }

const py = process.env.AUDIO_PYTHON || [path.join(CACHE, 'venv', 'bin', 'python'), 'python3'].find((p) => p === 'python3' || fs.existsSync(p));
const { showEvents } = await import(path.join(root, 'tools', 'events.mjs'));
let CAST = {};
try { ({ CAST } = await import(path.join(root, 'engine', 'cast.js'))); } catch { /* 没有也行 */ }

const CHECK = args.includes('--check');
const results = [];
for (const arg of ids) {
  const showFile = fs.existsSync(arg) && arg.endsWith('.json') ? path.resolve(arg) : path.join(root, 'shows', arg.replace(/\.json$/, '') + '.json');
  const id = path.basename(showFile, '.json');
  if (!fs.existsSync(showFile)) { console.error('找不到演出脚本：' + showFile); results.push({ id, ok: false, why: '找不到脚本' }); continue; }
  if (!args.includes('--check')) console.error(`\n===== ${id} =====`);
  try {
    // 每次都重新编译，绝不缓存时间：演出时间轴一改，声音就跟着改
    const script = JSON.parse(fs.readFileSync(showFile, 'utf8'));
    const ev = showEvents(script, id);
    const meta = index.find((s) => s.id === id) || {};
    ev.genre = meta.genre || script.genre || '';
    // 每个角色的配音提示（性别/年龄），没有台词的角色也带上（叹气、喷嚏等拟音要分男女）
    ev.castVoices = Object.fromEntries((script.cast || []).map((c) => [c.id, (CAST[c.look || c.id] || {}).voice || null]));
    // 从布景源码里核对“列车/公交进站”等舞台提示的时间参数（尽力而为；读不到就用 audio/sets.json 的值）
    ev.setHints = readSetHints(ev.set);
    // 声音事件的指纹（不含镜头）：写进清单，--check 用它判断声音是否过期
    ev.eventsHash = crypto.createHash('sha1').update(JSON.stringify({ ...ev, shots: undefined })).digest('hex').slice(0, 16);
    if (CHECK) {
      let m = null;
      try { m = JSON.parse(fs.readFileSync(path.join(here, 'out', `${id}.json`), 'utf8')); } catch { /* 没有清单 */ }
      const has = fs.existsSync(path.join(here, 'out', `${id}.m4a`));
      let state = '同步';
      if (!m || !has) state = '缺失';
      else if (m.events_hash ? m.events_hash !== ev.eventsHash : Math.abs(m.dur - ev.dur) > 0.002) state = '过期';
      console.error(`${state === '同步' ? 'OK  ' : 'STALE'} ${id}  ${state}  时间轴 ${ev.dur}s${m ? `，声音 ${m.dur}s（${m.generated_at}）` : ''}${state === '同步' ? '' : `  → node audio/build.mjs ${id}`}`);
      results.push({ id, ok: state === '同步', why: '' });
      continue;
    }
    const work = path.join(CACHE, 'work', id);
    fs.mkdirSync(work, { recursive: true });
    const evFile = path.join(work, 'events.json');
    fs.writeFileSync(evFile, JSON.stringify(ev, null, 1));
    const r = spawnSync(py, [path.join(here, 'build.py'), '--events', evFile, '--out', path.join(here, 'out'), '--work', work, '--cache', CACHE, ...pass], { stdio: 'inherit' });
    if (r.error) throw r.error;
    results.push({ id, ok: r.status === 0, why: r.status === 0 ? '' : `build.py 退出码 ${r.status}（缺 numpy/scipy 时先运行 audio/setup.sh）` });
  } catch (e) {
    console.error(`[${id}] 失败：${e.message}`);
    results.push({ id, ok: false, why: e.message.split('\n')[0] });
  }
}
if (results.length > 1 && !CHECK) {
  console.error('\n===== 汇总 =====');
  const tag = (pass[pass.indexOf('--tag') + 1] && pass.includes('--tag')) ? pass[pass.indexOf('--tag') + 1] : '';
  for (const r of results) {
    let line = `${r.ok ? 'OK  ' : 'FAIL'} ${r.id}`;
    try {
      const m = JSON.parse(fs.readFileSync(path.join(here, 'out', `${r.id}${tag}.json`), 'utf8'));
      if (r.ok) line += `  ${m.dur}s  I=${m.loudness.m4a.integrated_lufs} LUFS  TP=${m.loudness.m4a.true_peak_dbfs}  台词 ${m.voice.enabled ? `${m.voice.summary.lines} 句, 未通过回听 ${m.voice.summary.lines_failed.length}` : '无'}  警告 ${m.warnings.length}`;
    } catch { /* 没有清单 */ }
    console.error(line + (r.why ? '  ' + r.why : ''));
  }
}
process.exit(results.every((r) => r.ok) ? 0 : 1);

function readIndex() {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'shows', 'index.json'), 'utf8')); } catch { return []; }
}

function readSetHints(setId) {
  const hints = {};
  try {
    const dir = path.join(root, 'sets');
    const file = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f))
      .find((f) => new RegExp(`id:\\s*['"]${setId}['"]`).test(fs.readFileSync(f, 'utf8')));
    if (!file) return hints;
    const src = fs.readFileSync(file, 'utf8');
    const num = (re) => { const m = src.match(re); return m ? +m[1] : undefined; };
    const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(v)));
    if (/const TRAIN\s*=/.test(src)) {
      const a = num(/x\s*=\s*-\s*([\d.]+)\s*\*\s*g\s*\*\s*g/);
      const t = clean({
        arrive: num(/TRAIN\s*=\s*\{[^}]*\barrive:\s*([\d.]+)/),
        dist: num(/lerp\(\s*([\d.]+)\s*,\s*0\s*,\s*ease/),
        doorDelay: num(/tau\s*-\s*TRAIN\.arrive\s*-\s*([\d.]+)\s*\)/),
        doorDur: num(/tau\s*-\s*TRAIN\.arrive\s*-\s*[\d.]+\s*\)\s*\/\s*([\d.]+)/),
        doorX: num(/DOOR_X\s*=\s*(-?[\d.]+)/),
        leaveDoor: num(/clamp\(\s*tl\s*\/\s*([\d.]+)\s*\)/),
        leaveDelay: num(/tl\s*-\s*([\d.]+)\s*\)/),
        leaveAccel: a === undefined ? undefined : 2 * a,       // x = -a·g² ⇒ 加速度 2a
      });
      if (Object.keys(t).length) hints.train = t;
    }
    if (/const BUS\s*=/.test(src)) {
      const doorX = num(/DOOR_X\s*=\s*(-?[\d.]+)/), doorC = num(/BUS\s*=\s*\{[^}]*\bdoorC:\s*([\d.]+)/);
      const t = clean({
        arrive: num(/BUS\s*=\s*\{[^}]*\barrive:\s*([\d.]+)/),
        dist: num(/BUS\s*=\s*\{[^}]*\bfrom:\s*([\d.]+)/),
        power: num(/BUS\.from\s*\*\s*Math\.pow\(1\s*-\s*u,\s*([\d.]+)\)/),
        carLen: num(/BUS\s*=\s*\{[^}]*\blen:\s*([\d.]+)/),
        leaveAccel: num(/BUS\s*=\s*\{[^}]*\baccel:\s*([\d.]+)/),
        doorDelay: num(/tau\s*-\s*A\s*-\s*([\d.]+)\s*\)\s*\/\s*[\d.]+/),
        doorDur: num(/tau\s*-\s*A\s*-\s*[\d.]+\s*\)\s*\/\s*([\d.]+)/),
        leaveDoor: num(/clamp\(\s*tl\s*\/\s*([\d.]+)\s*\)/),
        leaveDelay: num(/Math\.max\(0,\s*tl\s*-\s*([\d.]+)\)/),
        doorX,
        frontStop: doorX !== undefined && doorC !== undefined ? +(doorX - doorC).toFixed(3) : undefined,
      });
      if (Object.keys(t).length) hints.bus = t;
    }
  } catch { /* 读不到就算了 */ }
  return hints;
}
