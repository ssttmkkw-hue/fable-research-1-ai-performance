// 动作片段库：把"语义动作"写进演员的连续状态轨。
// 每个片段：检查前置条件（不满足时自动补救并记一条提示）→ 往轨里写键（预备 / 动作 / 保持 / 落定）→ 更新演员的编译期状态（结束状态）。
// 片段只描述"做什么"，时间和空间由编译器解析；所有结果仍是 t 的纯函数。
import { HAND, emoMix, emoName } from '../engine/actor.js';
import { DEG, clamp, lerp, wrapPi } from '../engine/math.js';
import { PROPS } from '../engine/props.js';

const sgn = (x) => (x < 0 ? -1 : 1);
const other = (s) => (s === 'L' ? 'R' : 'L');
// 借位：朝向对手时身体向观众打开一些
export function openYaw(yaw) { const a = Math.abs(yaw), lim = 66 * DEG; return sgn(yaw) * (a <= lim ? a : lim + (a - lim) * 0.4); }
const yawTo = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1]);
const camSide = (face) => (wrapPi(face) >= 0 ? 'R' : 'L'); // 靠观众一侧的手

// ---------- 说话的节奏 ----------
const PAUSE = { '，': 0.2, ',': 0.2, '、': 0.14, '。': 0.34, '.': 0.3, '！': 0.3, '!': 0.3, '？': 0.34, '?': 0.34, '…': 0.3, '—': 0.22, '；': 0.26, ';': 0.26, '：': 0.2, ':': 0.2, ' ': 0.06, '～': 0.2, '~': 0.2 };
export function speechPlan(text, pace = 1) {
  // 每个音节 0.25 s（约每秒 4 个字）：这是量出来的——语音合成的自然语速是 0.24–0.28 s/字，排得更紧就只能把人声加速，听上去像在赶。
  const syl = [], phrases = []; let t = 0, ph0 = null, phTxt = '', phN = 0; const sd = 0.25 / pace, one = 0.36 / pace;
  const close = (end) => { if (ph0 == null) return; if (phN === 1 && t - ph0 < one) { const ext = one - (t - ph0); syl[syl.length - 1].d += ext; t += ext; } // 单字句（"爸？""谁？"）要念得出来，不能只给一个音节的时间
    phrases.push({ t0: ph0, t1: t, end, text: phTxt }); ph0 = null; phTxt = ''; phN = 0; };
  let asciiRun = 0;
  for (const ch of text) {
    if ((ch === '—' || ch === '～' || ch === '~') && ph0 != null && syl.length) { const ext = 0.2 / Math.sqrt(pace); syl[syl.length - 1].d += ext; t += ext; asciiRun = 0; continue; } // 拖长音："啊——！"是把这个字拉长，不是停顿
    if (ch in PAUSE) { close(ch); t += PAUSE[ch] / Math.sqrt(pace); asciiRun = 0; continue; }
    if (/[㐀-鿿]/.test(ch)) { if (ph0 == null) ph0 = t; phTxt += ch; phN++; syl.push({ t, d: sd, ch }); t += sd; asciiRun = 0; }
    else if (/[A-Za-z0-9]/.test(ch)) { if (ph0 == null) ph0 = t; phTxt += ch; if (asciiRun % 3 === 0) { phN++; syl.push({ t, d: sd * 0.8, ch }); t += sd * 0.8; } asciiRun++; }
  }
  close('');
  return { dur: Math.max(0.3, t), syl, phrases };
}
const VISEME = [{ open: 0.75, mouthW: 0.25, pucker: 0 }, { open: 0.5, mouthW: -0.1, pucker: 0.55 }, { open: 0.38, mouthW: 0.3, pucker: 0 }, { open: 0.2, mouthW: 0.45, pucker: 0 }, { open: 0.26, mouthW: -0.2, pucker: 0.8 }, { open: 0.6, mouthW: 0.05, pucker: 0.2 }];

// ---------- 小工具 ----------
function pickHand(a, st, prefer) {
  const face = a.tr.face.last().v; const p = prefer || camSide(face);
  if (!st.hold[p]) return p; if (!st.hold[other(p)]) return other(p); return null;
}
function restGoal(st, side) { return st.rest[side] || 'hang'; }
function restore(a, st, side, t, dur = 0.6) { a.hand(side, t, dur, restGoal(st, side), { grip: st.hold[side] ? 0.9 : 0.3 }); a.shape(side, t + dur * 0.4, st.shapeRest[side] || 'relaxed'); }
function setRest(st, side, goal, shape) { st.rest[side] = goal; if (shape !== undefined) st.shapeRest[side] = shape; }
const paceTab = { slow: [0.62, 'slow'], normal: [0.95, 'normal'], walk: [0.95, 'normal'], brisk: [1.35, 'brisk'], quick: [1.35, 'brisk'], fast: [1.5, 'brisk'], hurry: [1.6, 'brisk'], run: [2.5, 'run'], hesitant: [0.58, 'slow'], sneak: [0.55, 'sneak'], tiptoe: [0.55, 'sneak'], heavy: [0.6, 'heavy'], tired: [0.6, 'heavy'], sad: [0.58, 'heavy'], light: [1.05, 'light'], happy: [1.1, 'light'], skip: [1.25, 'light'], old: [0.72, 'old'] };
function paceOf(a, pace) {
  let [sp, g] = paceTab[pace] || paceTab.normal; const base = a.def.gaitStyle;
  if (base && (g === 'normal' || g === 'slow')) { g = base; sp *= a.def.speedK ?? 0.82; }
  return [sp, g];
}

// 起身 / 坐下 / 走 —— 被多个片段复用
function doStand(C, a, st, t, p) {
  if (!st.sit) return t;
  a.hand('R', t, 0.4, 'knee'); a.hand('L', t + 0.05, 0.4, 'knee');
  const te = a.standUp(t + 0.3, { dur: p.dur ?? 1.0 });
  a.hand('R', te - 0.35, 0.6, restGoal(st, 'R')); a.hand('L', te - 0.3, 0.6, restGoal(st, 'L'));
  st.sit = false; return te + 0.1;
}
function doWalk(C, a, st, t, to, p = {}) {
  if (st.sit) t = doStand(C, a, st, t, {});
  t = Math.max(t, a.path.timeEnd() + 0.02);
  const [x0, z0] = a.path.posEnd(); const d = Math.hypot(to[0] - x0, to[1] - z0);
  const face0 = a.tr.face.last().v;
  let endFace = p.endFace;
  if (d < 0.05) { if (endFace != null) return a.turn(t, endFace, 0.5); return t; }
  const [speed, gait] = paceOf(a, p.pace);
  const yaw = yawTo([x0, z0], to); const rel = Math.abs(wrapPi(yaw - face0));
  const keepFace = p.keepFace ?? (d < 0.55 && (rel < 0.5 || rel > 1.9 || endFace == null));
  if (p.pace === 'hesitant' && d > 1.4) { // 走到六成停一下，再慢慢走完
    const mid = [lerp(x0, to[0], 0.62), lerp(z0, to[1], 0.62)];
    const t1 = a.walkTo(t, mid, { speed, gait }); a.pulse('headPitch', t1 - 0.2, t1 + 0.3, t1 + 0.9, 0.14, 0);
    const t2 = a.walkTo(t1 + 0.55, to, { speed: speed * 0.8, gait, endFace, keepFace: endFace == null }); settle(a, t2); st.pos = to; return t2;
  }
  let via = p.free ? [] : planRoute(C, a, [x0, z0], to);
  if (p.free && p.approach) { // 出界的终点（门洞）：先在场内绕开家具走到门前，再直线走出去
    const ap = p.approach; if (Math.hypot(ap[0] - x0, ap[1] - z0) > 0.3 && Math.hypot(ap[0] - to[0], ap[1] - to[1]) > 0.2) via = [...planRoute(C, a, [x0, z0], ap), ap]; }
  const te = a.walkTo(t, to, { speed, gait, keepFace: via.length ? false : keepFace, endFace, via });
  settle(a, te); st.pos = to;
  return te;
}
// 走位路径规划：直线会撞上家具或穿过别的演员时，绕过去（可见性图上的最短路）
function planRoute(C, a, from, to) {
  const set = C.set; const B = set.bounds || { x0: -9, x1: 9, z0: -9, z1: 9 };
  const inR = (p, r, m = 0) => p[0] > r.x0 - m && p[0] < r.x1 + m && p[1] > r.z0 - m && p[1] < r.z1 + m;
  const rects = (set.obstacles || []).map((r) => { const m = inR(from, r, 0.2) || inR(to, r, 0.2) ? 0.0 : 0.2; return { x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m }; });
  const circles = []; for (const id in C.actors) { if (id === a.id || C.st[id].off) continue; const o = C.actors[id]; if (o.tr.on.last().v < 0.5) continue; const c = o.path.posEnd(); if (Math.abs(c[0]) > 4) continue;
    const r = Math.min(0.42, Math.hypot(to[0] - c[0], to[1] - c[1]) - 0.06, Math.hypot(from[0] - c[0], from[1] - c[1]) - 0.06); if (r > 0.14) circles.push({ c, r }); }
  if (!rects.length && !circles.length) return [];
  const segRect = (p, q, r) => { // Liang–Barsky
    let t0 = 0, t1 = 1; const dx = q[0] - p[0], dz = q[1] - p[1];
    for (const [pp, qq] of [[-dx, p[0] - r.x0], [dx, r.x1 - p[0]], [-dz, p[1] - r.z0], [dz, r.z1 - p[1]]]) { if (Math.abs(pp) < 1e-9) { if (qq < 0) return false; } else { const u = qq / pp; if (pp < 0) { if (u > t1) return false; if (u > t0) t0 = u; } else { if (u < t0) return false; if (u < t1) t1 = u; } } }
    return t1 - t0 > 1e-6;
  };
  const segCirc = (p, q, k) => { const dx = q[0] - p[0], dz = q[1] - p[1]; const l2 = dx * dx + dz * dz || 1e-9; const u = clamp(((k.c[0] - p[0]) * dx + (k.c[1] - p[1]) * dz) / l2); return Math.hypot(p[0] + dx * u - k.c[0], p[1] + dz * u - k.c[1]) < k.r - 1e-3; };
  const blocked = (p, q) => rects.some((r) => segRect(p, q, r)) || circles.some((k) => segCirc(p, q, k));
  if (!blocked(from, to)) return [];
  const nodes = [from, to]; const ok = (p) => p[0] >= B.x0 - 0.05 && p[0] <= B.x1 + 0.05 && p[1] >= B.z0 - 0.35 && p[1] <= B.z1 + 0.25 && !rects.some((r) => inR(p, r, -0.001)) && !circles.some((k) => Math.hypot(p[0] - k.c[0], p[1] - k.c[1]) < k.r);
  for (const r of rects) for (const p of [[r.x0 - 0.06, r.z0 - 0.06], [r.x1 + 0.06, r.z0 - 0.06], [r.x0 - 0.06, r.z1 + 0.06], [r.x1 + 0.06, r.z1 + 0.06]]) if (ok(p)) nodes.push(p);
  for (const k of circles) for (let i = 0; i < 8; i++) { const an = (i / 8) * Math.PI * 2; const p = [k.c[0] + Math.sin(an) * (k.r + 0.14), k.c[1] + Math.cos(an) * (k.r + 0.14)]; if (ok(p)) nodes.push(p); }
  const n = nodes.length; const D = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false); D[0] = 0;
  for (;;) { let u = -1; for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || D[i] < D[u])) u = i; if (u < 0 || D[u] === Infinity) break; done[u] = true; if (u === 1) break;
    for (let v = 0; v < n; v++) { if (done[v] || blocked(nodes[u], nodes[v])) continue; const w = D[u] + Math.hypot(nodes[u][0] - nodes[v][0], nodes[u][1] - nodes[v][1]); if (w < D[v]) { D[v] = w; prev[v] = u; } } }
  if (D[1] === Infinity) { C.note(`${a.id} 从 [${from.map((v) => v.toFixed(1))}] 到 [${to.map((v) => v.toFixed(1))}] 找不到绕行路线，直走`); return []; }
  const via = []; for (let v = prev[1]; v > 0; v = prev[v]) via.unshift(nodes[v]);
  return via;
}
function settle(a, te) { a._settleEnd = te + 0.46; a.pulse('lean', te - 0.3, te - 0.02, te + 0.45, -0.035, 0, 'out', 'inOut'); a.pulse('hipDy', te - 0.12, te + 0.02, te + 0.4, -0.012, 0); }
function faceActor(C, a, st, t, id, dur) { // 身体转向某个演员（带借位）
  const o = C.actors[id]; if (!o) return t; const op = o.path.at(t + 0.4); const me = a.path.posEnd();
  const f = openYaw(yawTo(me, [op.x, op.z])); const cur = a.tr.face.last().v; const d = Math.abs(wrapPi(f - cur));
  if (d < 0.2 || st.sit) return t; return a.turn(t, f, dur ?? 0.35 + d * 0.28);
}
// 确保够得着对方：太远就上前
function ensureReach(C, a, st, t, id, maxD = 0.8, wantD = 0.7) {
  const o = C.actors[id]; if (!o) return t; const op = o.path.at(t + 0.3); const me = a.path.posEnd(); const d = Math.hypot(op.x - me[0], op.z - me[1]);
  if (d <= maxD) return faceActor(C, a, st, t, id, 0.4);
  if (st.sit) { C.note(`${a.id} 坐着够不着 ${id}（相距 ${d.toFixed(2)} 米），自动起身上前`); }
  const k = (d - wantD) / d; let to = [lerp(me[0], op.x, k), lerp(me[1], op.z, k) + 0.02];
  // 两人之间隔着家具（直线上的落脚点在家具里）：改为绕到对方身边（左/右侧，取走得到且近的一侧）
  if (!freeAt(C, to, 0.06)) {
    const cands = [[op.x - wantD, op.z + 0.04], [op.x + wantD, op.z + 0.04], [op.x - wantD * 0.75, op.z + wantD * 0.6], [op.x + wantD * 0.75, op.z + wantD * 0.6]].filter((q) => freeAt(C, q, 0.06));
    if (cands.length) { cands.sort((p, q) => Math.hypot(p[0] - me[0], p[1] - me[1]) - Math.hypot(q[0] - me[0], q[1] - me[1])); to = cands[0]; C.note(`${a.id} 和 ${id} 之间隔着家具，${a.id} 绕到对方身边`); }
    else { to = C.clampPos(to, a, t); C.warn(`${a.id} 和 ${id} 之间隔着家具，够不着（先让其中一个人走到没有家具阻隔的位置）`); }
  }
  return doWalk(C, a, st, t, to, { pace: 'slow', endFace: openYaw(yawTo(to, [op.x, op.z])) });
}
function freeAt(C, p, m = 0) { const B = C.set.bounds; if (B && (p[0] < B.x0 || p[0] > B.x1 || p[1] < B.z0 || p[1] > B.z1)) return false; return !(C.set.obstacles || []).some((r) => p[0] > r.x0 - m && p[0] < r.x1 + m && p[1] > r.z0 - m && p[1] < r.z1 + m); }
// 撑开的伞之类"举着的"东西：递的时候保持举着（握点在胸口以上），伞面不会挡住两个人的脸
const givePointHigh = (C, a, b) => (t) => { const A = a.approxChest(t), B = b.approxChest(t); return [lerp(A[0], B[0], 0.5), Math.max(A[1], B[1]) + 0.1, lerp(A[2], B[2], 0.5) + 0.06]; };
const isUpright = (C, id) => { const inst = C.props[id]; return !!(inst && PROPS[inst.type].upright && (inst.state.last ? (inst.state.last().v.open ?? 1) > 0.5 : true)); };
const givePoint = (C, a, b) => (t) => { const A = a.approxChest(t), B = b.approxChest(t); return [lerp(A[0], B[0], 0.46), Math.min(A[1], B[1]) - 0.17, lerp(A[2], B[2], 0.5) + 0.14]; };

// ---------- 姿态手势库 ----------
// 每个手势：(C, a, st, t, p, k) → 结束时间。k = amount。用到手的会自动挑空着的手，结束后回到"休止手位"。
const G = {
  nod(C, a, st, t, p, k) { const n = p.times ?? 1; let x = t; for (let i = 0; i < n; i++) { a.pulse('headPitch', x, x + 0.16, x + 0.42, 0.17 * k, 0); x += 0.4; } return x + 0.1; },
  shake(C, a, st, t, p, k) { const n = p.times ?? 2; let x = t; for (let i = 0; i < n; i++) { a.key('headYaw', x, x + 0.17, 0.2 * k, 'inOut'); a.key('headYaw', x + 0.17, x + 0.36, -0.2 * k, 'inOut'); x += 0.36; } a.key('headYaw', x, x + 0.22, 0); return x + 0.25; },
  tilt(C, a, st, t, p, k) { const s = p.side === 'left' ? -1 : 1; a.key('headRoll', t, t + 0.4, 0.14 * k * s); if (!p.keep) a.key('headRoll', t + 0.4 + (p.hold ?? 0.9), t + 0.9 + (p.hold ?? 0.9), 0); return t + 0.5; },
  sigh(C, a, st, t, p, k) {
    a.key('shrugL', t, t + 0.38, 0.85 * k, 'out'); a.key('shrugR', t, t + 0.38, 0.95 * k, 'out'); a.key('bend', t, t + 0.38, -0.02, 'out');
    a.key('shrugL', t + 0.5, t + 1.35, -0.45 * k); a.key('shrugR', t + 0.5, t + 1.35, -0.4 * k); a.key('bend', t + 0.5, t + 1.35, 0.14 * k);
    a.pulse('headPitch', t + 0.5, t + 1.2, t + 2.4, 0.12 * k, 0);
    a.fxPulse(t + 0.45, { open: 0.22, pucker: 0.3, lid: 0.3 }, 0.15, 0.5, 0.3); a.puff(t + 0.55, 1.4);
    a.key('shrugL', t + 1.9, t + 2.6, 0); a.key('shrugR', t + 1.9, t + 2.6, 0); a.key('bend', t + 1.9, t + 2.7, 0.03 * k);
    C.sfx(t + 0.5, 'sigh', { who: a.id }); return t + 1.5;
  },
  deep_breath(C, a, st, t, p, k) { a.key('shrugL', t, t + 0.7, 0.7 * k); a.key('shrugR', t, t + 0.7, 0.7 * k); a.pulse('bend', t, t + 0.7, t + 1.7, -0.05 * k, 0); a.key('shrugL', t + 0.95, t + 1.7, 0); a.key('shrugR', t + 0.95, t + 1.7, 0); a.puff(t + 1.0, 1.2); return t + 1.6; },
  shrug(C, a, st, t, p, k) {
    a.pulse('shrugL', t, t + 0.25, t + 0.95, 1.1 * k, 0); a.pulse('shrugR', t, t + 0.25, t + 0.95, 1.1 * k, 0); a.pulse('headRoll', t, t + 0.3, t + 1.0, 0.09 * k, 0);
    a.fxPulse(t, { brow: 0.6, mouthW: 0.2 }, 0.2, 0.4, 0.35);
    for (const s of ['L', 'R']) if (!st.hold[s] && restGoal(st, s) === 'hang') { a.hand(s, t, 0.28, { loc: [0.14, -0.26, 0.2], pole: HAND.out.pole }); a.shape(s, t + 0.1, 'open'); restore(a, st, s, t + 0.7, 0.5); }
    return t + 1.1;
  },
  bow(C, a, st, t, p, k) { const n = p.times ?? 1; const h = p.hold ?? (n > 1 ? 0.15 : 0.5); let x = t; // times>1：连连鞠躬（后几次更快更浅）
    for (let q = 0; q < n; q++) { const kk = k * (q ? 0.8 : 1), d = q ? 0.36 : 0.5; a.key('lean', x, x + d, 0.5 * kk); a.key('headPitch', x, x + d, 0.2 * kk); a.key('lean', x + d + h, x + d + h + (q < n - 1 ? 0.34 : 0.6), q < n - 1 ? 0.12 : 0); a.key('headPitch', x + d + h + 0.1, x + d + h + 0.6, 0); x += d + h + (q < n - 1 ? 0.36 : 0.7); }
    return x; },
  wave(C, a, st, t, p, k) {
    const s = pickHand(a, st, p.hand); if (!s) return t; const up = { loc: [0.12, 0.27, 0.13], pole: HAND.wave.pole };
    a.hand(s, t, 0.35, up, { ease: 'out' }); a.shape(s, t + 0.15, 'open'); let x = t + 0.35; const n = p.times ?? 3;
    for (let i = 0; i < n; i++) { a.hand(s, x, 0.16, { loc: [0.12, 0.28, 0.2], pole: up.pole }); a.hand(s, x + 0.16, 0.16, { loc: [0.12, 0.27, 0.07], pole: up.pole }); x += 0.32; }
    restore(a, st, s, x + 0.05, 0.5); return x + 0.3;
  },
  point(C, a, st, t, p, k) {
    const s = pickHand(a, st, p.hand); if (!s) return t; const tg = C.target(p.at ?? p.to, a, t);
    const goal = tg ? { world: (tt) => { const c = a.approxChest(tt); const w = typeof tg === 'function' ? tg(tt) : tg; const d = [w[0] - c[0], w[1] - c[1] - 0.05, w[2] - c[2]]; const l = Math.hypot(...d) || 1; const r = 0.4 * a.body.scale; return [c[0] + (d[0] / l) * r, c[1] + 0.08 + (d[1] / l) * r, c[2] + (d[2] / l) * r + 0.05]; }, pole: HAND.point.pole } : 'point';
    a.hand(s, t, 0.1, { loc: [0.12, -0.2, 0.04], pole: HAND.hold.pole }); a.hand(s, t + 0.1, 0.25, goal, { ease: 'back' }); a.shape(s, t + 0.15, 'point');
    const h = p.hold ?? 0.9; if (!p.keep) restore(a, st, s, t + 0.35 + h, 0.5); else setRest(st, s, goal, 'point'); return t + 0.45 + (p.keep ? 0 : h * 0.6);
  },
  point_self(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.32, { loc: [0.15, -0.06, -0.12], pole: HAND.chest.pole }, { ease: 'out' }); a.shape(s, t + 0.1, 'point'); a.fxPulse(t, { brow: 0.7, wide: 0.3 }, 0.2, 0.6, 0.4); restore(a, st, s, t + 0.35 + (p.hold ?? 1.0), 0.55); return t + 0.5 + (p.hold ?? 1.0) * 0.7; },
  rub_hands(C, a, st, t, p, k) {
    if (st.hold.L || st.hold.R) return t; const c = [0.2, -0.2, -0.13]; let x = t + 0.4;
    a.hand('R', t, 0.4, { loc: c, pole: HAND.fold.pole }); a.hand('L', t + 0.04, 0.4, { loc: [0.21, -0.21, -0.13], pole: HAND.fold.pole });
    for (let i = 0; i < (p.times ?? 4); i++) { a.hand('R', x, 0.14, { loc: [0.22, -0.18, -0.12], pole: HAND.fold.pole }); a.hand('L', x, 0.14, { loc: [0.19, -0.23, -0.14], pole: HAND.fold.pole }); a.hand('R', x + 0.14, 0.14, { loc: [0.19, -0.22, -0.14], pole: HAND.fold.pole }); a.hand('L', x + 0.14, 0.14, { loc: [0.22, -0.19, -0.12], pole: HAND.fold.pole }); x += 0.28; }
    a.pulse('shrugL', t, t + 0.4, x + 0.3, 0.5, 0); a.pulse('shrugR', t, t + 0.4, x + 0.3, 0.5, 0);
    C.sfx(t + 0.4, 'rub', { dur: x - t - 0.4 }); restore(a, st, 'R', x, 0.6); restore(a, st, 'L', x + 0.05, 0.6); return x + 0.4;
  },
  breathe_on_hands(C, a, st, t, p, k) {
    if (st.hold.L || st.hold.R) return t; const m = [0.17, 0.07, -0.12];
    a.hand('R', t, 0.5, { loc: m, pole: HAND.mouth.pole }); a.hand('L', t + 0.05, 0.5, { loc: [0.18, 0.06, -0.13], pole: HAND.mouth.pole });
    a.pulse('headPitch', t + 0.2, t + 0.55, t + 1.5, 0.12, 0); a.pulse('shrugL', t + 0.2, t + 0.6, t + 1.6, 0.6, 0); a.pulse('shrugR', t + 0.2, t + 0.6, t + 1.6, 0.6, 0);
    a.fxPulse(t + 0.55, { open: 0.4, pucker: 0.5 }, 0.12, 0.55, 0.2); a.puff(t + 0.6, 1.6); a.puff(t + 0.85, 1.2);
    C.sfx(t + 0.55, 'breath', { who: a.id }); restore(a, st, 'R', t + 1.4, 0.6); restore(a, st, 'L', t + 1.45, 0.6); return t + 1.8;
  },
  scratch_head(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.45, 'nape'); let x = t + 0.45; for (let i = 0; i < 3; i++) { a.hand(s, x, 0.12, { loc: [-0.04, 0.23, -0.05], pole: HAND.nape.pole }); a.hand(s, x + 0.12, 0.12, 'nape'); x += 0.24; } a.pulse('headRoll', t + 0.2, t + 0.6, x + 0.4, (s === 'R' ? 1 : -1) * 0.1, 0); restore(a, st, s, x + 0.1, 0.6); return x + 0.4; },
  hand_on_chest(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.45, 'heart'); a.shape(s, t + 0.2, 'open'); const h = p.hold ?? 1.0; if (p.keep) { setRest(st, s, 'heart', 'open'); return t + 0.5; } restore(a, st, s, t + 0.45 + h, 0.6); return t + 0.6 + h * 0.6; },
  cover_mouth(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.22, 'mouth', { ease: 'out' }); a.shape(s, t + 0.1, 'open'); const h = p.hold ?? 1.0; restore(a, st, s, t + 0.25 + h, 0.6); return t + 0.4 + h * 0.6; },
  wipe_eye(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.45, 'eye'); a.hand(s, t + 0.5, 0.25, { loc: [0.16, 0.2, -0.02], pole: HAND.eye.pole }); a.hand(s, t + 0.8, 0.2, 'eye'); a.hand(s, t + 1.05, 0.25, { loc: [0.16, 0.2, -0.02], pole: HAND.eye.pole }); a.pulse('headPitch', t + 0.2, t + 0.5, t + 1.6, 0.14, 0); a.fxPulse(t + 0.4, { lid: 0.7 }, 0.1, 0.8, 0.2); restore(a, st, s, t + 1.35, 0.6); return t + 1.7; },
  facepalm(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.3, 'brow', { ease: 'out' }); a.shape(s, t + 0.1, 'open'); a.pulse('headPitch', t + 0.1, t + 0.4, t + 1.6, 0.2, 0); a.fxPulse(t + 0.2, { lid: 0.9 }, 0.1, 0.9, 0.2); restore(a, st, s, t + 1.3, 0.6); return t + 1.6; },
  think(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (s) { a.hand(s, t, 0.5, 'chin'); } a.key('headRoll', t, t + 0.5, 0.08); const h = p.hold ?? 1.2; const up = (tt) => { const hd = a.approxHead(tt); return [hd[0] + 0.8, hd[1] + 0.9, hd[2] + 2]; }; a.tr.gazeE.to(t + 0.2, t + 0.4, up, 'out'); if (st.attnFn !== undefined) a.tr.gazeE.to(t + 0.5 + h, t + 0.7 + h, st.attnFn, 'out'); a.key('headRoll', t + 0.5 + h, t + 1.0 + h, 0); if (s) restore(a, st, s, t + 0.5 + h, 0.6); return t + 0.7 + h; },
  clench(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t, 0.25, 'fist'); a.shape(s, t + 0.1, 'fist'); if (p.keep) setRest(st, s, 'fist', 'fist'); else restore(a, st, s, t + 0.3 + (p.hold ?? 1.2), 0.5); } a.pulse('shrugL', t, t + 0.25, t + 0.5 + (p.hold ?? 1.2), 0.55, 0); a.pulse('shrugR', t, t + 0.25, t + 0.5 + (p.hold ?? 1.2), 0.55, 0); return t + 0.5; },
  shiver(C, a, st, t, p, k) { let x = t; a.pulse('shrugL', t, t + 0.2, t + 1.3, 0.8, 0); a.pulse('shrugR', t, t + 0.2, t + 1.3, 0.8, 0); for (let i = 0; i < 6; i++) { a.key('side', x, x + 0.07, 0.022 * k * (i % 2 ? 1 : -1), 'linear'); x += 0.14; } a.key('side', x, x + 0.15, 0); return t + 1.1; },
  laugh(C, a, st, t, p, k) {
    const n = Math.round(4 * (p.amount ?? 1)) + 2; let x = t + 0.15; a.fxPulse(t, { open: 0.6 * k, smile: 0.5, squint: 0.7, smileEye: 1, lid: 0.5, teeth: 1 }, 0.15, n * 0.2, 0.4);
    a.pulse('headPitch', t, t + 0.25, x + n * 0.2 + 0.3, -0.13 * k, 0);
    for (let i = 0; i < n; i++) { a.key('shrugL', x, x + 0.08, 0.7 * k, 'out'); a.key('shrugR', x, x + 0.08, 0.7 * k, 'out'); a.key('shrugL', x + 0.08, x + 0.2, 0.1); a.key('shrugR', x + 0.08, x + 0.2, 0.1); a.key('hipDy', x, x + 0.08, 0.008, 'out'); a.key('hipDy', x + 0.08, x + 0.2, 0); x += 0.2; }
    a.key('shrugL', x, x + 0.3, 0); a.key('shrugR', x, x + 0.3, 0); C.sfx(t + 0.1, 'laugh', { who: a.id, dur: n * 0.2 }); return x + 0.2;
  },
  chuckle(C, a, st, t, p, k) { return G.laugh(C, a, st, t, { amount: 0.35 }, 0.5); },
  startle(C, a, st, t, p, k) {
    a.fxPulse(t, { wide: 1, brow: 1, open: 0.4 * k, mouthW: -0.3 }, 0.08, 0.45, 0.5);
    a.key('lean', t, t + 0.12, -0.11 * k, 'out'); a.key('lean', t + 0.45, t + 1.0, 0); a.pulse('shrugL', t, t + 0.1, t + 0.9, 1.1 * k, 0); a.pulse('shrugR', t, t + 0.1, t + 0.9, 1.1 * k, 0); a.pulse('hipDy', t, t + 0.1, t + 0.5, 0.02 * k, 0);
    for (const s of ['L', 'R']) if (!st.hold[s] && restGoal(st, s) === 'hang') { a.hand(s, t, 0.12, { loc: [0.1, -0.24, 0.14], pole: HAND.out.pole }, { ease: 'out' }); a.shape(s, t + 0.03, 'open'); restore(a, st, s, t + 0.55, 0.6); }
    a.blinks.push(t + 0.5); return t + 0.6;
  },
  lean_in(C, a, st, t, p, k) { a.key('lean', t, t + 0.5, 0.2 * k); a.key('headPitch', t, t + 0.5, -0.06); if (!p.keep) { const h = p.hold ?? 1.0; a.key('lean', t + 0.5 + h, t + 1.1 + h, 0); a.key('headPitch', t + 0.5 + h, t + 1.0 + h, 0); return t + 0.6 + h * 0.6; } return t + 0.5; },
  lean_back(C, a, st, t, p, k) { a.key('lean', t, t + 0.45, -0.1 * k); a.key('bend', t, t + 0.45, -0.04); if (!p.keep) { const h = p.hold ?? 0.9; a.key('lean', t + 0.45 + h, t + 1.0 + h, 0); a.key('bend', t + 0.45 + h, t + 1.0 + h, 0); } return t + 0.5; },
  peek(C, a, st, t, p, k) { // 探身看（看对方藏着的东西）
    const tg = C.target(p.at ?? p.to, a, t); if (tg) a.gazeAt(t, tg, { headW: 0.6, eyeDur: 0.12 }); const h = p.hold ?? 0.6; const sd = wrapPi(a.tr.face.last().v) >= 0 ? -1 : 1;
    a.key('lean', t + 0.1, t + 0.65, 0.38 * k); a.key('side', t + 0.15, t + 0.65, 0.14 * k * sd); a.key('hipDy', t + 0.15, t + 0.65, -0.05 * k); a.key('bend', t + 0.15, t + 0.65, -0.1 * k); a.key('headYaw', t + 0.2, t + 0.65, 0.15 * sd);
    const x = t + 0.7 + h; a.key('lean', x, x + 0.6, 0.03); a.key('side', x, x + 0.6, 0); a.key('hipDy', x, x + 0.55, 0); a.key('bend', x, x + 0.6, 0); a.key('headYaw', x, x + 0.5, 0); return x + 0.3;
  },
  look_around(C, a, st, t, p, k) { const hd = (tt) => a.approxHead(tt); const L = (tt) => { const h = hd(tt); return [h[0] - 6, h[1], h[2] + 2]; }, R = (tt) => { const h = hd(tt); return [h[0] + 6, h[1], h[2] + 2]; }; a.gazeAt(t, L, { headW: 0.8, headDur: 0.5 }); a.gazeAt(t + 0.85, R, { headW: 0.8, headDur: 0.6 }); if (st.attnFn !== undefined) a.gazeAt(t + 1.8, st.attnFn, { headW: 0.75 }); return t + 2.0; },
  check_watch(C, a, st, t, p, k) { const s = st.hold.L ? (st.hold.R ? null : 'R') : 'L'; if (!s) return t; a.hand(s, t, 0.45, { loc: [0.2, -0.1, -0.1], pole: HAND.hold.pole }); const w = (tt) => a.handPos(s, tt); a.gazeAt(t + 0.2, w, { headW: 0.85 }); const h = p.hold ?? 0.9; if (st.attnFn !== undefined) a.gazeAt(t + 0.6 + h, st.attnFn, { headW: 0.75 }); restore(a, st, s, t + 0.6 + h, 0.6); return t + 0.9 + h; },
  cross_arms(C, a, st, t, p, k) { if (st.hold.L || st.hold.R) return t; a.hand('R', t, 0.5, 'fold'); a.hand('L', t + 0.06, 0.5, { loc: [0.17, -0.19, -0.2], pole: HAND.fold.pole }); setRest(st, 'R', 'fold'); setRest(st, 'L', { loc: [0.17, -0.19, -0.2], pole: HAND.fold.pole }); return t + 0.6; },
  hands_on_hips(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t, 0.45, 'hip'); setRest(st, s, 'hip'); } return t + 0.5; },
  hands_behind(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t, 0.5, 'behind'); setRest(st, s, 'behind'); } return t + 0.55; },
  hands_in_pockets(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t, 0.5, 'pocket'); setRest(st, s, 'pocket'); } return t + 0.55; },
  relax(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { setRest(st, s, 'hang', 'relaxed'); restore(a, st, s, t, 0.6); } a.key('lean', t, t + 0.6, 0); a.key('bend', t, t + 0.6, 0); a.key('headPitch', t, t + 0.6, 0); a.key('headRoll', t, t + 0.6, 0); return t + 0.6; },
  hang_head(C, a, st, t, p, k) { a.key('headPitch', t, t + 0.7, 0.3 * k); a.key('bend', t, t + 0.7, 0.1 * k); a.tr.headW.to(t, t + 0.5, 0.2); return t + 0.7; },
  straighten(C, a, st, t, p, k) { a.key('headPitch', t, t + 0.5, 0); a.key('bend', t, t + 0.6, -0.02); a.key('lean', t, t + 0.6, 0); a.pulse('shrugL', t, t + 0.3, t + 0.9, 0.3, -0.1); a.pulse('shrugR', t, t + 0.3, t + 0.9, 0.3, -0.1); a.tr.headW.to(t, t + 0.5, 0.75); return t + 0.6; },
  slump(C, a, st, t, p, k) { a.key('bend', t, t + 0.8, 0.2 * k); a.key('shrugL', t, t + 0.8, -0.6 * k); a.key('shrugR', t, t + 0.8, -0.6 * k); a.key('headPitch', t, t + 0.8, 0.16 * k); return t + 0.8; },
  puff_chest(C, a, st, t, p, k) { a.key('lean', t, t + 0.4, -0.05); a.key('bend', t, t + 0.4, -0.06); a.key('shrugL', t, t + 0.4, -0.3); a.key('shrugR', t, t + 0.4, -0.3); a.key('headPitch', t, t + 0.4, -0.08); return t + 0.5; },
  clap(C, a, st, t, p, k) { if (st.hold.L || st.hold.R) return t; let x = t + 0.3; a.hand('R', t, 0.3, { loc: [0.24, -0.08, -0.06], pole: HAND.hold.pole }); a.hand('L', t, 0.3, { loc: [0.24, -0.08, -0.06], pole: HAND.hold.pole }); for (const s of ['L', 'R']) a.shape(s, t + 0.1, 'open'); for (let i = 0; i < (p.times ?? 4); i++) { for (const s of ['L', 'R']) { a.hand(s, x, 0.09, { loc: [0.24, -0.08, -0.15], pole: HAND.hold.pole }, { ease: 'in' }); a.hand(s, x + 0.09, 0.13, { loc: [0.24, -0.08, -0.05], pole: HAND.hold.pole }, { ease: 'out' }); } C.sfx(x + 0.09, 'clap'); x += 0.22; } restore(a, st, 'R', x, 0.5); restore(a, st, 'L', x, 0.5); return x + 0.3; },
  jump(C, a, st, t, p, k) { if (st.sit) return t; const n = p.times ?? 1; let x = t; for (let i = 0; i < n; i++) { a.key('hipDy', x, x + 0.16, -0.06 * k, 'out'); a.key('hipDy', x + 0.16, x + 0.3, 0.01, 'out'); a.key('y', x + 0.16, x + 0.36, 0.11 * k, 'out'); a.key('y', x + 0.36, x + 0.55, 0, 'in'); a.key('hipDy', x + 0.55, x + 0.63, -0.045 * k, 'out'); a.key('hipDy', x + 0.63, x + 0.85, 0); C.sfx(x + 0.56, 'step', { who: a.id, k: 1.3 }); x += 0.72; } return x + 0.15; },
  cheer(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t + 0.1, 0.3, 'up', { ease: 'back' }); a.shape(s, t + 0.2, 'open'); restore(a, st, s, t + 1.2, 0.6); } a.fxPulse(t, { smile: 0.6, open: 0.5, squint: 0.4 }, 0.15, 1.0, 0.4); return G.jump(C, a, st, t, { times: p.times ?? 1 }, k) + 0.3; },
  stomp(C, a, st, t, p, k) { a.pulse('hipDy', t, t + 0.12, t + 0.5, -0.04 * k, 0); a.pulse('lean', t, t + 0.12, t + 0.6, 0.08 * k, 0); a.pulse('shrugL', t, t + 0.12, t + 0.7, 0.6, 0); a.pulse('shrugR', t, t + 0.12, t + 0.7, 0.6, 0); C.sfx(t + 0.12, 'step', { who: a.id, k: 1.6 }); return t + 0.6; },
  beckon(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.35, { loc: [0.3, -0.08, 0.06], pole: HAND.offer.pole }); a.shape(s, t + 0.1, 'open'); let x = t + 0.35; for (let i = 0; i < 2; i++) { a.hand(s, x, 0.18, { loc: [0.2, -0.02, 0.03], pole: HAND.offer.pole }); a.hand(s, x + 0.18, 0.2, { loc: [0.3, -0.08, 0.06], pole: HAND.offer.pole }); x += 0.4; } restore(a, st, s, x, 0.5); return x + 0.3; },
  stop_hand(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.25, 'stop', { ease: 'back' }); a.shape(s, t + 0.08, 'open'); const h = p.hold ?? 1.0; restore(a, st, s, t + 0.3 + h, 0.5); return t + 0.4 + h * 0.5; },
  hide_face(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t, 0.35, { loc: [0.17, 0.17, -0.11], pole: HAND.eye.pole }); a.shape(s, t + 0.1, 'open'); restore(a, st, s, t + 0.4 + (p.hold ?? 1.2), 0.6); } a.pulse('headPitch', t, t + 0.35, t + 0.8 + (p.hold ?? 1.2), 0.18, 0); return t + 0.5 + (p.hold ?? 1.2) * 0.6; },
  // 手里有东西时的"抱紧"：拿着的那只手把它收到胸前，另一只手（空着的话）兜住
  clutch(C, a, st, t, p, k) { const s = st.hold.R ? 'R' : st.hold.L ? 'L' : null; if (!s) return G.hug_self(C, a, st, t, p, k); const o = other(s); const h = p.hold ?? 1.4;
    a.hand(s, t, 0.4, { loc: [0.17, -0.1, -0.13], pole: HAND.fold.pole }, { ease: 'out', grip: 1 }); if (!st.hold[o]) { a.hand(o, t + 0.06, 0.42, { loc: [0.19, -0.26, -0.17], pole: HAND.fold.pole }, { ease: 'out' }); a.shape(o, t + 0.2, 'open'); }
    a.key('shrugL', t, t + 0.4, 0.7); a.key('shrugR', t, t + 0.4, 0.7); a.pulse('lean', t, t + 0.4, t + 0.9 + h, 0.07, 0); a.pulse('twist', t, t + 0.45, t + 0.9 + h, (s === 'R' ? 1 : -1) * 0.16, 0);
    if (p.keep) { setRest(st, s, { loc: [0.17, -0.1, -0.13], pole: HAND.fold.pole }); return t + 0.5; }
    restore(a, st, s, t + 0.4 + h, 0.7); if (!st.hold[o]) restore(a, st, o, t + 0.4 + h, 0.7); a.key('shrugL', t + 0.4 + h, t + 1.0 + h, 0); a.key('shrugR', t + 0.4 + h, t + 1.0 + h, 0); return t + 0.5 + h * 0.7; },
  hug_self(C, a, st, t, p, k) { if (st.hold.L || st.hold.R) return G.clutch(C, a, st, t, p, k); a.hand('R', t, 0.5, { loc: [0.14, -0.14, -0.26], pole: HAND.fold.pole }); a.hand('L', t + 0.05, 0.5, { loc: [0.15, -0.17, -0.26], pole: HAND.fold.pole }); a.key('shrugL', t, t + 0.5, 0.6); a.key('shrugR', t, t + 0.5, 0.6); if (p.keep) { setRest(st, 'R', { loc: [0.14, -0.14, -0.26], pole: HAND.fold.pole }); setRest(st, 'L', { loc: [0.15, -0.17, -0.26], pole: HAND.fold.pole }); return t + 0.6; } const h = p.hold ?? 1.2; restore(a, st, 'R', t + 0.5 + h, 0.6); restore(a, st, 'L', t + 0.5 + h, 0.6); a.key('shrugL', t + 0.5 + h, t + 1.1 + h, 0); a.key('shrugR', t + 0.5 + h, t + 1.1 + h, 0); return t + 0.6 + h * 0.6; },
  fidget(C, a, st, t, p, k) { if (st.hold.L || st.hold.R) return t; const c = [0.19, -0.24, -0.13]; a.hand('R', t, 0.4, { loc: c, pole: HAND.fold.pole }); a.hand('L', t + 0.05, 0.4, { loc: [0.2, -0.25, -0.13], pole: HAND.fold.pole }); let x = t + 0.5; for (let i = 0; i < 3; i++) { a.hand('R', x, 0.25, { loc: [0.2, -0.22, -0.11], pole: HAND.fold.pole }); a.hand('R', x + 0.25, 0.25, { loc: c, pole: HAND.fold.pole }); x += 0.5; } if (!p.keep) { restore(a, st, 'R', x, 0.6); restore(a, st, 'L', x, 0.6); } else { setRest(st, 'R', { loc: c, pole: HAND.fold.pole }); setRest(st, 'L', { loc: [0.2, -0.25, -0.13], pole: HAND.fold.pole }); } return x + 0.2; },
  crouch(C, a, st, t, p, k) { t = Math.max(t, a._settleEnd || 0); a.key('crouchDy', t, t + 0.6, -0.2 * k); a.key('lean', t, t + 0.6, 0.3 * k); st.crouch = true; return t + 0.6; },
  rise(C, a, st, t, p, k) { a.key('crouchDy', t, t + 0.6, 0); a.key('lean', t, t + 0.6, 0); st.crouch = false; return t + 0.6; },
  yawn(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand); a.fxPulse(t, { open: 0.9, lid: 0.85, brow: 0.3, mouthW: -0.2 }, 0.5, 0.9, 0.5); a.pulse('headPitch', t, t + 0.6, t + 1.9, -0.1, 0); if (s) { a.hand(s, t + 0.2, 0.4, 'mouth'); restore(a, st, s, t + 1.5, 0.6); } return t + 2.0; },
  stretch(C, a, st, t, p, k) { for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t, 0.6, 'up'); restore(a, st, s, t + 1.4, 0.7); } a.pulse('lean', t, t + 0.6, t + 1.9, -0.08, 0); a.fxPulse(t + 0.3, { lid: 0.8, smile: 0.2 }, 0.3, 0.8, 0.4); return t + 2.0; },
  drink(C, a, st, t, p, k) { const s = st.hold.R ? 'R' : st.hold.L ? 'L' : null; if (!s) return t; a.hand(s, t, 0.5, 'mouth'); a.pulse('headPitch', t + 0.4, t + 0.8, t + 1.5, -0.12, 0); a.fxPulse(t + 0.45, { lid: 0.5, pucker: 0.4 }, 0.1, 0.7, 0.2); restore(a, st, s, t + 1.3, 0.6); C.sfx(t + 0.6, 'sip'); return t + 1.8; },
  eat(C, a, st, t, p, k) { const s = pickHand(a, st, p.hand) || 'R'; a.hand(s, t, 0.45, 'mouth'); a.fxPulse(t + 0.35, { open: 0.6 }, 0.1, 0.15, 0.1); let x = t + 0.7; for (let i = 0; i < 4; i++) { a.fxPulse(x, { open: 0.18, pucker: 0.3, mouthW: -0.1 }, 0.08, 0.05, 0.1); x += 0.26; } restore(a, st, s, t + 0.75, 0.5); return x; },
  // —— 第二批：喜剧 / 悬疑 / 雨天需要的 ——
  sneeze(C, a, st, t, p, k) { // 预备（仰头、眯眼、吸气）→ 猛地一下 → 缓回来
    a.key('headPitch', t, t + 0.5, -0.16 * k, 'inOut'); a.fxPulse(t, { lid: 0.55, brow: 0.5, open: 0.25 }, 0.35, 0.2, 0.1); a.key('shrugL', t, t + 0.5, 0.8); a.key('shrugR', t, t + 0.5, 0.8); a.key('bend', t, t + 0.5, -0.05);
    const x = t + 0.62; a.key('headPitch', x, x + 0.09, 0.26 * k, 'out'); a.key('lean', x, x + 0.1, 0.2 * k, 'out'); a.key('bend', x, x + 0.1, 0.16 * k, 'out'); a.fxPulse(x, { lid: 1, open: 0.5, pucker: 0.2, squint: 1 }, 0.05, 0.25, 0.3); a.pulse('hipDy', x, x + 0.1, x + 0.5, -0.03, 0);
    a.key('shrugL', x, x + 0.12, -0.2); a.key('shrugR', x, x + 0.12, -0.2); a.puff(x + 0.02, 1.2); C.sfx(x, 'sneeze', { who: a.id });
    a.key('headPitch', x + 0.4, x + 1.0, 0); a.key('lean', x + 0.4, x + 1.0, 0); a.key('bend', x + 0.4, x + 1.0, 0); a.key('shrugL', x + 0.4, x + 1.0, 0); a.key('shrugR', x + 0.4, x + 1.0, 0);
    const s = !st.hold.L ? 'L' : !st.hold.R ? 'R' : null; if (s && p.rub !== false) { a.hand(s, x + 0.5, 0.35, 'mouth'); a.pulse('headRoll', x + 0.8, x + 0.95, x + 1.3, 0.05, 0); restore(a, st, s, x + 1.35, 0.5); return x + 1.6; }
    return x + 1.0;
  },
  raise(C, a, st, t, p, k) { // 把手里的东西（或空手）高高举起，保持到 lower
    const s = p.hand || (st.hold.R ? 'R' : st.hold.L ? 'L' : pickHand(a, st)); if (!s) return t;
    a.pulse('lean', t, t + 0.15, t + 0.5, 0.05, 0); a.hand(s, t + 0.08, 0.3, 'up', { ease: 'out', grip: 1 }); a.shape(s, t + 0.1, st.hold[s] ? 'fist' : 'open'); setRest(st, s, 'up'); a.key('shrug' + s, t, t + 0.3, 0.7); st.raised = s; return t + 0.45;
  },
  lower(C, a, st, t, p, k) { // 放下举着的手 / 收起所有保持的手势
    for (const s of ['L', 'R']) { setRest(st, s, st.hold[s] ? (st.rest[s] === 'umbrella' ? 'umbrella' : 'hold') : 'hang', 'relaxed'); restore(a, st, s, t, p.dur ?? 0.7); a.key('shrug' + s, t, t + 0.5, 0); }
    st.raised = null; return t + (p.dur ?? 0.7);
  },
  swing(C, a, st, t, p, k) { // 抡下去（举着的东西）——打空或及时刹住
    const s = st.raised || (st.hold.R ? 'R' : st.hold.L ? 'L' : pickHand(a, st)); if (!s) return t;
    if (st.rest[s] !== 'up') { a.hand(s, t, 0.22, 'up', { ease: 'out', grip: 1 }); t += 0.25; }
    a.key('lean', t, t + 0.14, 0.22 * k, 'in'); a.hand(s, t, 0.14, { loc: [0.36, 0.0, 0.0], pole: [-0.2, -0.8, 0.5] }, { ease: 'in', grip: 1 }); a.pulse('hipDy', t, t + 0.14, t + 0.6, -0.04, 0); C.sfx(t + 0.05, 'whoosh');
    a.key('lean', t + 0.5, t + 1.0, 0.03); const g = st.hold[s] ? 'hold' : 'hang'; setRest(st, s, g); restore(a, st, s, t + 0.55, 0.6); a.key('shrug' + s, t + 0.3, t + 0.8, 0); st.raised = null; return t + 0.7;
  },
  cover_head(C, a, st, t, p, k) { // 把手里的东西（书、包）或双手顶在头上挡雨，保持到 lower
    const s = st.hold.R ? 'R' : st.hold.L ? 'L' : null; const goal = { loc: [0.1, 0.4, 0.0], pole: [-0.3, -0.3, 1] };
    for (const h of (s ? [s] : ['L', 'R'])) { a.hand(h, t, 0.4, goal, { grip: 1 }); setRest(st, h, goal); a.shape(h, t + 0.1, st.hold[h] ? 'fist' : 'flat'); a.key('shrug' + h, t, t + 0.4, 0.8); }
    a.key('headPitch', t, t + 0.4, 0.1); return t + 0.45;
  },
  duck(C, a, st, t, p, k) { // 深蹲躲起来（躲在家具后面），保持到 rise / pop_up
    t = Math.max(t, a._settleEnd || 0); /* 等走路收步的小缓冲结束，否则两者写同一条轨会互相覆盖 */ const d = p.depth ?? 0.4 * k; /* depth（米）：0.4 露出头，0.7 整个人缩到沙发/桌子后面 */ const lk = clamp(1.3 - d, 0.35, 1);
    a.key('crouchDy', t, t + 0.5, -d, 'inOut'); a.key('lean', t, t + 0.5, 0.42 * k * lk); a.key('bend', t, t + 0.5, 0.2 * k * lk); a.key('headPitch', t + 0.1, t + 0.5, -0.12); a.key('shrugL', t, t + 0.5, 0.7); a.key('shrugR', t, t + 0.5, 0.7); st.crouch = true; st.crouchDepth = d; return t + 0.55;
  },
  peek_over(C, a, st, t, p, k) { // 蹲着的时候，从遮挡物上沿慢慢探出半个头看一眼，再缩回去
    const d0 = st.crouchDepth ?? 0.4; const up = p.depth ?? Math.max(0.25, d0 - 0.3); const h = p.hold ?? 1.2;
    a.key('crouchDy', t, t + 0.5, -up, 'inOut'); a.key('headPitch', t, t + 0.4, 0.05); a.fxPulse(t + 0.2, { wide: 0.5, brow: 0.5 }, 0.2, h, 0.3);
    a.key('crouchDy', t + 0.5 + h, t + 0.5 + h + 0.25, -d0, 'in'); a.key('headPitch', t + 0.5 + h, t + 0.8 + h, -0.12); return t + 0.8 + h;
  },
  pop_up(C, a, st, t, p, k) { // 猛地站起来（"惊喜！"），双手张开
    a.key('crouchDy', t, t + 0.3, 0.02, 'inOut'); a.key('crouchDy', t + 0.3, t + 0.6, 0); a.key('lean', t, t + 0.3, -0.05, 'inOut'); a.key('lean', t + 0.5, t + 0.9, 0); a.key('bend', t, t + 0.22, 0, 'out'); a.key('headPitch', t, t + 0.2, 0); a.key('shrugL', t, t + 0.2, 0.3); a.key('shrugR', t, t + 0.2, 0.3); a.key('shrugL', t + 0.8, t + 1.2, 0); a.key('shrugR', t + 0.8, t + 1.2, 0);
    for (const s of ['L', 'R']) if (!st.hold[s]) { a.hand(s, t + 0.06, 0.4, { loc: [0.1, 0.3, 0.26], pole: HAND.wave.pole }, { ease: 'out' }); a.shape(s, t + 0.05, 'open'); restore(a, st, s, t + 0.3 + (p.hold ?? 0.9), 0.6); }
    st.crouch = false; return t + 0.5;
  },
  demand(C, a, st, t, p, k) { // 伸出一只手，掌心向上："给我。" 保持 hold 秒
    const s = pickHand(a, st, p.hand); if (!s) return t; a.hand(s, t, 0.4, 'offer', { ease: 'out' }); a.shape(s, t + 0.1, 'flat'); const h = p.hold ?? 1.4; a.pulse('lean', t, t + 0.4, t + 0.4 + h, 0.06, 0); restore(a, st, s, t + 0.45 + h, 0.6); return t + 0.5 + h * 0.4;
  },
  listen(C, a, st, t, p, k) { // 侧耳听：停住、头微偏、眼睛转向一边
    const h = p.hold ?? 1.2; const sd = p.side === 'left' ? -1 : 1; a.pulse('headRoll', t, t + 0.3, t + 0.3 + h, 0.09 * sd, 0); a.pulse('headYaw', t, t + 0.3, t + 0.3 + h, -0.22 * sd, 0); a.fxPulse(t, { brow: 0.5, wide: 0.3 }, 0.2, h, 0.3); a.tr.energy.to(t, t + 0.15, 0.2); a.tr.energy.to(t + h, t + h + 0.5, 1); return t + 0.4 + h * 0.6;
  },
  freeze(C, a, st, t, p, k) { const h = p.hold ?? 1.0; a.tr.energy.to(t, t + 0.1, 0); a.tr.energy.to(t + h, t + h + 0.5, 1); return t + 0.2; },
  tremble(C, a, st, t, p, k) { let x = t; const n = Math.round((p.hold ?? 1.2) / 0.1); for (let i = 0; i < n; i++) { a.key('hipSide', x, x + 0.05, 0.006 * k * (i % 2 ? 1 : -1), 'linear'); a.key('shrugL', x, x + 0.05, 0.4 + 0.15 * (i % 2), 'linear'); a.key('shrugR', x, x + 0.05, 0.4 + 0.15 * ((i + 1) % 2), 'linear'); x += 0.1; } a.key('hipSide', x, x + 0.1, 0); a.key('shrugL', x, x + 0.3, 0); a.key('shrugR', x, x + 0.3, 0); return t + 0.4; },
};
const G_ALIAS = { nod_yes: 'nod', shake_head: 'shake', head_shake: 'shake', head_tilt: 'tilt', breathe: 'deep_breath', exhale: 'sigh', bow_head: 'hang_head', lower_head: 'hang_head', look_down: 'hang_head', flinch: 'startle', gasp: 'startle', surprise: 'startle', jump_up: 'jump', hop: 'jump', applaud: 'clap', arms_crossed: 'cross_arms', fold_arms: 'cross_arms', scratch: 'scratch_head', touch_chest: 'hand_on_chest', wipe_tears: 'wipe_eye', wipe_tear: 'wipe_eye', giggle: 'chuckle', warm_hands: 'breathe_on_hands', blow_hands: 'breathe_on_hands', rub: 'rub_hands', watch: 'check_watch', lean_forward: 'lean_in', lean_away: 'lean_back', hand_on_hip: 'hands_on_hips', pockets: 'hands_in_pockets', fist: 'clench', clench_fists: 'clench', stand_tall: 'straighten', droop: 'slump', sag: 'slump', squat: 'crouch', kneel: 'crouch', stand_up_straight: 'rise', shudder: 'shiver', shake_body: 'tremble', wave_hand: 'wave', beckoning: 'beckon', halt: 'stop_hand', cover_face: 'hide_face' };
export const GESTURES = Object.keys(G);

// ---------- 动作片段 ----------
// chan: 占用的通道（同一通道上的动作不会重叠）；block: 默认是否"占时间"（后续动作等它做完）
export const CLIPS = {
  wait: { chan: 'none', block: true, fn(C, a, st, t, p) { return t + (p.dur ?? p.seconds ?? 1); } },

  look: { chan: 'gaze', block: false, fn(C, a, st, t, p) {
    const m = p.manner || 'normal'; const spec = p.at ?? p.to ?? p.target; const tg = C.target(spec, a, t); if (tg === undefined) return t;
    const prev = st.attnFn === undefined ? null : st.attnFn;
    if (m === 'glance') { a.glance(t, tg, prev, p.hold ?? 0.55); a.tr.gazeH.to(t + 0.05, t + 0.3, tg, 'inOut'); a.tr.gazeH.to(t + 0.3 + (p.hold ?? 0.55), t + 0.8 + (p.hold ?? 0.55), prev, 'inOut'); a.tr.headW.pulse(t + 0.05, t + 0.3, t + 0.9 + (p.hold ?? 0.55), 0.3, a.tr.headW.last().v); a.blinks.push(t + 0.02, t + 0.2 + (p.hold ?? 0.55)); C.markLook(a.id, t, t + 1.0 + (p.hold ?? 0.55)); return t + 0.3; }
    if (m === 'sneak') { a.tr.gazeE.to(t, t + 0.14, tg, 'out'); C.markLook(a.id, t, t + 1.5); st.attn = spec; st.eyesOnly = true; return t + 0.2; }
    const o = { slow: { eyeDur: 0.3, headDelay: 0.2, headDur: 1.0 }, quick: { eyeDur: 0.09, headDelay: 0.05, headDur: 0.3 }, stare: { headW: 0.9 } }[m] || {};
    a.gazeAt(t, tg, { headW: p.head ?? 0.75, ...o });
    if (a.tr.headPitch.last().v) a.key('headPitch', t, t + 0.5, 0);
    st.attn = spec; st.attnFn = tg; st.avoid = null; st.eyesOnly = false;
    C.turnIfNeeded(a, st, t, tg, p.turn);
    C.markLook(a.id, t, t + 1.5);
    return t + (m === 'slow' ? 0.9 : 0.35);
  } },

  avoid: { chan: 'gaze', block: false, fn(C, a, st, t, p) { // 躲开某人的目光：看向地面、偏离对方
    const id = p.from ?? p.who2 ?? p.at; const o = C.actors[id];
    const tg = (tt) => { const me = a.path.at(tt); const h = a.approxHead(tt); let dx = -0.5; if (o) dx = -sgn(o.path.at(tt).x - me.x) * 0.25; return [me.x + dx * 1.6, p.up ? h[1] + 0.3 : 0.05, me.z + 2.2]; };
    a.gazeAt(t, tg, { headW: 0.55, headDur: 0.6 }); st.attn = 'away'; st.attnFn = tg; st.avoid = id || true; C.markLook(a.id, t, t + 2.5); return t + 0.5;
  } },

  feel: { chan: 'emo', block: false, fn(C, a, st, t, p) {
    let spec = p.emo ?? p.emotion ?? p.mood; if (spec == null) return t;
    if (typeof spec === 'string') spec = { [spec]: p.level ?? 1 };
    const ok = {}; for (const k in spec) { const n = emoName(k); if (n) ok[n] = (ok[n] || 0) + spec[k]; else C.warn(`未知情绪 "${k}"（${a.id}），已忽略`); }
    const dur = { slow: 1.5, normal: 0.65, quick: 0.25 }[p.speed || 'normal'] ?? 0.65;
    a.emote(t, ok, dur, p.speed === 'quick' ? 'out' : 'inOut'); st.emo = ok; return t + Math.min(dur, 0.4);
  } },

  say: { chan: 'voice', block: true, fn(C, a, st, t, p) {
    const text = String(p.text ?? p.line ?? ''); if (!text) return t;
    const tone = p.tone || p.manner || 'normal';
    const pace = { slow: 0.82, hesitant: 0.85, soft: 0.92, whisper: 0.9, normal: 1, quick: 1.2, fast: 1.25, loud: 1.0, shout: 1.0, cold: 0.95, shaky: 0.88 }[tone] ?? 1;
    if (p.emo) CLIPS.feel.fn(C, a, st, t - 0.15, { emo: p.emo, level: p.level, speed: 'normal' });
    if (tone === 'hesitant') t += 0.35;
    const plan = speechPlan(text, pace * (a.def.voice?.pace ?? 1)); const amp = { whisper: 0.5, soft: 0.75, loud: 1.25, shout: 1.5, cold: 0.8 }[tone] ?? 1; const acc = amp * (a.per?.talk ?? 1); // 身体重音：语气 × 个性
    // 说话前的一口气
    a.pulse('shrugL', t - 0.22, t - 0.04, t + 0.4, 0.3, 0); a.pulse('shrugR', t - 0.22, t - 0.04, t + 0.4, 0.3, 0);
    // 口型：每个音节一个开合
    const Z = { open: 0, mouthW: 0, pucker: 0 };
    for (const s of plan.syl) { const v = VISEME[s.ch.codePointAt(0) % VISEME.length]; const x = t + s.t; a.tr.mouth.to(x, x + s.d * 0.42, { open: v.open * amp, mouthW: v.mouthW, pucker: v.pucker }, 'out'); a.tr.mouth.to(x + s.d * 0.5, x + s.d * 0.98, { open: v.open * amp * 0.25, mouthW: v.mouthW * 0.5, pucker: v.pucker * 0.5 }, 'inOut'); }
    for (const ph of plan.phrases) { a.tr.mouth.to(t + ph.t1, t + ph.t1 + 0.12, Z, 'out');
      // 每个短句开头：头轻轻一点、眉一抬（说话的重音）
      a.pulse('headPitch', t + ph.t0, t + ph.t0 + 0.14, t + ph.t0 + 0.5, 0.05 * acc, 0); a.fxPulse(t + ph.t0, { brow: 0.22 * acc }, 0.12, 0.2, 0.3);
      if (ph.end === '？' || ph.end === '?') { a.pulse('headRoll', t + ph.t1 - 0.25, t + ph.t1 + 0.05, t + ph.t1 + 0.8, 0.07, 0); a.fxPulse(t + ph.t1 - 0.2, { brow: 0.5 }, 0.15, 0.35, 0.4); }
      if (ph.end === '！' || ph.end === '!') a.pulse('lean', t + ph.t0, t + ph.t0 + 0.2, t + ph.t1 + 0.4, 0.05 * acc, 0);
      if (C.cold) a.puff(t + ph.t0 + 0.1, 0.8 * amp);
    }
    if (tone === 'shaky') G.tremble(C, a, st, t, { hold: plan.dur }, 0.6);
    const end = t + plan.dur;
    // 说话的人：开口前看向对方（除非正在躲避目光）
    const to = p.to; if (to && C.actors[to] && !st.avoid && !C.lookedRecently(a.id, t - 0.6, t + 0.2)) { a.gazeAt(t - 0.12, C.target(to, a, t), { headW: 0.75 }); st.attn = to; st.attnFn = C.target(to, a, t); }
    C.subs.push({ t0: t - 0.05, t1: end + 0.45, text, who: a.id });
    C.says.push({ who: a.id, to, t0: t, t1: end, text, tone, plan });
    return end + 0.12;
  } },

  // —— 移动 ——
  walk: { chan: 'loco', block: true, fn(C, a, st, t, p) {
    const spec = p.to ?? p.at; const to = C.pos(spec, a, t); if (!to) return t;
    const partner = C.partnerOf(spec); let endFace = p.facing != null ? C.faceSpec(p.facing, a, to, t) : null;
    if (endFace == null && partner) { const op = C.actors[partner].path.at(t + 1); endFace = openYaw(yawTo(to, [op.x, op.z])); }
    return doWalk(C, a, st, t, to, { pace: p.pace ?? p.manner, endFace, keepFace: p.keepFace });
  } },
  enter: { chan: 'loco', block: true, fn(C, a, st, t, p) { a.tr.on.set(t - 0.01, 1); return CLIPS.walk.fn(C, a, st, t, p); } },
  exit: { chan: 'loco', block: true, fn(C, a, st, t, p) {
    const me = a.path.posEnd(); const spec = p.to ?? p.via ?? (me[0] < 0 ? 'off_left' : 'off_right');
    // 布景里的门洞（portals）：走进去并淡出（上车、进屋、进里间）
    const portal = typeof spec === 'string' && C.set.portals && C.set.portals[spec];
    if (portal && portal.needs && !(C.cues[portal.needs] <= t)) C.warn(`${a.id} 要从 ${spec} 下场，但它需要先触发舞台提示 {"cue":"${portal.needs}"}（并等它到位）`);
    if (portal) { const B = C.set.bounds; const ap = portal.approach || (B ? [clamp(portal.pos[0], B.x0 + 0.1, B.x1 - 0.1), clamp(portal.pos[1], B.z0 + 0.05, B.z1 - 0.1)] : null); C.portalBusy = C.portalBusy || {}; const busy = C.portalBusy[spec]; // 门只有一人宽：前一个人还没进去，后一个人先等一等（否则两个人会叠在门口）
      if (busy != null) { const dist = Math.hypot(portal.pos[0] - me[0], portal.pos[1] - me[1]); const t1 = busy + 1.1 - (dist / paceOf(a, p.pace ?? p.manner)[0] + 0.3); if (t1 > t) { C.note(`${a.id} 在 ${spec} 前等前一个人先进（+${(t1 - t).toFixed(1)}s）`); t = t1; } }
      const te = doWalk(C, a, st, t, portal.pos, { pace: p.pace ?? p.manner, free: true, approach: ap }); C.portalBusy[spec] = Math.max(busy ?? -1e9, te); const f = portal.fade ?? 0.6; a.tr.on.to(Math.max(t, te - f), te, 0, 'inOut'); st.off = true; return te; }
    const to = C.pos(spec, a, t, true) || [me[0] < 0 ? -7 : 7, me[1]];
    const te = doWalk(C, a, st, t, to, { pace: p.pace ?? p.manner }); a.tr.on.set(te + 0.1, 0); st.off = true; return te;
  } },
  step: { chan: 'loco', block: true, fn(C, a, st, t, p) {
    const dist = p.dist ?? 0.3; const me = a.path.posEnd(); const face = a.tr.face.last().v; let dir = [Math.sin(face), Math.cos(face)];
    const id = p.of ?? p.to ?? p.from ?? p.target; const o = C.actors[id];
    const d = p.dir || (p.from ? 'away' : 'toward');
    if (o && (d === 'toward' || d === 'closer' || d === 'away' || d === 'back')) { const op = o.path.at(t); const v = [op.x - me[0], op.z - me[1]]; const l = Math.hypot(...v) || 1; dir = [v[0] / l, v[1] / l]; if (d === 'away' || d === 'back') dir = [-dir[0], -dir[1]]; if ((d === 'toward' || d === 'closer') && l - dist < 0.45) return t; }
    else if (d === 'back' || d === 'away') dir = [-dir[0], -dir[1]]; else if (d === 'left') dir = [-1, 0]; else if (d === 'right') dir = [1, 0];
    const to = C.clampPos([me[0] + dir[0] * dist, me[1] + dir[1] * dist * 0.6], a, t);
    return doWalk(C, a, st, t, to, { pace: p.pace ?? 'slow', keepFace: true });
  } },
  turn: { chan: 'loco', block: false, fn(C, a, st, t, p) {
    if (st.sit) return t; const spec = p.to ?? p.toward ?? p.at; const me = a.path.posEnd(); let f = null;
    if (spec === 'audience' || spec === 'front' || spec === 'camera') f = 0; else if (spec === 'back') f = Math.PI; else if (spec === 'left') f = -78 * DEG; else if (spec === 'right') f = 78 * DEG;
    else if (spec === 'away') { const id = p.from ?? (C.actors[st.attn] ? st.attn : C.otherActor(a.id)); const o = C.actors[id]; if (o) { const op = o.path.at(t); f = -sgn(op.x - me[0]) * 58 * DEG; } else f = 0; }
    else if (C.actors[spec]) return faceActor(C, a, st, t, spec, p.dur);
    else { const tg = C.target(spec, a, t); if (!tg) return t; const w = typeof tg === 'function' ? tg(t) : tg; f = openYaw(yawTo(me, [w[0], w[2]])); }
    const cur = a.tr.face.last().v; const d = Math.abs(wrapPi(f - cur)); if (d < 0.08) return t;
    return a.turn(t, f, p.dur ?? 0.35 + d * 0.28);
  } },
  sit: { chan: 'loco', block: true, fn(C, a, st, t, p) {
    if (st.sit) return t; const name = p.on ?? p.at ?? 'bench'; const seat = C.seat(name, a);
    if (!seat) { C.warn(`布景里没有可坐的 "${name}"（${a.id}），忽略 sit`); return t; }
    const me = a.path.posEnd(); if (Math.hypot(me[0] - seat.pos[0], me[1] - seat.pos[1]) > 0.12) t = doWalk(C, a, st, t, seat.pos, { pace: p.pace, endFace: seat.face });
    else t = a.turn(t, seat.face, 0.4);
    const te = a.sitDown(t + 0.1, { seat: { h: seat.h * a.body.scale / 0.96, depth: seat.depth }, dur: 1.1 }); st.sit = true; st.seat = name; C.sfx(te - 0.3, 'cloth'); return te;
  } },
  stand: { chan: 'loco', block: true, fn(C, a, st, t, p) { return doStand(C, a, st, t, p); } },

  gesture: { chan: 'hands', block: true, fn(C, a, st, t, p) {
    let n = p.name ?? p.gesture ?? p.type; n = G[n] ? n : G_ALIAS[n];
    if (!n) { C.warn(`未知手势 "${p.name}"（${a.id}），已忽略`); return t; }
    return G[n](C, a, st, t, p, p.amount ?? 1);
  } },

  // —— 道具 ——
  hide: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 藏到背后 / 口袋
    const s = C.handHolding(a.id, p.prop); if (!s) { C.warn(`${a.id} 手里没有 ${p.prop}，无法 hide`); return t; }
    if ((p.where ?? 'behind') === 'pocket') return CLIPS.pocket.fn(C, a, st, t, p);
    a.hand(s, t, 0.5, 'behind', { grip: 0.9 }); setRest(st, s, 'behind'); a.pulse('shrug' + s, t, t + 0.3, t + 0.9, 0.5, 0.15); return t + 0.55;
  } },
  pocket: { chan: 'hands', block: true, fn(C, a, st, t, p) {
    const s = C.handHolding(a.id, p.prop); if (!s) { C.warn(`${a.id} 手里没有 ${p.prop}，无法放进口袋`); return t; }
    a.hand(s, t, 0.5, 'pocket'); C.props[p.prop].hide(t + 0.42, 0.12, a.id); st.hold[s] = null; setRest(st, s, 'hang', 'relaxed'); restore(a, st, s, t + 0.75, 0.5); C.propLoc[p.prop] = { pocket: a.id }; C.sfx(t + 0.4, 'cloth'); return t + 1.0;
  } },
  take_out: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 从口袋里掏出来
    const loc = C.propLoc[p.prop];
    if (loc && loc.inside) return takeFromContainer(C, a, st, t, p, loc.inside);
    if (!loc || loc.pocket !== a.id) { if (C.handHolding(a.id, p.prop)) return CLIPS.show.fn(C, a, st, t, p); C.warn(`${p.prop} 不在 ${a.id} 的口袋里，无法 take_out`); return t; }
    const s = pickHand(a, st, p.hand); if (!s) { C.warn(`${a.id} 没有空手掏 ${p.prop}`); return t; }
    a.hand(s, t, 0.5, 'pocket'); if (p.hesitate) { a.pulse('shrug' + s, t + 0.3, t + 0.6, t + 0.6 + p.hesitate, 0.4, 0); t += p.hesitate; }
    C.props[p.prop].toHand(t + 0.5, 0.1, a.id, s); const goal = p.high ? 'holdHigh' : 'hold';
    a.hand(s, t + 0.6, 0.6, goal, { grip: 0.9, arc: [0.06, 0, 0.05] }); st.hold[s] = p.prop; setRest(st, s, goal); C.propLoc[p.prop] = { hand: [a.id, s] }; C.sfx(t + 0.5, 'cloth'); C.sfx(t + 0.75, 'paper'); return t + 1.25;
  } },
  show: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 举起来给对方看
    const s = C.handHolding(a.id, p.prop); if (!s) return CLIPS.take_out.fn(C, a, st, t, p);
    const goal = { loc: [0.3, -0.02, 0.0], pole: HAND.offer.pole }; a.hand(s, t, 0.5, goal, { ease: 'back', grip: 0.9 }); setRest(st, s, goal); return t + 0.6;
  } },
  offer: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 递出去（等对方来接）
    const s = C.handHolding(a.id, p.prop); const o = C.actors[p.to]; if (!s) { C.warn(`${a.id} 手里没有 ${p.prop}，无法 offer`); return t; } if (!o) { C.warn(`offer 的对象 ${p.to} 不存在`); return t; }
    t = ensureReach(C, a, st, t, p.to, 0.95, 0.72);
    const gp = (isUpright(C, p.prop) ? givePointHigh : givePoint)(C, a, o); const slow = p.manner === 'slow' || p.manner === 'hesitant'; const d = slow ? 1.15 : 0.75;
    a.hand(s, t, d, { world: gp, pole: [-0.2, -0.9, 0.5] }, { arc: [0.0, -0.05, 0.2], ease: 'inOut', grip: 0.9 }); a.pulse('lean', t + 0.2, t + d, t + d + 2.5, 0.05, 0.02);
    setRest(st, s, { world: gp, pole: [-0.2, -0.9, 0.5] }); st.offering = { prop: p.prop, to: p.to, side: s, t: t + d, gp };
    return t + d;
  } },
  take: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 从对方手里 / 桌面 / 地上拿
    const loc = C.propLoc[p.prop]; if (!loc) { C.warn(`道具 ${p.prop} 不存在`); return t; }
    if (loc.hand && loc.hand[0] === a.id) return t;
    if (loc.pocket) { if (loc.pocket === a.id) return CLIPS.take_out.fn(C, a, st, t, p); C.warn(`${p.prop} 在 ${loc.pocket} 的口袋里，${a.id} 拿不到`); return t; }
    if (loc.world) return pickUp(C, a, st, t, p);
    const [gid, gs] = loc.hand; const g = C.actors[gid], gst = C.st[gid];
    t = ensureReach(C, a, st, t, gid, 0.95, 0.72);
    const s = pickHand(a, st, p.hand); if (!s) { C.warn(`${a.id} 没有空手接 ${p.prop}`); return t; }
    const off = gst.offering && gst.offering.prop === p.prop; if (off) t = Math.max(t, gst.offering.t - 0.5); const ogp = off ? gst.offering.gp : null;
    let tgt = off ? ((tt) => { const q = ogp(tt); const dx = sgn(a.approxChest(tt)[0] - g.approxChest(tt)[0]); return [q[0] + dx * 0.1, q[1], q[2] + 0.01]; }) : null;
    let d = p.manner === 'snatch' ? 0.3 : p.manner === 'slow' ? 1.0 : 0.7;
    if (!tgt) { const tEnd = t + d + (p.hesitate ? 0.4 + p.hesitate : 0); tgt = (tt) => g.handPos(gs, Math.min(tt, tEnd)); } // 直接从对方手里拿：追着那只手，到手之后目标就定住（对方再抢回去时两只手才不会互相追）
    a.gazeAt(t - 0.05, tgt, { headW: 0.55 }); C.markLook(a.id, t, t + d + 0.5);
    if (p.hesitate) { a.hand(s, t, 0.4, { loc: [0.16, -0.24, -0.02], pole: HAND.hold.pole }); t += 0.4 + p.hesitate; }
    a.hand(s, t, d, { world: tgt, pole: [-0.2, -0.9, 0.5] }, { ease: p.manner === 'snatch' ? 'out' : 'inOut', grip: 0.9 });
    const tx = t + d; C.props[p.prop].toHand(tx - 0.04, 0.18, a.id, s); C.sfx(tx, 'paper');
    const goal = p.then === 'down' ? 'hang' : isUpright(C, p.prop) ? 'umbrella' : 'hold';
    a.hand(s, tx + 0.28, 0.7, goal, { grip: 0.9 }); st.hold[s] = p.prop; setRest(st, s, goal);
    // 给的人：手停一下再放下
    gst.hold[gs] = null; setRest(gst, gs, 'hang', 'relaxed'); g.tr['grip' + gs].to(tx + 0.05, tx + 0.3, 0.3); g.hand(gs, tx + 0.4, 0.9, 'hang'); gst.offering = null; g.key('lean', tx + 0.3, tx + 1.0, 0);
    gst.busy.hands = Math.max(gst.busy.hands || 0, tx + 0.5);
    C.propLoc[p.prop] = { hand: [a.id, s] }; C.handovers.push({ t: tx, prop: p.prop, from: gid, to: a.id });
    return tx + 0.75;
  } },
  give: { chan: 'hands', block: true, fn(C, a, st, t, p) { // offer + 对方自动来接
    const te = CLIPS.offer.fn(C, a, st, t, p); if (te === t) return t; const o = C.actors[p.to], ost = C.st[p.to];
    const t2 = Math.max(te - 0.35, ost.busy.hands || 0); const end = CLIPS.take.fn(C, o, ost, t2, { prop: p.prop }); ost.busy.hands = end; return end;
  } },
  put_down: { chan: 'hands', block: true, fn(C, a, st, t, p) {
    const s = C.handHolding(a.id, p.prop); if (!s) { C.warn(`${a.id} 手里没有 ${p.prop}，无法放下`); return t; }
    const D = PROPS[C.props[p.prop].type]; const sf = C.surface(p.on ?? p.at ?? 'ground', a, t); const y = sf.y + (D.ground ?? 0.02); const tw = C.actors[p.toward]; const twx = tw ? clamp(clamp(tw.path.posEnd()[0] - sf.pos[0], -0.4, 0.4), a.path.posEnd()[0] - 0.45 - sf.pos[0], a.path.posEnd()[0] + 0.45 - sf.pos[0]) : 0; /* toward：放在台面上靠近某人的一侧 */ const pos = C.freeSpot([sf.pos[0] + twx, y, sf.pos[1]], p.prop);
    const low = clamp((0.8 - y) / 0.7); /* 台面越矮弯腰屈膝越多（茶几 0.42m 约一半，地面全蹲） */ a.pulse('lean', t, t + 0.55, t + 1.3, 0.5 * low, 0); a.pulse('hipDy', t, t + 0.55, t + 1.3, -0.2 * low, 0);
    a.hand(s, t, 0.6, { world: [pos[0], y + (D.grip.dy ? -D.grip.dy : 0.03), pos[2]], pole: [-0.3, -0.6, 0.6] }); C.props[p.prop].toWorld(t + 0.55, 0.12, pos, 0);
    st.hold[s] = null; setRest(st, s, 'hang', 'relaxed'); restore(a, st, s, t + 0.75, 0.6); C.propLoc[p.prop] = { world: pos }; C.sfx(t + 0.6, D.big ? 'thud' : 'tap'); return t + 1.3;
  } },
  pick_up: { chan: 'hands', block: true, fn(C, a, st, t, p) { return CLIPS.take.fn(C, a, st, t, p); } },
  inspect: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 拿到眼前细看 / 读
    const s = C.handHolding(a.id, p.prop); if (!s) { C.warn(`${a.id} 手里没有 ${p.prop}，无法细看`); return t; }
    const goal = { loc: [0.23, -0.16, 0.05], pole: HAND.holdHigh.pole }; a.hand(s, t, 0.55, goal, { grip: 0.9 }); setRest(st, s, goal);
    const o = other(s); if (!st.hold[o] && p.both !== false) { a.hand(o, t + 0.15, 0.55, { loc: [0.22, -0.17, -0.1], pole: HAND.holdHigh.pole }); setRest(st, o, { loc: [0.22, -0.17, -0.1], pole: HAND.holdHigh.pole }); }
    const tg = (tt) => a.handPos(s, tt); a.gazeAt(t + 0.1, tg, { headW: 0.9, headDur: 0.5 }); st.attn = p.prop; st.attnFn = tg; C.markLook(a.id, t, t + 0.6 + (p.dur ?? 1.2));
    return t + 0.6 + (p.dur ?? 1.2);
  } },
  open: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 打开（信封、伞、盒子）
    let s = C.handHolding(a.id, p.prop);
    if (!s) { // 不在手里：放在台面/地上的也可以直接伸手打开（盒子、箱子）
      const loc = C.propLoc[p.prop]; const inst = C.props[p.prop];
      if (!inst || !loc || !loc.world) { C.warn(`${a.id} 够不到 ${p.prop}，无法打开`); return t; }
      t = nearWorld(C, a, st, t, loc.world); const h = pickHand(a, st, p.hand); if (!h) { C.warn(`${a.id} 没有空手打开 ${p.prop}`); return t; }
      const pos = loc.world; const D = PROPS[inst.type]; const top = pos[1] + (D.size || 0.2) * 0.45;
      a.gazeAt(t, () => [pos[0], top, pos[2]], { headW: 0.85 }); C.markLook(a.id, t, t + 1.4);
      a.hand(h, t, 0.55, { world: [pos[0], top, pos[2] + 0.06], pole: [-0.3, -0.6, 0.6] }); a.hand(h, t + 0.6, 0.45, { world: [pos[0], top + 0.1, pos[2] - 0.02], pole: [-0.3, -0.6, 0.6] });
      inst.state.to(t + 0.6, t + 1.05, { open: 1 }, 'inOut'); C.sfx(t + 0.65, 'creak'); restore(a, st, h, t + 1.15, 0.6); return t + 1.4;
    }
    const inst = C.props[p.prop]; const o = other(s);
    if (inst.type === 'umbrella') { a.hand(s, t, 0.5, 'umbrella', { grip: 1 }); setRest(st, s, 'umbrella'); inst.state.to(t + 0.35, t + 0.6, { open: 1 }, 'out'); C.sfx(t + 0.4, 'whoosh'); return t + 0.8; }
    if (!st.hold[o]) { a.hand(o, t, 0.4, { world: (tt) => { const h = a.handSolo(s, tt); return [h[0], h[1] + 0.06, h[2] + 0.02]; }, pole: HAND.hold.pole }); a.hand(o, t + 0.5, 0.35, { world: (tt) => { const h = a.handSolo(s, tt); return [h[0], h[1] + 0.13, h[2] + 0.02]; }, pole: HAND.hold.pole }); restore(a, st, o, t + 1.0, 0.5); }
    inst.state.to(t + 0.45, t + 0.9, { open: 1 }, 'inOut'); C.sfx(t + 0.5, 'paper'); return t + 1.1;
  } },
  close: { chan: 'hands', block: true, fn(C, a, st, t, p) { const inst = C.props[p.prop]; if (!inst) return t; inst.state.to(t + 0.1, t + 0.4, { open: 0 }, 'inOut'); const s = C.handHolding(a.id, p.prop); if (s && inst.type === 'umbrella') { a.hand(s, t + 0.3, 0.5, 'hang'); setRest(st, s, 'hang'); } return t + 0.6; } },
  hold_over: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 把伞（等）举到对方头顶
    const s = C.handHolding(a.id, p.prop); const o = C.actors[p.who2 ?? p.to ?? p.over]; if (!s || !o) { C.warn(`hold_over 需要 ${a.id} 手里有 ${p.prop} 且指定对象`); return t; }
    const goal = { world: (tt) => { const me = a.approxChest(tt), oh = o.approxHead(tt); return [lerp(me[0], oh[0], 0.42), me[1] + 0.17, lerp(me[2], oh[2], 0.42) + 0.07]; }, pole: [-0.3, -0.8, 0.4] };
    a.hand(s, t, 0.7, goal, { grip: 1 }); setRest(st, s, goal); return t + 0.8;
  } },
  drop: { chan: 'hands', block: false, fn(C, a, st, t, p) {
    const s = C.handHolding(a.id, p.prop); if (!s) return t; const inst = C.props[p.prop]; const D = PROPS[inst.type]; const h = a.handPos(s, t); const me = a.path.posEnd();
    const pos = [h[0] + 0.05, D.ground ?? 0.02, me[1] + 0.12]; inst.toWorld(t, 0.36, pos, 1.3, 'in'); a.tr['grip' + s].to(t, t + 0.1, 0.2); st.hold[s] = null; setRest(st, s, 'hang', 'relaxed'); restore(a, st, s, t + 0.5, 0.7); C.propLoc[p.prop] = { world: pos }; C.sfx(t + 0.36, D.big ? 'thud' : 'tap'); return t + 0.5;
  } },

  // —— 接触 ——
  touch: { chan: 'hands', block: true, fn(C, a, st, t, p) { // 碰 / 拉住对方：肩、手臂、袖子、手
    const id = p.who2 ?? p.target ?? p.to; const o = C.actors[id]; if (!o) { C.warn(`touch 的对象 ${id} 不存在`); return t; }
    t = ensureReach(C, a, st, t, id, 0.72, 0.6);
    const s = pickHand(a, st, p.hand); if (!s) { C.warn(`${a.id} 没有空手`); return t; }
    const part = p.part || 'arm'; const near = (tt) => (a.approxChest(tt)[0] > o.approxChest(tt)[0] ? 1 : -1);
    const os = (tt) => { const f = o.tr.face.at(tt); const rx = -Math.cos(f); return (rx * near(tt) >= 0) ? 'R' : 'L'; }; // 对方靠我这一侧的手臂
    const tgt = part === 'shoulder' ? (tt) => { const sk = o._reach(tt).sk; const q = os(tt) === 'R' ? sk.shR : sk.shL; return [q[0] + near(tt) * 0.02, q[1] + 0.04, q[2] + 0.06]; }
      : part === 'hand' ? (tt) => { const q = o.handPos(os(tt), tt); return [q[0], q[1] + 0.02, q[2] + 0.03]; }
      : part === 'head' ? (tt) => { const q = o.approxHead(tt); return [q[0], q[1] + 0.2, q[2] + 0.08]; }
      : (tt) => { const sk = o._reach(tt).sk; const arm = os(tt) === 'R' ? sk.armR : sk.armL; const q = part === 'sleeve' ? [lerp(arm.el[0], arm.wr[0], 0.7), lerp(arm.el[1], arm.wr[1], 0.7), lerp(arm.el[2], arm.wr[2], 0.7)] : arm.el; return [q[0] + near(tt) * 0.03, q[1], q[2] + 0.05]; };
    const d = p.manner === 'quick' ? 0.3 : 0.55; const goal = { world: tgt, pole: [-0.3, -0.6, 0.6] };
    a.hand(s, t, d, goal, { ease: p.manner === 'quick' ? 'out' : 'inOut', grip: part === 'sleeve' ? 1 : 0.4 }); a.shape(s, t + d * 0.6, part === 'sleeve' ? 'fist' : 'relaxed');
    const tx = t + d; C.sfx(tx, 'cloth');
    // 被碰的人：身体有个小反应（被拉住时被带得一晃）
    const ost = C.st[id]; const pull = part === 'sleeve' ? 1 : 0.5; o.pulse('side', tx, tx + 0.18, tx + 0.8, 0.04 * pull * (wrapPi(o.tr.face.at(tx)) >= 0 ? -1 : 1) * near(tx), 0); o.pulse('twist', tx, tx + 0.2, tx + 0.9, 0.08 * pull, 0);
    if (p.keep) { setRest(st, s, goal, part === 'sleeve' ? 'fist' : 'relaxed'); st.touching = { id, side: s }; return tx + 0.2; }
    const h = p.hold ?? 1.0; restore(a, st, s, tx + h, 0.6); return tx + Math.min(h, 0.8);
  } },
  release: { chan: 'hands', block: false, fn(C, a, st, t, p) { for (const s of ['L', 'R']) if (!st.hold[s]) { setRest(st, s, 'hang', 'relaxed'); restore(a, st, s, t, 0.6); } st.touching = null; return t + 0.5; } },
  hug: { chan: 'hands', block: true, fn(C, a, st, t, p) {
    const id = p.who2 ?? p.target ?? p.to; const o = C.actors[id]; if (!o) return t; const ost = C.st[id];
    t = ensureReach(C, a, st, t, id, 0.5, 0.4);
    const back = (who, dy) => (tt) => { const c = who.approxChest(tt); return [c[0], c[1] + dy, c[2] - 0.02]; };
    for (const [s, dy] of [['L', 0.04], ['R', -0.06]]) if (!st.hold[s]) { a.hand(s, t, 0.6, { world: back(o, dy), pole: [-0.2, -0.3, 1] }); setRest(st, s, { world: back(o, dy), pole: [-0.2, -0.3, 1] }); }
    a.key('lean', t, t + 0.6, 0.12); a.key('headRoll', t + 0.2, t + 0.7, 0.12 * sgn(o.approxChest(t)[0] - a.approxChest(t)[0]));
    if (p.mutual !== false) { for (const [s, dy] of [['L', -0.05], ['R', 0.03]]) if (!ost.hold[s]) { o.hand(s, t + 0.45, 0.7, { world: back(a, dy), pole: [-0.2, -0.3, 1] }); setRest(ost, s, { world: back(a, dy), pole: [-0.2, -0.3, 1] }); } o.key('lean', t + 0.4, t + 1.0, 0.1); ost.busy.hands = t + 1.2; }
    st.hugging = id; C.sfx(t + 0.5, 'cloth'); return t + 1.2 + (p.hold ?? 0.8);
  } },
};
// 别名（让模型写出的近义动作也能落到库里）
const CLIP_ALIAS = { walk_to: 'walk', go: 'walk', move: 'walk', approach: 'walk', come: 'walk', leave: 'exit', speak: 'say', talk: 'say', gaze: 'look', look_at: 'look', glance: 'look', emote: 'feel', emotion: 'feel', mood: 'feel', sit_down: 'sit', stand_up: 'stand', pause: 'wait', hold: 'wait', hand_over: 'give', pass: 'give', receive: 'take', grab: 'take', pull_out: 'take_out', takeout: 'take_out', reveal: 'show', put: 'put_down', place: 'put_down', read: 'inspect', examine: 'inspect', look_away: 'avoid', face: 'turn', turn_to: 'turn', embrace: 'hug', pat: 'touch', hold_hand: 'touch', react: 'gesture', do: 'gesture' };
export function clipFor(act) { if (CLIPS[act]) return act; if (CLIP_ALIAS[act]) return CLIP_ALIAS[act]; if (G[act] || G_ALIAS[act]) return 'gesture'; return null; }
export function normalizeAction(x) { // 把别名/简写规整成标准动作
  const act = x.act ?? x.action ?? x.do; const name = clipFor(act); if (!name) return null;
  const p = { ...x, act: name };
  if (name === 'gesture' && !G[p.name] && !G_ALIAS[p.name]) p.name = G[act] || G_ALIAS[act] ? act : (p.as ?? p.name);
  if (act === 'glance') p.manner = p.manner || 'glance';
  if (act === 'pat') { p.part = p.part || 'shoulder'; p.hold = p.hold ?? 0.5; }
  if (act === 'hold_hand') { p.part = 'hand'; p.keep = true; }
  return p;
}

// 走到够得着某个世界位置的地方（台面上的东西：站到它跟前）
function nearWorld(C, a, st, t, pos, maxD = 0.58) {
  const me = a.path.posEnd(); const dist = Math.hypot(pos[0] - me[0], pos[2] - me[1]); if (dist <= maxD) return t;
  const k = (dist - 0.42) / dist; const to = [lerp(me[0], pos[0], k), lerp(me[1], pos[2], k)];
  return doWalk(C, a, st, t, C.clampPos(to, a, t), { pace: 'normal', endFace: openYaw(yawTo(to, [pos[0], pos[2]])) });
}
// 从容器（盒子/信封/包）里取出一件东西：容器可以在自己另一只手里、在台面上、或在对方手里
function takeFromContainer(C, a, st, t, p, cid) {
  const cinst = C.props[cid]; const cloc = C.propLoc[cid]; const inst = C.props[p.prop];
  if (!cinst || !cloc) { C.warn(`${p.prop} 所在的容器 ${cid} 不存在`); return t; }
  let avoidHand = null;
  if (cloc.world) t = nearWorld(C, a, st, t, cloc.world);
  else if (cloc.hand) { if (cloc.hand[0] === a.id) avoidHand = cloc.hand[1]; else t = ensureReach(C, a, st, t, cloc.hand[0], 0.9, 0.7); }
  else { C.warn(`容器 ${cid} 现在拿不到（${JSON.stringify(cloc)}）`); return t; }
  const s = avoidHand ? (st.hold[other(avoidHand)] ? null : other(avoidHand)) : pickHand(a, st, p.hand); if (!s) { C.warn(`${a.id} 没有空手从 ${cid} 里取 ${p.prop}`); return t; }
  if ((cinst.state.last().v.open || 0) < 0.5) { cinst.state.to(t + 0.1, t + 0.55, { open: 1 }, 'inOut'); C.sfx(t + 0.2, PROPS[cinst.type].container ? 'creak' : 'paper'); t += 0.5; }
  const cp = avoidHand ? (tt) => { const h = a.handSolo(avoidHand, tt); return [h[0], h[1] + 0.07, h[2] + 0.02]; } : (tt) => { const q = cinst.at(tt).p; return [q[0], q[1] + 0.1, q[2] + 0.04]; };
  a.gazeAt(t, cp, { headW: 0.85 }); C.markLook(a.id, t, t + 1.6);
  a.hand(s, t, 0.55, { world: cp, pole: [-0.3, -0.6, 0.6] }); if (p.hesitate) { t += p.hesitate; }
  inst.toHand(t + 0.6, 0.12, a.id, s); const goal = p.high ? 'holdHigh' : 'hold';
  a.hand(s, t + 0.72, 0.6, goal, { grip: 0.9, arc: [0, 0.08, 0.04] }); st.hold[s] = p.prop; setRest(st, s, goal); C.propLoc[p.prop] = { hand: [a.id, s] }; C.sfx(t + 0.65, 'paper');
  return t + 1.35;
}
function pickUp(C, a, st, t, p) { // 从地上 / 台面上拿起
  const inst = C.props[p.prop]; const D = PROPS[inst.type]; const pos = C.propLoc[p.prop].world;
  const me = a.path.posEnd(); const dist = Math.hypot(pos[0] - me[0], pos[2] - me[1]);
  if (dist > 0.42) { const k = (dist - 0.3) / dist; const to = [lerp(me[0], pos[0], k), lerp(me[1], pos[2], k) + 0.06]; t = doWalk(C, a, st, t, C.clampPos(to, a, t), { pace: p.pace ?? 'normal', endFace: openYaw(yawTo(to, [pos[0], pos[2]])) }); }
  const s = pickHand(a, st, p.hand ?? (pos[0] >= a.path.posEnd()[0] ? (wrapPi(a.tr.face.last().v) >= 0 ? 'R' : 'L') : null)); if (!s) { C.warn(`${a.id} 没有空手拿 ${p.prop}`); return t; }
  const gy = pos[1] + (D.grip.dy ? -D.grip.dy : 0.02); const low = clamp((0.62 - gy) / 0.4);
  a.gazeAt(t, [pos[0], pos[1], pos[2]], { headW: 0.8 }); C.markLook(a.id, t, t + 1.0);
  a.pulse('lean', t, t + 0.6, t + 1.35, 0.4 * low, 0); a.pulse('hipDy', t, t + 0.6, t + 1.35, -0.13 * low, 0);
  a.hand(s, t + 0.05, 0.6, { world: [pos[0], gy, pos[2] + 0.02], pole: [-0.3, -0.6, 0.6] }, { grip: 1 });
  inst.toHand(t + 0.62, 0.1, a.id, s); const goal = D.grip.dy ? 'carry' : D.twoHands ? 'tray' : 'hold';
  a.hand(s, t + 0.72, 0.65, goal, { grip: 1 }); st.hold[s] = p.prop; setRest(st, s, goal); C.propLoc[p.prop] = { hand: [a.id, s] }; C.sfx(t + 0.65, D.big ? 'lift' : 'tap');
  if (st.attnFn !== undefined && p.lookBack !== false) a.gazeAt(t + 1.1, st.attnFn, { headW: 0.75 });
  return t + 1.4;
}
export { doWalk, doStand, faceActor, pickHand, setRest, restore, yawTo };
