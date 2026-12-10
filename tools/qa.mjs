// 演出的数值质检：把编译好的演出按 30fps 走一遍，量出"不该发生的事"。
//   node tools/qa.mjs                 → 检查 shows/index.json 里的全部演出
//   node tools/qa.mjs shows/x.json    → 检查一个
// 这些指标是"看图发现的问题"的自动化版本：脚滑、瞬移、手甩、道具离手、穿人、出界、镜头把人切掉、同一个人两句话重叠。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { compile, checkScript } from '../director/compile.js';
import { CAST } from '../engine/cast.js';
import { SETS } from '../sets/index.js';
import { makeCamera, W, H } from '../engine/render.js';
import { PROPS } from '../engine/props.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function qaShow(S) {
  const r = compile(S, { sets: SETS, cast: CAST, persona: process.env.PERSONA === '0' ? false : undefined }); // PERSONA=0 关掉个性层（对照用）
  const out = { title: S.title, ok: r.ok, errors: r.log.errors, warnings: r.ok ? r.log.warnings : [], notes: r.ok ? r.log.notes : [], metrics: {}, issues: [] };
  if (!r.ok) return out;
  const dt = 1 / 30; const ids = r.order; const M = { dur: +r.dur.toFixed(1), actions: r.timeline.length, shots: r.shots.length, lines: r.says.length };
  let maxRoot = 0, maxHand = 0, maxHead = 0, maxSlide = 0, maxProp = 0, minGap = 9, maxGrip = 0, cutOff = 0, frames = 0, oob = 0, maxYawCam = 0, inFurn = 0;
  const issue = (t, msg) => { if (out.issues.length < 40) out.issues.push(`${t.toFixed(2)}s ${msg}`); };
  const prev = {}; const prevProp = {}; const occ = {}; let occFrames = 0;
  const cuts = r.shots.map((s) => s.t0);
  const bounds = r.set.bounds || { x0: -9, x1: 9, z0: -9, z1: 9 };
  const offStage = (s) => s.P.x < bounds.x0 - 0.5 || s.P.x > bounds.x1 + 0.5; // 在侧幕候场的人不算
  for (let t = 0.5; t < r.dur - 0.2; t += dt) {
    frames++; const cam = r.cam.at(t); const P = makeCamera(cam); const st = {};
    const nearCut = cuts.some((c) => Math.abs(c - t) < 0.06);
    for (const id of ids) {
      const A = r.actors[id]; const s = A.pose(t); st[id] = s; if (s.on < 0.99) { prev[id] = null; continue; }
      const p = prev[id]; const cur = { root: [s.P.x, 0, s.P.z], hL: s.sk.armL.wr, hR: s.sk.armR.wr, head: s.sk.head, fL: s.P.footL, fR: s.P.footR };
      if (p) {
        const vr = dist(cur.root, p.root) / dt; if (vr > maxRoot) maxRoot = vr; if (vr > 4.2) issue(t, `${id} 位置瞬移 ${vr.toFixed(1)} m/s`);
        for (const h of ['hL', 'hR']) { const v = dist(cur[h], p[h]) / dt; if (v > maxHand) maxHand = v; if (v > 9) issue(t, `${id} 手速过快 ${v.toFixed(1)} m/s`); }
        const vh = dist(cur.head, p.head) / dt; if (vh > maxHead) maxHead = vh; if (vh > 4.5) issue(t, `${id} 头部跳动 ${vh.toFixed(1)} m/s`);
        for (const f of ['fL', 'fR']) if (cur[f][1] < 0.004 && p[f][1] < 0.004 && !s.P._sit) { const sl = Math.hypot(cur[f][0] - p[f][0], cur[f][2] - p[f][2]); if (sl > maxSlide) maxSlide = sl; if (sl > 0.02) issue(t, `${id} 脚滑 ${(sl * 100).toFixed(1)} cm/帧`); }
      }
      prev[id] = cur;
      if (!s.P._sit || s.P._sit < 0.3) for (const ob of r.set.obstacles || []) if (s.P.x > ob.x0 + 0.07 && s.P.x < ob.x1 - 0.07 && s.P.z > ob.z0 + 0.07 && s.P.z < ob.z1 - 0.07) { inFurn++; if (inFurn % 20 === 1) issue(t, `${id} 走进了家具里（${s.P.x.toFixed(2)}, ${s.P.z.toFixed(2)}）`); }
      const inB = s.P.x >= bounds.x0 - 0.25 && s.P.x <= bounds.x1 + 0.25 && s.P.z >= bounds.z0 - 0.25 && s.P.z <= bounds.z1 + 0.25; if (!inB && !offStage(s) && s.P.z > bounds.z0 - 0.8 && Math.abs(s.P.x) < 3.9 && s.on > 0.99 && !(A.tr.on.at(t + 5) < 0.5)) oob++;
      const yc = Math.abs(((s.P.face + (s.P.twist || 0) + s.P.headYaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI); if (yc > maxYawCam && Math.abs(Math.atan2(Math.sin(s.P.face), Math.cos(s.P.face))) < 1.4) maxYawCam = yc;
    }
    // 演员之间的最小间距（拥抱除外）
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) { const a = st[ids[i]], b = st[ids[j]]; if (a.on < 0.99 || b.on < 0.99 || offStage(a) || offStage(b)) continue; const d = Math.hypot(a.P.x - b.P.x, a.P.z - b.P.z); if (d < minGap) minGap = d; if (d < 0.2) issue(t, `${ids[i]} 与 ${ids[j]} 重叠（相距 ${d.toFixed(2)} m）`); }
    // 画面上的遮挡：前面的人的头盖住了后面的人的脸（拥抱/贴身接触除外）
    for (let i = 0; i < ids.length; i++) for (let j = 0; j < ids.length; j++) { if (i === j) continue; const f = st[ids[i]], k = st[ids[j]]; if (f.on < 0.99 || k.on < 0.99 || offStage(f) || offStage(k)) continue; if (f.sk.head[2] <= k.sk.head[2] + 0.12) continue; if (k.sk.headFr.f[2] < -0.15) continue; // 后面那个人本来就背对观众，没有脸可挡
      if (Math.hypot(f.P.x - k.P.x, f.P.z - k.P.z) < 0.45) continue; const hf = P(f.sk.head), hk = P(k.sk.head); const rf = Math.abs(P([f.sk.head[0] + r.actors[ids[i]].body.headR, f.sk.head[1], f.sk.head[2]])[0] - hf[0]), rk = Math.abs(P([k.sk.head[0] + r.actors[ids[j]].body.headR, k.sk.head[1], k.sk.head[2]])[0] - hk[0]);
      if (hk[0] < -rk || hk[0] > W + rk) continue; const key = ids[i] + '>' + ids[j]; if (Math.hypot(hf[0] - hk[0], hf[1] - hk[1]) < rf + rk * 0.25) { occ[key] = (occ[key] || 0) + 1; occFrames++; if (occ[key] === 45) issue(t, `${ids[i]} 的头挡住了 ${ids[j]} 的脸（已持续 1.5 秒）：让其中一个人横向让开`); } else occ[key] = 0; }
    // 道具：连续、且在手里时贴着手
    for (const pid in r.props) { const inst = r.props[pid]; const q = inst.at(t); if (q.vis < 0.98) { prevProp[pid] = null; continue; }
      const pp = prevProp[pid]; if (pp) { const v = dist(q.p, pp) / dt; if (v > maxProp) maxProp = v; if (v > 9) issue(t, `道具 ${pid} 跳变 ${v.toFixed(1)} m/s`); } prevProp[pid] = q.p;
      const o = q.owner; if (o && o.kind === 'hand' && st[o.actor] && st[o.actor].on > 0.99) { const wr = o.side === 'R' ? st[o.actor].sk.armR.wr : st[o.actor].sk.armL.wr; const g = dist(q.p, wr); const lim = 0.3 + (PROPS[inst.type].size || 0.2); if (g > maxGrip) maxGrip = g; if (g > lim) issue(t, `道具 ${pid} 离手 ${g.toFixed(2)} m`); } }
    // 镜头：指定了对象的镜头，不能把对象的头切到画外
    if (!nearCut) { const sh = r.shots.filter((x) => x.t0 <= t).pop(); if (sh && sh.on && sh.type !== 'insert') for (const id of sh.on) { const s = st[id]; if (!s || s.on < 0.99) continue; const h = P(s.sk.head); if (h[0] < 20 || h[0] > W - 20 || h[1] < 10 || h[1] > H - 10) { cutOff++; if (cutOff % 15 === 1) issue(t, `镜头 ${sh.type}:${sh.on} 把 ${id} 的头切出画面`); } } }
  }
  // 同一个人的台词不能重叠；字幕不能太短
  const by = {}; for (const s of r.says) (by[s.who] = by[s.who] || []).push(s);
  let overlap = 0; for (const k in by) { const L = by[k].sort((a, b) => a.t0 - b.t0); for (let i = 1; i < L.length; i++) if (L[i].t0 < L[i - 1].t1 - 0.02) { overlap++; issue(L[i].t0, `${k} 两句台词重叠`); } }
  Object.assign(M, { maxRootSpeed: +maxRoot.toFixed(2), maxHandSpeed: +maxHand.toFixed(2), maxHeadSpeed: +maxHead.toFixed(2), maxFootSlideCm: +(maxSlide * 100).toFixed(2), maxPropSpeed: +maxProp.toFixed(2), maxPropHandGap: +maxGrip.toFixed(2), minActorGap: +minGap.toFixed(2), headCutOffFrames: cutOff, outOfBoundsFrames: oob, inFurnitureFrames: inFurn, faceOccludedFrames: occFrames, maxHeadYawToCameraDeg: +(maxYawCam * 180 / Math.PI).toFixed(0), sayOverlaps: overlap, frames });
  out.metrics = M; return out;
}

export function listShows() { return JSON.parse(fs.readFileSync(path.join(ROOT, 'shows/index.json'), 'utf8')).map((s) => ({ ...s, file: path.join(ROOT, 'shows', s.id + '.json') })); }

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = process.argv.slice(2).filter((a) => !a.startsWith('-')); const list = files.length ? files.map((f) => ({ id: path.basename(f, '.json'), file: f })) : listShows();
  let bad = 0;
  for (const s of list) { const S = JSON.parse(fs.readFileSync(s.file, 'utf8')); const q = qaShow(S); console.log(`\n== ${s.id}  ${q.title || ''}`); if (!q.ok) { console.log('  编译失败：\n   ' + q.errors.join('\n   ')); bad++; continue; }
    console.log('  ' + Object.entries(q.metrics).map(([k, v]) => `${k}=${v}`).join('  ')); if (q.warnings.length) console.log('  warnings:\n   ' + q.warnings.join('\n   ')); if (q.issues.length) { console.log('  issues:\n   ' + q.issues.join('\n   ')); bad++; } }
  process.exit(bad ? 1 : 0);
}
