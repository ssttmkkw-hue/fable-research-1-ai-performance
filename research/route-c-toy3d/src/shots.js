// shots.js — 分镜：每个镜头是一段时间上的机位函数。切点都落在动作上（cut on action）。
import { V3, lerp, smooth, clamp, sstep } from './util.js';

const L3 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

// focus: 世界坐标点（对焦在它所在的深度）；ap: 光圈（越大越虚）
export const SHOTS = [
  { name: '1 全景·等', t0: 0, t1: 2.62, fov: 27, ap: 8,
    cam: (u) => { const e = smooth(smooth(u)); return { pos: L3([1.25, 1.02, 5.5], [1.0, 0.74, 3.55], e), look: L3([0.6, 0.97, 0], [0.52, 0.62, -0.2], e), focus: [0.47, 0.6, -0.3] }; } },
  { name: '2 背后的信封', t0: 2.62, t1: 3.75, fov: 31, ap: 11,
    cam: (u) => ({ pos: L3([-2.92, 0.42, 1.56], [-2.84, 0.43, 1.54], u), look: [0.3, 0.52, -0.3], focus: [-1.2 + 0.5 * u, 0.4, 0.06] }) },
  { name: '3 双人·停步', t0: 3.75, t1: 5.6, fov: 30, ap: 10,
    cam: (u) => ({ pos: L3([-0.32, 0.55, 3.55], [-0.22, 0.55, 3.3], smooth(u)), look: [-0.02, 0.56, 0], focus: [-0.3, 0.6, 0] }) },
  { name: '4 过肩·爸？', t0: 5.6, t1: 7.3, fov: 31, ap: 8,
    cam: (u) => ({ pos: L3([-1.38, 0.50, 1.72], [-1.34, 0.53, 1.66], smooth(u)), look: L3([0.05, 0.55, -0.05], [0.04, 0.62, 0.0], sstep(u, 0.1, 0.55)), focus: [0.38, 0.7, -0.05] }) },
  { name: '5 躲开目光', t0: 7.3, t1: 8.08, fov: 31, ap: 11,
    cam: (u) => ({ pos: L3([-0.1, 0.54, 2.42], [-0.1, 0.54, 2.34], u), look: [-0.08, 0.6, 0.05], focus: [-0.1, 0.6, 0.08] }) },
  { name: '6 探头—转身挡', t0: 8.08, t1: 9.62, fov: 30, ap: 11,
    cam: (u) => ({ pos: L3([-2.32, 0.50, 0.76], [-2.22, 0.52, 0.72], smooth(u)), look: [-0.05, 0.57, 0.22], focus: [-0.1, 0.7, 0.3] }) },
  { name: '7 沉默·叹气', t0: 9.62, t1: 11.25, fov: 30, ap: 12,
    cam: (u) => ({ pos: L3([0.02, 0.54, 2.1], [-0.02, 0.54, 1.86], smooth(u)), look: [-0.16, 0.62, 0.05], focus: [-0.5, 0.7, 0.05] }) },
  { name: '8 交接', t0: 11.25, t1: 13.25, fov: 30, ap: 11,
    cam: (u) => ({ pos: L3([-0.1, 0.52, 2.3], [-0.08, 0.52, 2.12], smooth(u)), look: [-0.09, 0.57, 0.1], focus: [-0.05, 0.5, 0.2] }) },
  { name: '9 沉默', t0: 13.25, t1: 15.01, fov: 26, ap: 12,
    cam: (u) => ({ pos: L3([-0.26, 0.54, 2.02], [-0.24, 0.54, 1.84], smooth(u)), look: [-0.06, 0.645, 0.05], focus: [0.3, 0.8, 0.1] }) },
];

export function shotAt(t) {
  let s = SHOTS[0];
  for (const x of SHOTS) if (t >= x.t0) s = x;
  const u = clamp((t - s.t0) / (s.t1 - s.t0));
  const c = s.cam(u);
  return { name: s.name, fov: s.fov, ap: s.ap, pos: c.pos, look: c.look, focus: c.focus, t0: s.t0 };
}
