// 数学与缓动工具（无状态，纯函数）
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, x) => (b === a ? 0 : clamp((x - a) / (b - a)));
export const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };
export const remap = (x, a, b, c, d) => lerp(c, d, invLerp(a, b, x));

// 向量（数组 [x,y,z]）
export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const addScaled = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

// 绕轴旋转（Rodrigues）
export function rotAxis(v, axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const k = axis, kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

// 缓动
export const ease = {
  linear: (t) => t,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  inOut: (t) => smooth(t),
  inOut3: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out3: (t) => 1 - Math.pow(1 - t, 3),
  in3: (t) => t * t * t,
  // 带过冲的落定（动画里的 settle）
  back: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  // 弹性落定：阻尼振荡，适合"站定""放下"
  settle: (t) => { if (t <= 0) return 0; if (t >= 1) return 1; return 1 - Math.exp(-6.5 * t) * Math.cos(9 * t) * (1 - t); },
  // 先反向一点再出发（anticipation）
  antic: (t) => { const c1 = 1.4, c3 = c1 + 1; return t < 0.5 ? (Math.pow(2 * t, 2) * ((c3 * 1.2 + 1) * 2 * t - c3 * 1.2)) / 2 : (Math.pow(2 * t - 2, 2) * ((c1 + 1) * (t * 2 - 2) + c1) + 2) / 2; },
};

// 可复现随机
export function hash(n) { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453123; return x - Math.floor(x); }
export function hash2(a, b) { return hash(a * 157.31 + b * 71.17 + 0.123); }
export function strSeed(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
// 一维平滑噪声（值噪声），返回 -1..1
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) * 2 - 1;
}
// 分形噪声
export function fbm1(x, seed = 0) { return noise1(x, seed) * 0.6 + noise1(x * 2.13 + 7.1, seed + 3) * 0.28 + noise1(x * 4.31 + 1.7, seed + 9) * 0.12; }

// 角度
export const wrapPi = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
export const lerpAngle = (a, b, t) => a + wrapPi(b - a) * t;

// 颜色
export function hexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function rgba(c, a = 1) { const [r, g, b] = typeof c === 'string' ? hexToRgb(c) : c; return `rgba(${r | 0},${g | 0},${b | 0},${a})`; }
export function mixColor(a, b, t) { const A = typeof a === 'string' ? hexToRgb(a) : a, B = typeof b === 'string' ? hexToRgb(b) : b; return [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]; }
export function shade(c, k) { const [r, g, b] = typeof c === 'string' ? hexToRgb(c) : c; return k >= 0 ? rgba([lerp(r, 255, k), lerp(g, 255, k), lerp(b, 255, k)]) : rgba([r * (1 + k), g * (1 + k), b * (1 + k)]); }

// 两骨 IK（3D）。root→target，骨长 a,b，pole 是肘/膝倾向的方向。返回中间关节位置与实际末端
export function ik2(root, target, a, b, pole) {
  let d = sub(target, root); let L = len(d);
  const maxL = (a + b) * 0.999, minL = Math.abs(a - b) * 1.001 + 1e-4;
  if (L > maxL) { d = mul(d, maxL / L); L = maxL; } else if (L < minL) { d = L < 1e-6 ? [0, -minL, 0] : mul(d, minL / L); L = minL; }
  const dir = mul(d, 1 / L);
  // pole 去掉沿 dir 的分量
  let p = sub(pole, mul(dir, dot(pole, dir)));
  if (len(p) < 1e-5) { p = cross(dir, [0, 0, 1]); if (len(p) < 1e-5) p = cross(dir, [1, 0, 0]); }
  p = norm(p);
  const x = (a * a - b * b + L * L) / (2 * L);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const mid = add(add(root, mul(dir, x)), mul(p, h));
  return { mid, end: add(root, d) };
}

// 凸包（2D 点 [x,y]），返回逆时针顶点
export function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  const up = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop();
  return lo.concat(up);
}
