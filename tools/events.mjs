// 导出一场演出里与声音有关的全部事件（供离线合成配乐/音效/人声用）：
//   node tools/events.mjs shows/two-tickets.json > /tmp/events.json
// 输出：{ id, title, dur, set, cold, beats[], shots[], says[], sfx[], cues{}, music[], steps[], emotions[] }
// steps 是从演员的实际脚步里测出来的落脚时刻（不是剧本写的），所以脚步声一定对得上画面。
import fs from 'fs';
import path from 'path';
import { compile } from '../director/compile.js';
import { CAST } from '../engine/cast.js';
import { SETS } from '../sets/index.js';

export function showEvents(S, id) {
  const r = compile(S, { sets: SETS, cast: CAST });
  if (!r.ok) throw new Error(r.log.errors.join('\n'));
  const steps = [];
  for (const aid of r.order) {
    const A = r.actors[aid]; const prev = { L: 0, R: 0 }; const dt = 1 / 60;
    // 踮脚不是脚步：闲时的原地小颠（小孩“站不住”）画面上几乎看不出脚离地，不该响一声脚步。导演在 A.tiptoes 里标了这些时刻。
    const tiptoe = (t) => (A.tiptoes || []).some(([t0, t1]) => t >= t0 && t <= t1);
    for (let t = 0; t < r.dur; t += dt) {
      const P = A._bodyPose ? A._reach(t).P || A._reach(t) : null; if (!P) break;
      if (A.tr.on.at(t) < 0.5) { prev.L = prev.R = 0; continue; }
      for (const s of ['L', 'R']) { const y = P['foot' + s][1]; if (prev[s] > 0.012 && y <= 0.012 && !tiptoe(t)) steps.push({ t: +t.toFixed(3), who: aid, side: s, x: +P.x.toFixed(2), z: +P.z.toFixed(2), k: +(prev.peak ?? 1).toFixed(2) }); prev[s] = y; }
    }
  }
  steps.sort((a, b) => a.t - b.t);
  const audio = r.audio.slice().sort((a, b) => a.t - b.t);
  const x = (t, who) => { const A = r.actors[who]; return A ? +A.path.at(t).x.toFixed(2) : 0; };
  return {
    id, title: r.title, dur: +r.dur.toFixed(3), set: r.set.id, cold: !!r.cold,
    beats: r.beats.map((b) => ({ id: b.id, t0: +b.t0.toFixed(2), t1: +b.t1.toFixed(2), note: b.note || '', mood: b.mood || null })),
    shots: r.shots.map((s) => ({ t0: +s.t0.toFixed(2), t1: +s.t1.toFixed(2), type: s.type, on: s.on })),
    says: r.says.map((s) => ({ who: s.who, name: r.names[s.who], voice: (CAST[S.cast.find((c) => c.id === s.who)?.look || s.who] || {}).voice || null, t0: +s.t0.toFixed(3), t1: +s.t1.toFixed(3), text: s.text, tone: s.tone || null, x: x(s.t0, s.who), phrases: s.plan.phrases.map((p) => ({ t0: +(s.t0 + p.t0).toFixed(3), t1: +(s.t0 + p.t1).toFixed(3), text: p.text, end: p.end })) })),
    sfx: audio.filter((a) => a.type === 'sfx').map((a) => ({ ...a, t: +a.t.toFixed(3), x: a.who ? x(a.t, a.who) : (a.x ?? 0) })),
    cues: Object.fromEntries(Object.entries(r.cues).map(([k, v]) => [k, +v.toFixed(3)])),
    music: audio.filter((a) => a.type === 'music').map((a) => ({ t: +a.t.toFixed(3), mood: a.mood, ...a })),
    steps,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const f = process.argv[2]; const S = JSON.parse(fs.readFileSync(f, 'utf8'));
  console.log(JSON.stringify(showEvents(S, path.basename(f, '.json')), null, 1));
}
