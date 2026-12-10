// 导演编译器：演出脚本（语义：谁、做什么、对谁、何时相对谁）→ 可回放的演出（每个演员的连续状态轨 + 道具轨 + 镜头轨 + 字幕 + 声音事件）。
// 编译器负责时间（节奏、重叠、等待）、空间（站位、朝向、够得着）、连续性（道具在谁手里、谁坐着）、
// 以及脚本没有写出来的表演（听的人看向说话的人、停顿时的重心变化）。
import { Actor, HAND, emoMix, emoName } from '../engine/actor.js';
import { Track } from '../engine/tracks.js';
import { resolvePersona, PERSONAS } from '../engine/persona.js';
import { DEG, clamp, lerp, wrapPi, hash, strSeed } from '../engine/math.js';
import { PROPS, gripPoint } from '../engine/props.js';
import { CLIPS, normalizeAction, openYaw, yawTo, doWalk, setRest, GESTURES } from './clips.js';
import { planCamera } from './camera.js';

const sgn = (x) => (x < 0 ? -1 : 1);

// ---------- 道具实例：一条"归属"轨（在谁手里 / 在世界某处 / 藏起来）+ 一条自身状态轨 ----------
class PropInst {
  constructor(id, type, C, state = {}) { this.id = id; this.type = type; this.C = C; this.tr = new Track({ kind: 'none' }); this.st0 = { open: 0, ...state }; this.state = new Track({ ...Object.fromEntries(Object.entries(this.st0).filter(([, v]) => typeof v === 'number')), open: this.st0.open || 0 }); }
  toHand(t, dur, actor, side) { this.tr.to(t, t + dur, { kind: 'hand', actor, side }, 'inOut'); }
  toWorld(t, dur, pos, rot = 0, e = 'inOut') { this.tr.to(t, t + dur, { kind: 'world', pos, rot }, e); }
  hide(t, dur, actor) { this.tr.to(t, t + dur, { kind: 'hidden', actor }, 'inOut'); }
  resolve(v, t) {
    const D = PROPS[this.type];
    if (v.kind === 'hand') { const A = this.C.actors[v.actor]; const sk = A._reach(t).sk; const arm = v.side === 'R' ? sk.armR : sk.armL; const g = gripPoint(arm, A.body, D.grip.k); return { p: [g[0], g[1] + (D.grip.dy || 0), g[2]], vis: 1, rot: 0 }; }
    if (v.kind === 'world') return { p: v.pos, vis: 1, rot: v.rot || 0 };
    if (v.kind === 'hidden') { const A = this.C.actors[v.actor]; const sk = A._reach(t).sk; return { p: [sk.pelvis[0], sk.pelvis[1] + 0.05, sk.pelvis[2] + 0.05], vis: 0, rot: 0 }; }
    if (v.kind === 'inside') { const q = this.C.props[v.prop] ? this.C.props[v.prop].at(t).p : [0, -5, 0]; return { p: [q[0], q[1] + 0.03, q[2]], vis: 0, rot: 0 }; }
    return { p: [0, -5, 0], vis: 0, rot: 0 };
  }
  ownerAt(t) { const ks = this.tr.keys; let i = ks.length - 1; while (i > 0 && ks[i].t0 > t) i--; let k = ks[i]; if (i > 0 && t < (k.t0 + k.t1) / 2) k = ks[i - 1]; return k.v; }
  at(t) { const r = this.tr.at(t, (v) => this.resolve(v, t)); return { ...r, owner: this.ownerAt(t), state: { ...this.st0, ...this.state.at(t) } }; }
}

// ---------- 静态检查（给模型生成的脚本用：错误会带着位置返回，可以喂回去让模型改） ----------
// 舞台条目（提示/切镜/停顿/音效/灯光）：没有 who，或有 who 但没有动作（例如带方位的音效 { sfx, who }）
const isStageItem = (x) => x.who == null || (x.act == null && x.action == null && x.do == null && ('cue' in x || 'shot' in x || 'wait' in x || 'music' in x || 'sfx' in x || 'light' in x || 'prop_state' in x));
export function checkScript(S, env) {
  const E = [], Wn = []; const { sets, cast } = env;
  if (!S || typeof S !== 'object') return { errors: ['脚本不是一个对象'], warnings: [] };
  if (!sets[S.set]) E.push(`set "${S.set}" 不存在，可用：${Object.keys(sets).join(', ')}`);
  if (!Array.isArray(S.cast) || !S.cast.length) E.push('cast 必须是非空数组');
  const ids = new Set(); for (const c of S.cast || []) { if (!c.id) E.push('cast 里有成员缺少 id'); if (ids.has(c.id)) E.push(`cast id 重复：${c.id}`); ids.add(c.id); if (!cast[c.look]) E.push(`cast "${c.id}" 的 look "${c.look}" 不存在，可用：${Object.keys(cast).join(', ')}`); const pn = typeof c.persona === 'string' ? c.persona : c.persona && c.persona.base; if (pn != null && !PERSONAS[pn]) E.push(`cast "${c.id}" 的 persona "${pn}" 不存在，可用：${Object.keys(PERSONAS).join(', ')}`); }
  const pids = new Set(); for (const p of S.props || []) { if (!p.id) E.push('props 里有道具缺少 id'); pids.add(p.id); if (!PROPS[p.type]) E.push(`道具 "${p.id}" 的 type "${p.type}" 不存在，可用：${Object.keys(PROPS).join(', ')}`); if (p.holder && !ids.has(p.holder)) E.push(`道具 "${p.id}" 的 holder "${p.holder}" 不在 cast 里`); if (ids.has(p.id)) E.push(`道具 id "${p.id}" 与演员 id 重名`); }
  if (!Array.isArray(S.beats) || !S.beats.length) E.push('beats 必须是非空数组');
  (S.beats || []).forEach((b, bi) => {
    if (!Array.isArray(b.do)) { E.push(`beats[${bi}] 缺少 do 数组`); return; }
    b.do.forEach((x, i) => {
      const at = `beats[${bi}](${b.id || ''}).do[${i}]`;
      if (!x || typeof x !== 'object') { E.push(`${at} 不是对象`); return; }
      if (isStageItem(x)) { if (!('cue' in x || 'shot' in x || 'wait' in x || 'music' in x || 'sfx' in x || 'light' in x || 'prop_state' in x)) E.push(`${at} 没有 who，也不是 cue/shot/wait/music/sfx/light/prop_state`); if ('prop_state' in x) { const D = PROPS[(S.props || []).find((q) => q.id === x.prop_state)?.type]; if (!D) E.push(`${at} prop_state 的道具 "${x.prop_state}" 不在 props 里`); else for (const k in x.set || {}) if (!(D.states || {})[k]) E.push(`${at} 道具 "${x.prop_state}" 没有状态 "${k}"，可用：${Object.keys(D.states || {}).join(', ') || '（无）'}`); } return; }
      if (!ids.has(x.who)) { E.push(`${at} 的 who "${x.who}" 不在 cast 里`); return; }
      const n = normalizeAction(x); if (!n) { E.push(`${at} 的动作 "${x.act}" 不存在，可用：${Object.keys(CLIPS).join(', ')}`); return; }
      if (n.act === 'gesture' && !n.name) E.push(`${at} gesture 缺少 name，可用：${GESTURES.join(', ')}`);
      if (n.act === 'say' && !(n.text || n.line)) E.push(`${at} say 缺少 text`);
      for (const k of ['prop']) if (n[k] != null && !pids.has(n[k])) E.push(`${at} 引用了不存在的道具 "${n[k]}"`);
      if (['give', 'offer'].includes(n.act) && !ids.has(n.to)) E.push(`${at} ${n.act} 需要 to 指向一个演员`);
      if (['hide', 'pocket', 'take_out', 'show', 'offer', 'give', 'take', 'pick_up', 'put_down', 'inspect', 'open', 'close', 'drop', 'hold_over'].includes(n.act) && n.prop == null) E.push(`${at} ${n.act} 缺少 prop`);
    });
  });
  return { errors: E, warnings: Wn };
}

// ---------- 编译 ----------
export function compile(S, env) {
  const log = { errors: [], warnings: [], notes: [] };
  const chk = checkScript(S, env); log.errors.push(...chk.errors);
  if (log.errors.length) return { ok: false, log };
  const set = env.sets[S.set];
  const C = {
    script: S, set, actors: {}, st: {}, props: {}, propLoc: {}, says: [], subs: [], cues: {}, audio: [], cuts: [], handovers: [], looks: {}, acts: {}, emoLog: {}, timeline: [],
    cold: !!set.cold, log,
    warn: (m) => { log.warnings.push(m); }, note: (m) => { log.notes.push(m); },
    sfx: (t, name, o = {}) => { C.audio.push({ t, type: 'sfx', name, ...o }); },
  };
  const marks = set.marks || {};

  // —— 空间 / 注视的解析 ——
  C.otherActor = (id) => Object.keys(C.actors).find((k) => k !== id && !C.st[k].off);
  C.partnerOf = (spec) => { if (typeof spec === 'string') { if (C.actors[spec]) return spec; const m = /^(near|beside|left_of|right_of|behind|front_of|in_front_of|toward)[:_ ](.+)$/.exec(spec); if (m && C.actors[m[2]]) return m[2]; } else if (spec && typeof spec === 'object' && !Array.isArray(spec)) { const n = spec.near ?? spec.actor ?? spec.beside; if (C.actors[n]) return n; } return null; };
  C.clampPos = (p, a, t, opt = {}) => {
    const B = set.bounds; let x = clamp(p[0], B.x0, B.x1), z = clamp(p[1], B.z0, B.z1);
    // 不挡人：别停在另一个人的正前方/正后方（从观众席看两个人会叠成一个）。明确写了 front_of / behind 的除外。
    if (!opt.stack) for (const id in C.actors) { if (id === a.id || C.st[id].off) continue; const o = C.actors[id].path.posEnd(); if (o[0] < B.x0 - 0.3 || o[0] > B.x1 + 0.3) continue; const dx = x - o[0]; if (Math.abs(dx) < 0.46 && Math.abs(z - o[1]) >= 0.3) { const s = Math.abs(dx) > 0.06 ? sgn(dx) : (sgn(a.path.posEnd()[0] - o[0]) || 1); x = clamp(o[0] + s * 0.5, B.x0, B.x1); } }
    for (const ob of set.obstacles || []) if (x > ob.x0 && x < ob.x1 && z > ob.z0 && z < ob.z1) { // 落点在家具里：推到最近的一条边外（略偏向朝观众的前沿）
      const ex = [[x, ob.z1 + 0.02, (ob.z1 - z) * 0.6], [x, ob.z0 - 0.02, z - ob.z0], [ob.x0 - 0.02, z, x - ob.x0], [ob.x1 + 0.02, z, ob.x1 - x]].filter((e) => e[0] >= B.x0 && e[0] <= B.x1 && e[1] >= B.z0 && e[1] <= B.z1).sort((p, q) => p[2] - q[2]);
      if (ex.length) { x = ex[0][0]; z = ex[0][1]; } else z = ob.z1 + 0.02; }
    for (const id in C.actors) { if (id === a.id || C.st[id].off) continue; const o = C.actors[id].path.posEnd(); if (o[0] < B.x0 - 0.5 || o[0] > B.x1 + 0.5) continue; const dx = x - o[0], dz = z - o[1]; const d = Math.hypot(dx, dz); if (d < 0.66) { const s = Math.abs(dx) < 0.05 ? sgn(a.path.posEnd()[0] - o[0]) || 1 : sgn(dx); x = o[0] + s * 0.68; if (d < 0.4) z = o[1] + 0.03; } /* 大头娃娃的个人空间：肩并肩至少 0.68 米，否则两个头会叠在一起 */ }
    return [clamp(x, B.x0, B.x1), z];
  };
  C.pos = (spec, a, t, allowOff) => {
    let p = null, near = null;
    if (Array.isArray(spec)) p = [spec[0], spec.length > 2 ? spec[2] : spec[1]];
    else if (spec && typeof spec === 'object') near = { id: spec.near ?? spec.actor ?? spec.beside, side: spec.side, dist: spec.dist };
    else if (typeof spec === 'string') {
      const m = /^(near|beside|left_of|right_of|behind|front_of|in_front_of|toward)[:_ ](.+)$/.exec(spec);
      if (marks[spec]) { p = marks[spec].slice(); if (/^off/.test(spec)) return p; }
      else if (C.actors[spec]) near = { id: spec };
      else if (m) near = { id: m[2], side: { left_of: 'left', right_of: 'right', behind: 'behind', front_of: 'front', in_front_of: 'front' }[m[1]] };
      else if (C.props[spec]) { const q = C.props[spec].at(t).p; p = [q[0] + 0.05, q[2] + 0.3]; }
    }
    if (near) {
      if (C.props[near.id]) { const q = C.props[near.id].at(t).p; p = [q[0] + 0.05, q[2] + 0.3]; }
      else { const o = C.actors[near.id]; if (!o) { C.warn(`位置 "${JSON.stringify(spec)}" 里的 ${near.id} 不存在`); return null; }
        const op = o.path.posEnd(), me = a.path.posEnd(); const dist = near.dist ?? 0.78; let side = near.side || 'auto'; if (side === 'auto') side = me[0] <= op[0] ? 'left' : 'right';
        p = side === 'front' ? [op[0] + 0.12 * sgn(me[0] - op[0]), op[1] + dist * 0.7] : side === 'behind' ? [op[0] - 0.12, op[1] - dist * 0.6] : [op[0] + (side === 'left' ? -dist : dist), op[1] + 0.04]; }
    }
    if (!p) { C.warn(`无法解析位置 "${JSON.stringify(spec)}"（${a.id}），可用站位：${Object.keys(marks).join(', ')}`); return null; }
    return allowOff ? p : C.clampPos(p, a, t, { stack: !!(near && (near.side === 'front' || near.side === 'behind')) });
  };
  C.target = (spec, a, t0) => {
    if (spec == null || spec === 'ahead' || spec === 'forward') return null;
    if (Array.isArray(spec)) return spec.length === 3 ? spec : [spec[0], 0.9, spec[1]];
    const s = String(spec); const [base, part] = s.split('.');
    const o = C.actors[base];
    if (o) {
      if (base === a.id && !part) return null;
      if (!part || part === 'face' || part === 'eyes' || part === 'head') return (t) => o.approxHead(t);
      if (part === 'feet') return (t) => { const p = o.path.at(t); return [p.x, 0.05, p.z]; };
      if (part === 'chest' || part === 'body') return (t) => o.approxChest(t);
      const side = part === 'handL' ? 'L' : part === 'handR' ? 'R' : (C.st[base].hold.L && !C.st[base].hold.R ? 'L' : C.st[base].hold.R ? 'R' : (wrapPi(o.tr.face.last().v) >= 0 ? 'R' : 'L'));
      return (t) => o.handPos(side, t);
    }
    if (C.props[s]) return (t) => C.props[s].at(t).p;
    if (set.looks && set.looks[s]) return set.looks[s];
    if (marks[s]) return [marks[s][0], 0.9, marks[s][1]];
    const me = (t) => a.approxHead(t);
    switch (s) {
      case 'audience': case 'camera': case 'front': return (t) => { const h = me(t); return [h[0], h[1], 12]; };
      case 'down': case 'ground': case 'floor': return (t) => { const h = me(t); const f = a.tr.face.at(t); return [h[0] + Math.sin(f) * 0.45, 0.02, h[2] + Math.cos(f) * 0.45 + 0.3]; };
      case 'up': case 'sky': return (t) => { const h = me(t); return [h[0] + 0.4, h[1] + 4, h[2] + 2]; };
      case 'left': return (t) => { const h = me(t); return [h[0] - 7, h[1], h[2] + 0.8]; };
      case 'right': return (t) => { const h = me(t); return [h[0] + 7, h[1], h[2] + 0.8]; };
      case 'far': case 'distance': return (t) => { const h = me(t); return [h[0] + sgn(Math.sin(a.tr.face.at(t)) || 1) * 9, h[1] + 0.4, h[2] - 2]; };
      case 'away': { const oid = C.otherActor(a.id); const oo = C.actors[oid]; return (t) => { const h = me(t); const dx = oo ? -sgn(oo.path.at(t).x - h[0]) : 1; return [h[0] + dx * 2.2, h[1] - 0.5, h[2] + 1.6]; }; }
      case 'self': case 'hands': case 'own_hands': case 'lap': return (t) => { const l = a.handPos('L', t), r = a.handPos('R', t); return [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2 + 0.05]; };
    }
    C.warn(`无法解析注视目标 "${s}"（${a.id}）`); return undefined;
  };
  C.faceSpec = (spec, a, at, t) => { if (typeof spec === 'number') return spec * DEG; if (spec === 'audience' || spec === 'front') return 0; if (spec === 'left') return -78 * DEG; if (spec === 'right') return 78 * DEG; if (spec === 'back') return Math.PI; if (spec === 'left_front') return -35 * DEG; if (spec === 'right_front') return 35 * DEG; const o = C.actors[spec]; if (o) { const op = o.path.posEnd(); return openYaw(yawTo(at, op)); } if (marks[spec]) return openYaw(yawTo(at, marks[spec])); return null; };
  C.seat = (name, a) => { for (const k in set.seats || {}) { const s = set.seats[k]; let spot = s.spots[name]; if (!spot && k === name) { const me = a.path.posEnd(); const taken = Object.keys(C.actors).filter((id) => id !== a.id && C.st[id].sit).map((id) => C.actors[id].path.posEnd()); const free = Object.values(s.spots).filter((p) => !taken.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.4)); spot = (free.length ? free : Object.values(s.spots)).sort((p, q) => Math.hypot(p[0] - me[0], p[1] - me[1]) - Math.hypot(q[0] - me[0], q[1] - me[1]))[0]; } if (spot) return { pos: spot, face: (s.face || 0), h: s.h, depth: s.depth }; } return null; };
  C.surface = (name, a, t) => { const sf = (set.surfaces || {})[name]; if (sf && sf.pos) return sf; if (marks[name]) return { y: 0, pos: marks[name] }; const me = a.path.posEnd(); const f = a.tr.face.last().v; if (C.actors[name]) { const o = C.actors[name].path.posEnd(); return { y: 0, pos: [lerp(me[0], o[0], 0.5), Math.max(me[1], o[1]) + 0.18] }; } return { y: 0, pos: [me[0] + Math.sin(f) * 0.22 - Math.cos(f) * 0.1, me[1] + Math.cos(f) * 0.2 + 0.1] }; };
  // 台面上已经有东西了：往旁边挪一个身位，别叠在一起
  C.freeSpot = (pos, self) => { const taken = (x) => Object.entries(C.propLoc).some(([id, l]) => id !== self && l && l.world && Math.abs(l.world[1] - pos[1]) < 0.25 && Math.hypot(l.world[0] - x, l.world[2] - pos[2]) < 0.24);
    for (const dx of [0, -0.27, 0.27, -0.54, 0.54]) if (!taken(pos[0] + dx)) return [pos[0] + dx, pos[1], pos[2]]; return pos; };
  C.handHolding = (id, prop) => { const h = C.st[id].hold; return h.R === prop ? 'R' : h.L === prop ? 'L' : null; };
  C.markLook = (id, t0, t1) => { const L = C.looks[id]; for (const iv of L) if (iv.avoid && iv.t1 === Infinity && t0 > iv.t0) iv.t1 = t0; L.push({ t0, t1 }); };
  C.markAvoid = (id, t0) => { C.looks[id].push({ t0, t1: Infinity, avoid: true }); };
  C.lookedRecently = (id, a, b) => C.looks[id].some((iv) => iv.t0 <= b && iv.t1 >= a);
  C.turnIfNeeded = (a, st, t, tg, force) => {
    if (!tg) return; const w = typeof tg === 'function' ? tg(t + 0.2) : tg; const me = a.path.posEnd(); const yaw = yawTo(me, [w[0], w[2]]); const face = a.tr.face.last().v; const rel = wrapPi(yaw - face);
    if (Math.hypot(w[0] - me[0], w[2] - me[1]) < 0.35) return;
    if (st.sit) { a.tr.twist.to(t, t + 0.6, clamp(rel, -1, 1) * 0.22); return; }
    if (a.path.timeEnd() > t) return; // 正在走路：不抢朝向
    const away = Math.abs(wrapPi(face)) > 1.9; // 背对着观众去看人/看东西：身体也转过来（否则这一段戏观众只看得到后脑勺）
    if (Math.abs(rel) > (force ? 0.45 : away ? 0.7 : 1.75)) a.turn(t + 0.05, face + wrapPi(openYaw(yaw) - face), 0.4 + Math.abs(rel) * 0.22);
  };

  // —— 演员与初始状态 ——
  for (const c of S.cast) {
    const def = env.cast[c.look]; let p0 = c.at != null ? (Array.isArray(c.at) ? c.at : marks[c.at]) : marks.center; if (!p0) { C.warn(`${c.id} 的起始位置 "${c.at}" 无法解析，放到 center`); p0 = marks.center || [0, 0]; }
    let seat = null; if (c.sit) { for (const k in set.seats || {}) { const s = set.seats[k]; const spot = s.spots[c.at] || (k === c.at ? Object.values(s.spots)[0] : null); if (spot) { p0 = spot; seat = { h: s.h * def.body.scale / 0.96, depth: s.depth, face: s.face || 0 }; } } if (!seat) C.warn(`${c.id} 起始为坐，但 "${c.at}" 不是可坐的位置`); }
    const off = /^off/.test(String(c.at));
    let face = c.facing != null ? null : (seat ? seat.face : (p0[0] < -3.6 ? 90 * DEG : p0[0] > 3.6 ? -90 * DEG : 0));
    const per = resolvePersona(env.persona === false ? null : (c.persona ?? def.persona)); // 个性：剧本 cast 条目可以覆盖造型自带的
    const a = new Actor(c.id, def, { x: p0[0], z: p0[1], face: 0, sit: seat ? 1 : 0, seat, per });
    C.actors[c.id] = a; C.st[c.id] = { sit: !!seat, hold: { L: null, R: null }, rest: { L: 'hang', R: 'hang' }, shapeRest: { L: 'relaxed', R: 'relaxed' }, busy: {}, attn: null, attnFn: undefined, avoid: null, emo: {}, off: false, name: c.name || def.name || c.id };
    C.looks[c.id] = []; C.acts[c.id] = []; C.emoLog[c.id] = [];
    a._face0 = face; a._facing = c.facing; a.displayName = c.name || def.name || c.id;
  }
  for (const c of S.cast) { const a = C.actors[c.id], st = C.st[c.id]; const f = a._face0 != null ? a._face0 : (C.faceSpec(a._facing, a, a.path.posEnd(), 0) ?? 0); a.tr.face.set(-10, f); if (c.sit && c.facing != null) a.tr.face.set(-10, f);
    if (c.mood) { const spec = typeof c.mood === 'string' ? { [c.mood]: 1 } : c.mood; const ok = {}; for (const k in spec) { const n = emoName(k); if (n) ok[n] = spec[k]; } a.emote(-5, ok, 0.1); st.emo = ok; C.emoLog[c.id].push({ t: -5, spec: ok }); }
    if (c.lean) a.tr.lean.set(-5, c.lean); if (c.bend) a.tr.bend.set(-5, c.bend);
  }
  // —— 道具初始归属 ——
  for (const p of S.props || []) {
    const inst = new PropInst(p.id, p.type, C, p.state || {}); C.props[p.id] = inst; const D = PROPS[p.type];
    if (p.in && p.in !== 'pocket' && (S.props || []).some((q) => q.id === p.in)) { inst.tr.set(-10, { kind: 'inside', prop: p.in }); C.propLoc[p.id] = { inside: p.in }; continue; } // 装在另一件道具里（盒子、信封、包）
    if (p.holder) { const a = C.actors[p.holder], st = C.st[p.holder];
      if (p.hidden === 'pocket' || p.in === 'pocket') { inst.hide(-10, 0, p.holder); C.propLoc[p.id] = { pocket: p.holder }; }
      else { const s = p.hand === 'L' ? 'L' : p.hand === 'R' ? 'R' : (st.hold.R ? 'L' : 'R'); inst.toHand(-10, 0, p.holder, s); st.hold[s] = p.id; const goal = p.hidden === 'behind' ? 'behind' : p.pose || (D.grip.dy ? 'carry' : p.type === 'umbrella' ? 'umbrella' : 'hold'); a.tr['hand' + s].set(-10, typeof goal === 'string' ? HAND[goal] : goal); a.tr['grip' + s].set(-10, 0.9); setRest(st, s, goal); C.propLoc[p.id] = { hand: [p.holder, s] }; } }
    else { let pos; const y0 = D.ground ?? 0.02; if (Array.isArray(p.at)) pos = p.at.length === 3 ? p.at : [p.at[0], y0, p.at[1]]; else if (p.on && (set.surfaces || {})[p.on]) { const sf = set.surfaces[p.on]; pos = [sf.pos[0] + (p.dx || 0), sf.y + y0, sf.pos[1]]; } else if (marks[p.at]) pos = [marks[p.at][0] + (p.dx || 0), y0, marks[p.at][1] + (p.dz || 0)]; else if (C.actors[p.near ?? p.at]) { const o = C.actors[p.near ?? p.at].path.posEnd(); pos = [o[0] + (p.dx ?? 0.5), y0, o[1] + (p.dz ?? 0.12)]; } else { pos = [0, y0, 0]; C.warn(`道具 ${p.id} 的位置无法解析，放到舞台中央`); }
      if (p.on) pos = C.freeSpot(pos, p.id); inst.toWorld(-10, 0, pos, p.rot || 0); C.propLoc[p.id] = { world: pos }; }
  }
  // 初始注视（放在道具之后：可以一开场就盯着某件道具）
  for (const c of S.cast) if (c.attention != null) { const a = C.actors[c.id], st = C.st[c.id]; const tg = C.target(c.attention, a, 0); if (tg !== undefined) { a.gazeAt(-5, tg, { headW: 0.75 }); st.attn = c.attention; st.attnFn = tg; } }
  // 初始手位姿态（如双手背后）
  for (const c of S.cast) if (c.pose) { const n = normalizeAction({ who: c.id, act: c.pose }); if (n && n.act === 'gesture') { CLIPS.gesture.fn(C, C.actors[c.id], C.st[c.id], -6, n); } }

  // —— 逐拍解析时间并写轨 ——
  let cursor = S.lead ?? 0.6; const beats = [];
  const runAction = (x, start, bi) => {
    const a = C.actors[x.who], st = C.st[x.who]; const clip = CLIPS[x.act];
    if (st.off && x.act !== 'enter') { C.warn(`${x.who} 已经下场，忽略之后的 ${x.act}`); return null; }
    // 同一通道不重叠：上一个动作没做完就顺延
    const ch = clip.chan; if (ch !== 'none' && st.busy[ch] > start) start = st.busy[ch] + 0.02;
    if (ch === 'loco' && st.busy.loco2 > start) start = st.busy.loco2;
    const nW = log.warnings.length; const emo0 = st.emo;
    const end = clip.fn(C, a, st, start, x);
    if (ch !== 'none' && ch !== 'gaze' && ch !== 'emo') st.busy[ch] = end;
    if (st.emo !== emo0) C.emoLog[x.who].push({ t: start, spec: st.emo });
    if (x.act === 'avoid') C.markAvoid(x.who, start);
    C.acts[x.who].push({ t0: start, t1: Math.max(end, start + 0.3), act: x.act });
    C.timeline.push({ t0: +start.toFixed(3), t1: +end.toFixed(3), who: x.who, act: x.act, beat: bi, arg: x.text || x.name || x.prop || x.at || x.to || x.emo || '', warn: log.warnings.length > nW });
    return { start, end };
  };
  S.beats.forEach((b, bi) => {
    cursor += b.gap ?? 0; const t0 = cursor; let prev = null; let last = t0; const bInfo = { id: b.id || `b${bi}`, note: b.note || '', t0, shot: b.shot, acts: [] };
    for (const raw of b.do) {
      // 无 who 的条目：舞台提示 / 切镜 / 停顿
      if (isStageItem(raw)) {
        const base = raw.t != null ? t0 + raw.t : (raw.sync === 'with' && prev ? prev.start : raw.sync === 'mid' && prev ? (prev.start + prev.end) / 2 : cursor) + (raw.delay || 0);
        if ('wait' in raw) { cursor = Math.max(cursor, base + (+raw.wait || 0)); continue; }
        if ('cue' in raw) { C.cues[raw.cue] = base; C.audio.push({ t: base, type: 'cue', name: raw.cue }); continue; }
        if ('shot' in raw) { C.cuts.push({ t: base, spec: raw.shot }); continue; }
        if ('music' in raw) { C.audio.push({ t: base, type: 'music', mood: raw.music, ...raw }); continue; }
        if ('sfx' in raw) { C.audio.push({ ...raw, t: base, type: 'sfx', name: raw.sfx }); continue; }
        if ('prop_state' in raw) { const inst = C.props[raw.prop_state]; if (inst) inst.state.to(base, base + (raw.dur ?? 1.2), { ...raw.set }, 'inOut'); continue; } // 道具自身状态的渐变（比如花慢慢蔫下去 / 又精神了一点）
        if ('light' in raw) { C.lightKeys = C.lightKeys || []; C.lightKeys.push({ t: base, v: +raw.light, dur: raw.dur ?? 1.5 }); continue; }
        continue;
      }
      const x = normalizeAction(raw); const clip = CLIPS[x.act];
      let base;
      if (x.t != null) base = t0 + x.t;
      else if (x.sync === 'with' && prev) base = prev.start;
      else if (x.sync === 'mid' && prev) base = (prev.start + prev.end) / 2;
      else { base = cursor;
        // 默认节奏：别人说完话后的反应略微抢在句尾；接话则留一点想的时间
        if (prev && prev.act === 'say' && prev.who !== x.who && x.delay == null) base += x.act === 'say' ? 0.18 : (clip.block ? -0.1 : -0.3);
      }
      let start = Math.max(0.05, base + (x.delay || 0));
      const r = runAction(x, start, bi); if (!r) continue;
      const block = x.block ?? clip.block;
      if (block) cursor = Math.max(cursor, r.end); else cursor = Math.max(cursor, r.start + 0.1);
      last = Math.max(last, r.end);
      prev = { start: r.start, end: r.end, who: x.who, act: x.act }; bInfo.acts.push({ ...x, t0: r.start, t1: r.end });
    }
    cursor = Math.max(cursor, Math.min(last, cursor + 1.5)) + (b.hold ?? 0.35);
    bInfo.t1 = cursor; beats.push(bInfo);
  });
  const dur = cursor + (S.tail ?? 1.2);

  // —— 没写出来的表演：听、看、停顿里的呼吸 ——
  listenPass(C, dur);
  idlePass(C, dur);
  restPass(C, dur);

  // —— 镜头 ——
  const cam = planCamera(C, beats, dur);
  // —— 灯光强度轨 ——
  const light = new Track(S.light ?? 1); for (const k of C.lightKeys || []) light.to(k.t, k.t + k.dur, k.v, 'inOut');
  // —— 冷天：呼吸的白气 ——
  if (C.cold) for (const id in C.actors) { const a = C.actors[id]; for (let n = 0; n * 3.7 < dur + 4; n++) a.puff((n + a.seed % 1 + 0.55) * 3.7 - 2, 0.45); }
  for (const id in C.actors) C.actors[id].freeze();
  C.timeline.sort((p, q) => p.t0 - q.t0);
  return { ok: true, title: S.title || '', logline: S.logline || '', script: S, set, dur, actors: C.actors, order: S.cast.map((c) => c.id), props: C.props, cam: cam.track, shots: cam.shots, subs: C.subs, cues: C.cues, audio: C.audio, says: C.says, beats, light, cold: C.cold, timeline: C.timeline, handovers: C.handovers, log, names: Object.fromEntries(S.cast.map((c) => [c.id, C.st[c.id].name])), C };
}

// 听的人：看向说话的人（除非在躲避目光或脚本另有安排），在句读处给出很小的反应
function listenPass(C, dur) {
  for (const s of C.says) {
    const sp = C.actors[s.who]; const ids = s.to && C.actors[s.to] ? [s.to] : Object.keys(C.actors).filter((k) => k !== s.who);
    for (const id of ids) {
      const a = C.actors[id]; if (a.tr.on.at(s.t0) < 0.5) continue; const px = a.path.at(s.t0).x; if (Math.abs(px) > 5.5) continue; const L = a.per.listen;
      const busy = C.lookedRecently(id, s.t0 - 0.4, s.t0 + 0.9);
      if (!busy) {
        // 说话人在听者背后（超过约 100°）：不会自动把头拧过去——只是微微侧一下头"竖起耳朵"。真要回头，得剧本里写 look/turn。
        const me = a.path.at(s.t0), so = sp.path.at(s.t0); const rel = Math.abs(wrapPi(Math.atan2(so.x - me.x, so.z - me.z) - a.tr.face.at(s.t0)));
        if (rel > 100 * DEG && !C.st[id].sit) { const sd = Math.sign(wrapPi(Math.atan2(so.x - me.x, so.z - me.z) - a.tr.face.at(s.t0))) || 1; const b = a.tr.headYaw.last().v || 0; a.pulse('headYaw', s.t0 + 0.25, s.t0 + 0.6, s.t1 + 1.4, b + 0.2 * sd, b); a.blinks.push(s.t0 + 0.3); }
        else { const tg = s.t0 + L.delay + 0.1 * hash(s.t0 * 3.1); a.gazeAt(tg, (t) => sp.approxHead(t), { headW: L.headW, headDur: L.headDur }); C.looks[id].push({ t0: s.t0, t1: s.t1, auto: true });
          // 腼腆的人：看一眼就垂下目光，过一会儿再看回来（只动眼睛）
          if (L.breakGaze > 0 && s.t1 - tg > 1.7 && hash(s.t0 * 5.3 + strSeed(id) * 7) < L.breakGaze) { const down = (t) => { const c = a.approxChest(t), f = a.tr.face.at(t); return [c[0] + Math.sin(f) * 0.7, c[1] - 0.55, c[2] + Math.cos(f) * 0.7]; }; a.glance(tg + 0.8 + 0.4 * hash(s.t0 * 2.9), down, (t) => sp.approxHead(t), 0.6); } }
      }
      const avoiding = C.looks[id].some((iv) => iv.avoid && iv.t0 <= s.t0 && iv.t1 >= s.t0);
      // 句读处的小反应：按听者当时的情绪选
      const emo = emoAt(C, id, s.t0); const pos = (emo.happy || 0) + (emo.warm || 0) + (emo.moved || 0) + (emo.curious || 0) + (emo.calm || 0) + (emo.relief || 0), neg = (emo.suspicious || 0) + (emo.angry || 0) + (emo.stern || 0) + (emo.hurt || 0);
      s.plan.phrases.slice(0, 3).forEach((ph, i) => { const t = s.t0 + ph.t1 + 0.08; const h = hash(s.t0 * 7.3 + i * 1.9 + strSeed(id) * 10);
        if (avoiding) { if (h > 0.5) a.blinks.push(t); return; }
        if (pos > neg && h > 0.35 - L.nodP) a.pulse('headPitch', t, t + 0.16 * Math.sqrt(L.nod), t + 0.5 * Math.sqrt(L.nod), 0.07 * L.nod, 0);
        else if (neg > 0.3 && h > 0.4) a.pulse('headRoll', t, t + 0.25, t + 1.0, 0.05 * (h > 0.7 ? 1 : -1), 0);
        else a.blinks.push(t + 0.05);
      });
    }
  }
}
function emoAt(C, id, t) { let e = {}; for (const k of C.emoLog[id]) if (k.t <= t) e = k.spec; return e; }
// 长时间没有动作：换一下重心、眨眼、偶尔动一下眼睛 —— "活着的保持"
function idlePass(C, dur) {
  for (const id in C.actors) {
    const a = C.actors[id]; const I = a.per.idle; const iv = C.acts[id].slice().sort((p, q) => p.t0 - q.t0); let t = 0; const gaps = [];
    for (const k of iv) { if (k.t0 - t > 2.6) gaps.push([t + 0.6, k.t0 - 0.5]); t = Math.max(t, k.t1); }
    if (dur - t > 2.6) gaps.push([t + 0.6, dur - 0.3]);
    let n = 0; for (const [g0, g1] of gaps) { let x = g0 + 1.0 + hash(g0 * 1.7 + strSeed(id)) * 1.2; while (x < g1 - 1.0) { const h = hash(x * 2.3 + n); const s = h > 0.5 ? 1 : -1; const A = I.amp;
      // 蹲着/躲着、或者正难过、害怕的时候，不做习惯性的小动作（只留最轻的重心变化）
      const e = emoAt(C, id, x); const low = (e.sad || 0) + (e.afraid || 0) + (e.shocked || 0) + (e.hurt || 0) + (e.guilty || 0) > 0.5 || a.tr.crouchDy.at(x) < -0.05; const kind = low ? 'shift' : I.kind;
      if (a.tr.sit.at(x) < 0.5) {
        if (kind === 'sway') { a.pulse('side', x, x + 1.2, x + 3.4 + h, 0.024 * s * A, 0, 'inOut', 'inOut'); a.pulse('hipSide', x, x + 1.2, x + 3.4 + h, -0.01 * s * A, 0, 'inOut', 'inOut'); }
        else { a.pulse('hipSide', x, x + 0.7, x + 3.2 + h, 0.018 * s * A, 0, 'inOut', 'inOut'); a.pulse('side', x + 0.1, x + 0.8, x + 3.2 + h, -0.012 * s * A, 0, 'inOut', 'inOut'); }
        if (kind === 'bounce' && h > 0.3) { for (const dx of [0.2, 0.62]) { a.pulse('y', x + dx, x + dx + 0.13, x + dx + 0.3, 0.03 * A, 0, 'out', 'in'); (a.tiptoes ||= []).push([x + dx - 0.02, x + dx + 0.36]); } a.pulse('headYaw', x + 1.1, x + 1.35, x + 2.2 + h, 0.3 * s, 0, 'out', 'inOut'); }
      } else a.pulse('bend', x, x + 0.8, x + 2.6, 0.02 * A, 0, 'inOut', 'inOut');
      if (kind === 'look') { a.pulse('headYaw', x + 0.3, x + 0.7, x + 2.0 + h, 0.4 * s, 0, 'inOut', 'inOut'); a.blinks.push(x + 0.35); }
      if (kind === 'fidget') { for (const sd of ['L', 'R']) a.pulse('shrug' + sd, x + 0.2, x + 0.6, x + 1.9, 0.45, 0, 'inOut', 'inOut'); a.pulse('headPitch', x + 0.3, x + 0.7, x + 2.1, 0.09, 0, 'inOut', 'inOut'); a.blinks.push(x + 0.4, x + 0.9); }
      if (h > 0.6) a.blinks.push(x + 0.4);
      x += (3.4 + h * 2) * I.every; n++; } }
  }
}

// 习惯手位：站着、手里没东西、剧本也没安排这只手的时候，手回到这个人习惯放的地方（背着、揣兜、叉腰……）。
// 做法：找出手轨"停在垂手位"的长空档，把带它回垂手位的那个键改成去习惯手位；空档因为走路/坐下/拿东西而结束时提前回到垂手。
function restPass(C, dur) {
  const STEP = 0.1, MIN = 3.0; const near = (v) => Array.isArray(v) && Math.hypot(v[0] - HAND.hang.loc[0], v[1] - HAND.hang.loc[1], v[2] - HAND.hang.loc[2]) < 1e-3;
  const plan = [];
  for (const id in C.actors) { const a = C.actors[id], R = a.per.rest;
    const holding = (side, t) => Object.values(C.props).some((p) => { const o = p.ownerAt(t); return o.kind === 'hand' && o.actor === id && o.side === side; });
    const free = (side, t) => near(a.tr['hand' + side].at(t, (v) => (typeof v === 'function' || !v.loc ? [9, 9, 9] : v.loc))) && !holding(side, t);
    const body = (t) => { const pa = a.path.at(t); return a.tr.sit.at(t) < 0.01 && a.tr.on.at(t) > 0.5 && a.tr.crouchDy.at(t) > -0.03 && (R.walk || !pa.moving) && !(pa.seg && pa.seg.gait === 'run'); };
    for (const side of ['L', 'R']) { const goal = HAND[R[side]]; if (!goal || goal === HAND.hang) continue; const tr = a.tr['hand' + side];
      const ok = (t) => body(t) && free(side, t) && (!R.both || free(side === 'L' ? 'R' : 'L', t));
      let r0 = null; for (let t = 0; t <= dur + STEP; t += STEP) { const k = t <= dur && ok(t); if (k && r0 == null) r0 = t; if (!k && r0 != null) { if (t - STEP - r0 >= MIN) plan.push({ a, side, tr, goal, r0, r1: t - STEP }); r0 = null; } }
    } }
  for (const { a, side, tr, goal, r0, r1 } of plan) {
    // 带它回垂手位的那个键（刚好在空档开头结束）：直接改去习惯手位；找不到（比如刚站起来、刚停步）就补一个键
    const arrive = tr.keys.filter((k) => k.v === HAND.hang && k.t1 <= r0 + 0.15 && k.t1 >= r0 - 0.25).pop();
    const next = tr.keys.find((k) => k.t0 >= r1 - 0.05 && k.t0 <= r1 + 0.35 && k.v !== HAND.hang); // 空档是被下一个手部动作结束的：从习惯手位直接出手
    if (r0 < 0.05) tr.keys[0].v = goal; else if (arrive && arrive.t0 > -1e8) arrive.v = goal; else tr.to(r0 + 0.1, r0 + 0.85, goal, 'inOut');
    if (!next && r1 < dur - 0.2) tr.to(r1 - 0.45, r1 + 0.1, HAND.hang, 'inOut');
    // 下一个动作很急（惊、挡、指）：从背后/兜里直接出手会快得不像话 → 提前把手放回身侧
    if (next) { let peak = 0, prev = null; for (let t = next.t0 - 1 / 30; t <= next.t1 + 0.1; t += 1 / 30) { const w = a.handSolo(side, t); if (prev) peak = Math.max(peak, Math.hypot(w[0] - prev[0], w[1] - prev[1], w[2] - prev[2]) * 30); prev = w; }
      if (peak > 6) tr.to(next.t0 - 0.45, next.t0 - 0.02, HAND.hang, 'inOut'); }
  }
}
