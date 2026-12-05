// util.js — 纯函数工具：缓动、关键帧轨道、确定性噪声、两骨 IK
import * as THREE from 'three';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t); return t * t * t * (t * (6 * t - 15) + 10); };
export const ramp = (t, a, b) => clamp((t - a) / (b - a));
export const sstep = (t, a, b) => smooth(ramp(t, a, b));
// 0→1→0 的包络：a..b 升起，c..d 落下
export const pulse = (t, a, b, c, d) => sstep(t, a, b) * (1 - sstep(t, c, d));
// 钟形脉冲（中心 c，半宽 w）
export const bump = (t, c, w) => { const u = clamp(1 - Math.abs(t - c) / w); return u * u * (3 - 2 * u); };

export const EASE = {
  lin: (u) => u,
  io: smooth,
  io2: smoother,
  in: (u) => u * u,
  out: (u) => 1 - (1 - u) * (1 - u),
  out3: (u) => 1 - Math.pow(1 - u, 3),
  in3: (u) => u * u * u,
  // 过冲后回落（settle）
  back: (u) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); },
  // 先反向一点再出发（anticipation）
  ant: (u) => { const s = 1.4; return u * u * ((s + 1) * u - s); },
  // 预备 + 过冲
  antback: (u) => { const s = 1.2 * 1.525; u *= 2; if (u < 1) return 0.5 * (u * u * ((s + 1) * u - s)); u -= 2; return 0.5 * (u * u * ((s + 1) * u + s) + 2); },
  // 阻尼弹簧式落定
  spring: (u) => 1 - (1 - u) * Math.exp(-4.5 * u) * Math.cos(9.5 * u),
  hold: (u) => (u >= 1 ? 1 : 0),
};

// 关键帧轨道：keys = [[t, value, ease?], ...]，ease 作用于「到达该帧」的那一段。
// value 可以是数字或等长数组。返回 f(t)。
export function track(keys, defEase = 'io') {
  const n = keys.length;
  const isArr = Array.isArray(keys[0][1]);
  return (t) => {
    if (t <= keys[0][0]) return isArr ? keys[0][1].slice() : keys[0][1];
    if (t >= keys[n - 1][0]) return isArr ? keys[n - 1][1].slice() : keys[n - 1][1];
    let i = 1;
    while (keys[i][0] < t) i++;
    const a = keys[i - 1], b = keys[i];
    const u = EASE[b[2] || defEase]((t - a[0]) / (b[0] - a[0]));
    if (!isArr) return a[1] + (b[1] - a[1]) * u;
    const out = new Array(a[1].length);
    for (let k = 0; k < out.length; k++) out[k] = a[1][k] + (b[1][k] - a[1][k]) * u;
    return out;
  };
}

// 具名目标之间的切换轨道：keys=[[t,'name',ease?,dur?]]；到达时间为 t，过渡时长 dur（默认 0.3）。
// 返回 (t) => [{name, w}, ...]（权重和为 1，至多两项）
export function nameTrack(keys, defDur = 0.3, defEase = 'io') {
  return (t) => {
    let i = 0;
    while (i + 1 < keys.length && keys[i + 1][0] - (keys[i + 1][3] ?? defDur) <= t) i++;
    const cur = keys[i];
    if (i === 0) return [{ name: cur[1], w: 1 }];
    const dur = cur[3] ?? defDur;
    const u = EASE[cur[2] || defEase](clamp((t - (cur[0] - dur)) / dur));
    if (u >= 1) return [{ name: cur[1], w: 1 }];
    return [{ name: keys[i - 1][1], w: 1 - u }, { name: cur[1], w: u }];
  };
}

// 确定性哈希与 1D 平滑噪声（-1..1）
export function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return s - Math.floor(s); }
export function noise1(t, seed = 0) {
  const i = Math.floor(t), f = t - i;
  const a = hash(i + seed * 57.3), b = hash(i + 1 + seed * 57.3);
  const u = f * f * (3 - 2 * f);
  return (a + (b - a) * u) * 2 - 1;
}
// 两个倍频的噪声，看起来更「活」
export const fnoise = (t, seed = 0) => noise1(t, seed) * 0.65 + noise1(t * 2.3 + 11.1, seed + 3) * 0.35;

// 两骨解析 IK。返回中间关节位置（写入 outMid），并把实际末端写入 outEnd（够不着时允许玩具式拉伸 stretch 倍）。
const _d = new THREE.Vector3(), _p = new THREE.Vector3();
export function ik2(root, target, l1, l2, pole, outMid, outEnd, stretch = 1.12) {
  _d.subVectors(target, root);
  let dist = _d.length();
  if (dist < 1e-5) { _d.set(0, -1, 0); dist = 1e-5; }
  const maxL = (l1 + l2) * 0.995;
  let s = 1;
  if (dist > maxL) {
    s = Math.min(stretch, dist / maxL);
    if (dist > maxL * s) dist = maxL * s;
  }
  const minL = Math.abs(l1 - l2) * 1.05 + 0.01;
  if (dist < minL) dist = minL;
  _d.normalize();
  const L1 = l1 * s, L2 = l2 * s;
  const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-8) _p.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _p.normalize();
  outMid.copy(root).addScaledVector(_d, a).addScaledVector(_p, h);
  outEnd.copy(root).addScaledVector(_d, dist);
  return s;
}

// Catmull-Rom（向量数组），用于让手走弧线
export function catmull(p0, p1, p2, p3, u, out) {
  const u2 = u * u, u3 = u2 * u;
  const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
  return out.set(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y), f(p0.z, p1.z, p2.z, p3.z));
}

export const deg = (d) => d * Math.PI / 180;
