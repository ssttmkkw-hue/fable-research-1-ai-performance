#!/usr/bin/env node
// 离线声音管线入口：
//   node audio/build.mjs <showId | shows/xxx.json> [--novoice] [--nomusic] [--voice 角色=音色] [--tag .alt]
// 做的事：编译演出脚本 → 导出声音事件（tools/events.mjs）→ 交给 audio/build.py 合成并混音。
// 产物：audio/out/<showId>.m4a（播放器 main.js 会自动加载并与时间轴同步）和 audio/out/<showId>.json（清单/自检报告）。
// 环境变量：AUDIO_CACHE = 模型/缓存/分轨所在目录（默认见下）；AUDIO_PYTHON = 指定 python。
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const CACHE = process.env.AUDIO_CACHE || '/tmp/claude-0/s/144916958495/scratchpad/audio-work';

const args = process.argv.slice(2);
const arg = args.find((a) => !a.startsWith('--') && !/=/.test(a));
if (!arg) { console.error('用法：node audio/build.mjs <showId | shows/xxx.json> [--novoice] [--nomusic] [--voice 角色=音色]'); process.exit(2); }
const showFile = fs.existsSync(arg) ? path.resolve(arg) : path.join(root, 'shows', arg.replace(/\.json$/, '') + '.json');
if (!fs.existsSync(showFile)) { console.error('找不到演出脚本：' + showFile); process.exit(2); }
const id = path.basename(showFile, '.json');

// 每次都重新编译，绝不缓存时间：演出时间轴一改，声音就跟着改
const { showEvents } = await import(path.join(root, 'tools', 'events.mjs'));
const ev = showEvents(JSON.parse(fs.readFileSync(showFile, 'utf8')), id);

// 从布景源码里核对“列车进站”等舞台提示的时间参数（尽力而为；读不到就用 audio/sets.json 的值）
ev.setHints = readSetHints(ev.set);

const work = path.join(CACHE, 'work', id);
fs.mkdirSync(work, { recursive: true });
const evFile = path.join(work, 'events.json');
fs.writeFileSync(evFile, JSON.stringify(ev, null, 1));

const py = process.env.AUDIO_PYTHON || [path.join(CACHE, 'venv', 'bin', 'python'), 'python3'].find((p) => p === 'python3' || fs.existsSync(p));
const pass = args.filter((a) => a !== arg);
const r = spawnSync(py, [path.join(here, 'build.py'), '--events', evFile, '--out', path.join(here, 'out'), '--work', work, '--cache', CACHE, ...pass], { stdio: 'inherit' });
process.exit(r.status ?? 1);

function readSetHints(setId) {
  const hints = {};
  try {
    const dir = path.join(root, 'sets');
    const file = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f))
      .find((f) => new RegExp(`id:\\s*['"]${setId}['"]`).test(fs.readFileSync(f, 'utf8')));
    if (!file) return hints;
    const src = fs.readFileSync(file, 'utf8');
    const num = (re) => { const m = src.match(re); return m ? +m[1] : undefined; };
    const t = {
      arrive: num(/TRAIN\s*=\s*\{[^}]*\barrive:\s*([\d.]+)/),
      dist: num(/lerp\(\s*([\d.]+)\s*,\s*0\s*,\s*ease/),
      doorDelay: num(/tau\s*-\s*TRAIN\.arrive\s*-\s*([\d.]+)\s*\)/),
      doorDur: num(/tau\s*-\s*TRAIN\.arrive\s*-\s*[\d.]+\s*\)\s*\/\s*([\d.]+)/),
      doorX: num(/DOOR_X\s*=\s*(-?[\d.]+)/),
      leaveDoor: num(/clamp\(\s*tl\s*\/\s*([\d.]+)\s*\)/),
      leaveDelay: num(/tl\s*-\s*([\d.]+)\s*\)/),
      leaveAccel: num(/x\s*=\s*-\s*([\d.]+)\s*\*\s*g\s*\*\s*g/),
    };
    const clean = Object.fromEntries(Object.entries(t).filter(([, v]) => Number.isFinite(v)));
    if (Object.keys(clean).length) hints.train = clean;
  } catch { /* 读不到就算了 */ }
  return hints;
}
