// 编译一个演出脚本并打印时间线： node tools/compile.mjs shows/two-tickets.json [-v]
import fs from 'fs';
import { compile } from '../director/compile.js';
import { CAST } from '../engine/cast.js';
import { SETS } from '../sets/index.js';
const f = process.argv[2]; const S = JSON.parse(fs.readFileSync(f, 'utf8'));
const r = compile(S, { sets: SETS, cast: CAST });
if (!r.ok) { console.log('ERRORS\n' + r.log.errors.join('\n')); process.exit(1); }
console.log(`${r.title}  时长 ${r.dur.toFixed(1)}s  拍 ${r.beats.length}  动作 ${r.timeline.length}  镜头 ${r.shots.length}`);
for (const b of r.beats) console.log(`  [${b.t0.toFixed(1)}–${b.t1.toFixed(1)}] ${b.id}  ${b.note}`);
console.log('镜头: ' + r.shots.map((s) => `${s.t0.toFixed(1)} ${s.type}${s.on ? ':' + s.on : ''}${s.auto ? '*' : ''}/${s.move}`).join(' | '));
if (process.argv.includes('-v')) for (const k of r.timeline) console.log(`  ${k.t0.toFixed(2).padStart(6)} → ${k.t1.toFixed(2).padStart(6)}  ${k.who.padEnd(9)} ${k.act.padEnd(9)} ${k.arg && typeof k.arg === 'object' ? JSON.stringify(k.arg) : k.arg}`);
if (r.log.warnings.length) console.log('WARNINGS\n  ' + r.log.warnings.join('\n  '));
if (r.log.notes.length) console.log('NOTES\n  ' + r.log.notes.join('\n  '));
