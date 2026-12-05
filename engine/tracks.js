// 时间轨：每个通道是一串"到 t0 为止保持旧值，t0→t1 过渡到新值"的键。
// 过渡是对"前面所有键在当前时刻的结果"做混合，所以键可以重叠（中途改主意不会跳变）。
import { ease as EASE, lerp, clamp } from './math.js';

const isNum = (v) => typeof v === 'number';
function blend(a, b, k) {
  if (isNum(a)) return lerp(a, b, k);
  if (Array.isArray(a)) return a.map((x, i) => lerp(x, b[i], k));
  const o = {}; for (const key in a) o[key] = key in b ? blend(a[key], b[key], k) : a[key];
  for (const key in b) if (!(key in a)) o[key] = b[key];
  return o;
}

export class Track {
  constructor(v0) { this.keys = [{ t0: -1e9, t1: -1e9, v: v0, e: 'inOut' }]; }
  // v 可以是数、数组、数值字典，或 (t)=>值 的函数（动态目标）
  to(t0, t1, v, e = 'inOut', extra) {
    if (t1 < t0) t1 = t0;
    const k = { t0, t1, v, e, ...extra };
    // 按 t0 排序插入（稳定）
    let i = this.keys.length; while (i > 1 && this.keys[i - 1].t0 > t0) i--;
    this.keys.splice(i, 0, k);
    return this;
  }
  set(t, v) { return this.to(t, t, v, 'linear'); }
  // 在 t0..t1 之间做一个"去了又回来"的脉冲
  pulse(t0, tPeak, t1, v, base, e1 = 'out', e2 = 'inOut') { this.to(t0, tPeak, v, e1); this.to(tPeak, t1, base, e2); return this; }
  at(t, map) {
    const ks = this.keys;
    const val = (k) => { const v = typeof k.v === 'function' ? k.v(t) : k.v; return map ? map(v, k) : v; };
    // 从最后一个"已完成"的键开始即可（它之前的都被它盖住了）
    let start = 0;
    for (let i = ks.length - 1; i > 0; i--) if (ks[i].t1 <= t) { start = i; break; }
    let acc = val(ks[start]);
    for (let i = start + 1; i < ks.length; i++) {
      const k = ks[i]; if (k.t0 > t) break;
      const u = k.t1 > k.t0 ? clamp((t - k.t0) / (k.t1 - k.t0)) : 1;
      let v = val(k);
      if (u >= 1) { acc = v; continue; }
      const w = (EASE[k.e] || EASE.inOut)(u);
      if (k.arc) { const a = Math.sin(Math.PI * u); v = v.map((x, j) => x + k.arc[j] * a); }
      acc = blend(acc, v, w);
    }
    return acc;
  }
  last() { return this.keys[this.keys.length - 1]; }
  endTime() { return Math.max(...this.keys.map((k) => k.t1)); }
}

// 行走路径：若干直线段，位置是时间的函数；同时给出累计路程（驱动步态）
export class PathTrack {
  constructor(x, z) { this.segs = []; this.x0 = x; this.z0 = z; }
  posEnd() { const s = this.segs[this.segs.length - 1]; return s ? [s.x1, s.z1] : [this.x0, this.z0]; }
  timeEnd() { const s = this.segs[this.segs.length - 1]; return s ? s.t1 : -1e9; }
  walk(t0, to, speed = 1.0, opt = {}) {
    const [x0, z0] = this.posEnd(); const d = Math.hypot(to[0] - x0, to[1] - z0);
    const dur = opt.dur ?? Math.max(0.35, d / speed + 0.35);
    const d0 = this.segs.reduce((a, s) => a + s.d, 0);
    if (d < 1e-4) return t0;
    this.segs.push({ t0, t1: t0 + dur, x0, z0, x1: to[0], z1: to[1], d, d0, c0: d0, cd: d, dx: (to[0] - x0) / d, dz: (to[1] - z0) / d, e: opt.ease || 'walk', gait: opt.gait || 'normal', kf: !!opt.keepFace });
    return t0 + dur;
  }
  // 经过若干拐点连续地走（不在拐点停步）：整条折线算一次行走，步态相位连续
  walkVia(t0, pts, speed = 1.0, opt = {}) {
    let [x, z] = this.posEnd(); const c0 = this.segs.reduce((a, s) => a + s.d, 0); let d0 = c0; let t = t0; const segs = [];
    const P = pts.filter((p, i) => Math.hypot(p[0] - (i ? pts[i - 1][0] : x), p[1] - (i ? pts[i - 1][1] : z)) > 0.03);
    P.forEach((to, i) => { const d = Math.hypot(to[0] - x, to[1] - z); const first = i === 0, last = i === P.length - 1; const e = first && last ? 'walk' : first ? 'in' : last ? 'out' : 'lin';
      const dur = d / speed + (e === 'walk' ? 0.35 : e === 'lin' ? 0 : 0.175);
      const sg = { t0: t, t1: t + dur, x0: x, z0: z, x1: to[0], z1: to[1], d, d0, c0, cd: 0, dx: (to[0] - x) / d, dz: (to[1] - z) / d, e, gait: opt.gait || 'normal' };
      segs.push(sg); this.segs.push(sg); x = to[0]; z = to[1]; d0 += d; t += dur; });
    for (const sg of segs) sg.cd = d0 - c0;
    return { t1: t, segs };
  }
  at(t) {
    let x = this.x0, z = this.z0, dist = 0, speed = 0, dir = null, moving = 0, seg = null;
    for (const s of this.segs) {
      if (t >= s.t1) { x = s.x1; z = s.z1; dist = s.d0 + s.d; continue; }
      if (t < s.t0) break;
      const u = (t - s.t0) / (s.t1 - s.t0);
      const w = segEase(s.e, u); const ua = Math.min(u, 0.99), wa = segEase(s.e, ua), wb = segEase(s.e, ua + 0.01); // 段尾用后向差分，免得速度在拐点处假性归零
      x = lerp(s.x0, s.x1, w); z = lerp(s.z0, s.z1, w); dist = s.d0 + s.d * w;
      speed = (s.d * (wb - wa)) / (0.01 * (s.t1 - s.t0));
      dir = [(s.x1 - s.x0) / (s.d || 1), (s.z1 - s.z0) / (s.d || 1)]; moving = 1; seg = s;
      break;
    }
    return { x, z, dist, speed, dir, moving, seg };
  }
  // 路程 d 处的点（给脚落点用）
  pointAt(d) {
    let x = this.x0, z = this.z0, dir = [1, 0];
    for (const s of this.segs) {
      dir = [(s.x1 - s.x0) / (s.d || 1), (s.z1 - s.z0) / (s.d || 1)];
      if (d <= s.d0 + s.d) { const u = s.d ? clamp((d - s.d0) / s.d) : 1; return { x: lerp(s.x0, s.x1, u), z: lerp(s.z0, s.z1, u), dir, kf: s.kf }; }
      x = s.x1; z = s.z1;
    }
    return { x, z, dir };
  }
  total() { return this.segs.reduce((a, s) => a + s.d, 0); }
}
function segEase(e, u) { // 折线行走：第一段只起步、最后一段只收步、中间匀速
  if (e === 'lin') return u; const a = 0.22;
  if (e === 'in') { const v = 1 / (1 - a / 2); return u < a ? (v * u * u) / (2 * a) : v * (u - a / 2); }
  if (e === 'out') { const r = 1 - u; const v = 1 / (1 - a / 2); return 1 - (r < a ? (v * r * r) / (2 * a) : v * (r - a / 2)); }
  return walkEase(u);
}
// 走路的速度曲线：起步、匀速、收步
function walkEase(u) { const a = 0.22; // 加减速各占的比例
  const v = 1 / (1 - a); if (u < a) return (v * u * u) / (2 * a); if (u > 1 - a) { const r = 1 - u; return 1 - (v * r * r) / (2 * a); } return v * (u - a / 2); }
