// actor.js — 表演层的通用积木（与具体剧本无关）：
//   脚步（落地即钉死，不滑步）、骨盆跟随、视线分配（眼→头）、表情预设混合、手的弧线轨道
import * as THREE from 'three';
import { clamp, lerp, smooth, EASE, V3, catmull } from './util.js';

const _a = V3(), _b = V3(), _e = new THREE.Euler(), _q = new THREE.Quaternion();
export const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// ── 脚步 ──────────────────────────────────────────────
// init: {L:{p:[x,y,z]|fn(t), yaw}, R:{…}}；steps: [{f:'L'|'R', t0, t1, p:[x,y,z], yaw, h}]
// 摆动之外的时间脚被钉在落点上 —— 这就是不滑步的全部秘密。
export function makeFeet(init, steps) {
  const by = { L: steps.filter((s) => s.f === 'L'), R: steps.filter((s) => s.f === 'R') };
  const poseOf = (side, k, t) => {
    if (k < 0) { const i = init[side]; const p = typeof i.p === 'function' ? i.p(Math.min(t, by[side][0] ? by[side][0].t0 : t)) : i.p; return { p, yaw: i.yaw || 0 }; }
    const s = by[side][k]; return { p: s.p, yaw: s.yaw ?? poseOf(side, k - 1, t).yaw };
  };
  const foot = (side, t) => {
    const list = by[side];
    let k = -1;
    while (k + 1 < list.length && list[k + 1].t0 <= t) k++;
    if (k < 0 || t >= list[k].t1) { const a = poseOf(side, k, t); return { pos: V3(a.p[0], a.p[1], a.p[2]), yaw: a.yaw, pitch: 0, air: 0 }; }
    const s = list[k], a = poseOf(side, k - 1, s.t0), b = poseOf(side, k, t);
    const u = (t - s.t0) / (s.t1 - s.t0);
    const e = smooth(clamp(u * 1.08)); // 水平方向略早到，落地前有一小段几乎垂直下落
    const h = s.h ?? 0.06;
    const lift = Math.pow(Math.sin(Math.PI * u), 0.85) * h;
    const pos = V3(lerp(a.p[0], b.p[0], e), lerp(a.p[1], b.p[1], smooth(u)) + lift, lerp(a.p[2], b.p[2], e));
    // 蹬地时脚尖朝下、落地前脚尖翘起
    const pitch = (s.roll ?? 1) * (0.55 * Math.sin(Math.PI * clamp(u * 1.6)) * (1 - u) - 0.42 * Math.pow(Math.sin(Math.PI * clamp((u - 0.45) / 0.55)), 2) * (1 - u * u * u));
    return { pos, yaw: lerp(a.yaw, b.yaw, smooth(u)), pitch, air: Math.sin(Math.PI * u) };
  };
  return (t) => ({ L: foot('L', t), R: foot('R', t) });
}

// 站立时骨盆最高能到哪（两条腿都够得着脚踝）
export function reachHeight(spec, px, pz, yaw, feet, maxH) {
  let h = maxH;
  const L = (spec.thigh + spec.shin) * 0.985;
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1, f = feet[side];
    const hx = px + Math.cos(yaw) * sg * spec.hipW, hz = pz - Math.sin(yaw) * sg * spec.hipW;
    const dh = Math.hypot(f.pos.x - hx, f.pos.z - hz);
    if (f.air > 0.05) continue; // 摆动腿不约束高度
    const top = f.pos.y + spec.ankleH + Math.sqrt(Math.max(0.0004, L * L - dh * dh)) + 0.02;
    h = Math.min(h, top);
  }
  return h;
}

// ── 分段轨道（返回相邻两个 key 的索引与权重）──────────────
// keys: [{t, dur}]：在 [t, t+dur] 内从上一个过渡到这一个。
export function segWeights(keys, t, lag = 0, durMul = 1, ease = 'io') {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].t + lag <= t) i++;
  if (i === 0) return [[0, 1]];
  const k = keys[i], d = (k.dur ?? 0.18) * durMul;
  const u = EASE[k.ease || ease](clamp((t - k.t - lag) / d));
  if (u >= 1) return [[i, 1]];
  // 上一个 key 的过渡如果还没结束，这里不追究（把 key 排得不重叠即可）
  return [[i - 1, 1 - u], [i, u]];
}

// ── 视线：眼睛先到，头滞后跟上一部分，剩下的由瞳孔补 ───────────
// keys: [{t, to:'name', dur?, hf?（头跟随比例 0..1）, hdur?, hlag?}]；targets: {name: (t)=>Vector3}
export function solveGaze(keys, targets, t, headCenter, chestYaw, maxDown = 0.5) {
  const eye = V3();
  for (const [i, w] of segWeights(keys, t)) eye.addScaledVector(targets[keys[i].to](t), w);
  let yaw = 0, pitch = 0;
  const hk = keys.map((k) => ({ t: k.t + (k.hlag ?? 0.07), dur: k.hdur ?? Math.max(0.34, (k.dur ?? 0.18) * 2.3), ease: k.hease || 'io2' }));
  // 每个 key 希望头转到的角度；glance（0..1）表示「主要是眼睛在看」，头只朝新目标挪一小部分
  const ang = (i) => {
    const k = keys[i], p = targets[k.to](t);
    const dx = p.x - headCenter.x, dy = p.y - headCenter.y, dz = p.z - headCenter.z;
    const hf = k.hf ?? 0.8;
    const a = [clamp(wrapPi(Math.atan2(dx, dz) - chestYaw), -1.5, 1.5) * hf, clamp(Math.atan2(-dy, Math.hypot(dx, dz)), -0.6, maxDown) * (k.hfp ?? hf * 0.85)];
    if (k.glance != null && i > 0) { const b = ang(i - 1); return [b[0] + (a[0] - b[0]) * k.glance, b[1] + (a[1] - b[1]) * k.glance]; }
    return a;
  };
  for (const [i, w] of segWeights(hk, t)) { const a = ang(i); yaw += w * a[0]; pitch += w * a[1]; }
  return { eye, headYaw: chestYaw + yaw, headPitch: pitch };
}

// 瞳孔偏移（头部局部坐标里视线的方向）
export function pupilOffset(eye, headCenter, headQ) {
  _a.subVectors(eye, headCenter).applyQuaternion(_q.copy(headQ).invert());
  const gx = Math.atan2(_a.x, _a.z) / 0.62, gy = Math.atan2(-_a.y, Math.hypot(_a.x, _a.z)) / 0.5;
  return [clamp(gx, -1, 1), clamp(gy, -1, 1)];
}

// ── 表情：具名预设之间连续混合 ──────────────────────────
export function blendExpr(keys, presets, base, t) {
  const out = { ...base };
  const ws = segWeights(keys, t, 0, 1, 'io');
  for (const k in out) {
    let v = 0;
    for (const [i, w] of ws) { const p = presets[keys[i].to]; v += w * (p[k] ?? base[k]); }
    out[k] = v;
  }
  return out;
}

// 眨眼：times 里每个时刻闭一次眼（约 0.16 s），返回 0..1
export function blinkAt(times, t) {
  let b = 0;
  for (const bt of times) {
    const [t0, len] = Array.isArray(bt) ? bt : [bt, 0.17];
    const u = (t - t0) / len;
    if (u > 0 && u < 1) b = Math.max(b, u < 0.4 ? smooth(u / 0.4) : 1 - smooth((u - 0.4) / 0.6));
  }
  return b;
}

// ── 手：关键帧位置可以写在不同坐标系里（p 骨盆 / c 胸 / r 根 / w 世界 / 函数），按当前姿势换到世界后走 Catmull-Rom 弧线
// keys: [{t, s:'p', p:[x,y,z] | fn(t)=>Vector3, ease}]
export function handPos(keys, t, rig, B) {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].t <= t) i++;
  const W = (k) => (typeof k.p === 'function' ? k.p(t).clone() : rig.toWorld(B, k.s || 'p', k.p));
  if (i >= keys.length - 1) return W(keys[keys.length - 1]);
  if (t <= keys[0].t) return W(keys[0]);
  const k1 = keys[i], k2 = keys[i + 1];
  const u = EASE[k2.ease || 'io']((t - k1.t) / (k2.t - k1.t));
  const p1 = W(k1), p2 = W(k2);
  if (k2.line) return p1.lerp(p2, u);
  const p0 = i > 0 ? W(keys[i - 1]) : p1, p3 = i + 2 < keys.length ? W(keys[i + 2]) : p2;
  // 弧线：在直线插值上叠加一部分 Catmull-Rom 的偏移（避免过冲太大）
  const cr = catmull(p0, p1, p2, p3, u, V3());
  const lin = p1.clone().lerp(p2, u);
  return lin.lerp(cr, k2.arc ?? 0.6);
}
