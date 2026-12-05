// body.js — reusable "body mechanics" on top of Rig: foot stepping, pelvis height from leg reach,
// hanging arms, hand orientation helpers. All pure functions of t.
import * as THREE from 'three';
import { frameQuat, qYPR, qYaw, X, Y, Z } from './rig.js';
import { clamp, lerp, seg, sstep } from './util.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion;
export const v3 = (x, y, z) => new V3(x, y, z);
export const DEG = Math.PI / 180;

const lerpAng = (a, b, u) => a + (((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * u;

/**
 * Foot state at time t.
 * init = {x,z,yaw}; steps = [{t0,t1,x,z,yaw,h?,roll?,pre?}] sorted (t0 = lift-off, t1 = touch-down).
 * roll: heel-to-toe walking step (heel strike + toe-off); otherwise a flat "shuffle" step.
 */
export function footAt(t, init, steps) {
  let cur = init;
  for (const s of steps) {
    const phi0 = s.roll ? 0.55 : 0.22, psi0 = s.roll ? 0.32 : 0.0;
    if (t >= s.t1) { cur = s; continue; }
    if (t >= s.t0) {
      const u = (t - s.t0) / (s.t1 - s.t0);
      const e = sstep(u);
      return {
        x: lerp(cur.x, s.x, e), z: lerp(cur.z, s.z, e), yaw: lerpAng(cur.yaw, s.yaw, sstep(u)),
        lift: (s.h ?? 0.055) * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.85)), 1.2),
        heel: phi0 * (1 - sstep(seg(u, 0.0, 0.5))), toe: psi0 * sstep(seg(u, 0.5, 1.0)), air: sstep(clamp(4 * Math.min(u, 1 - u))),
      };
    }
    const pre = s.pre ?? (s.roll ? 0.24 : 0.12);
    const k = sstep(seg(t, s.t0 - pre, s.t0));
    return { x: cur.x, z: cur.z, yaw: cur.yaw, lift: 0, heel: phi0 * k, toe: landToe(t, cur), air: 0 };
  }
  return { x: cur.x, z: cur.z, yaw: cur.yaw, lift: 0, heel: 0, toe: landToe(t, cur), air: 0 };
}
function landToe(t, cur) {
  if (cur.t1 === undefined || !cur.roll) return 0;
  return 0.32 * (1 - sstep(seg(t, cur.t1, cur.t1 + 0.13)));
}

/** ankle joint position + foot world rotation for a foot state (ground at y=0) */
export function ankleOf(rig, side, f) {
  const toes = rig.byName[side + 'Toes'].off;
  const h = rig.len.ankle;
  const ball = v3(0, -h, toes.z), heel = v3(0, -h, -0.3 * toes.z - 0.02);
  const D = qYPR(f.yaw, f.heel - f.toe, 0);
  const piv = f.heel >= f.toe ? ball : heel;
  const yq = qYaw(f.yaw);
  const ground = v3(0, 0, piv.z).applyQuaternion(yq).add(v3(f.x, 0, f.z));
  const ankle = ground.sub(piv.clone().applyQuaternion(D));
  ankle.y += f.lift;
  return { ankle, D, toe: -f.heel * (1 - 0.6 * f.air) };
}

const softmin = (a, b, k = 160) => -Math.log(Math.exp(-k * a) + Math.exp(-k * b)) / k;

/** highest hips.y that keeps both legs within reach (for hips at x,z with rotation D) */
export function hipsHeight(rig, x, z, D, nominal, aL, aR, fL, fR) {
  const lim = (side, a, f) => {
    const off = rig.byName[side + 'UpperLeg'].off.clone().applyQuaternion(D);
    const dx = a.ankle.x - (x + off.x), dz = a.ankle.z - (z + off.z);
    const L = rig.len.leg * 0.996;
    const hgt = Math.sqrt(Math.max(1e-4, L * L - dx * dx - dz * dz));
    return a.ankle.y + hgt - off.y;
  };
  return softmin(nominal, softmin(lim('left', aL, fL), lim('right', aR, fR)));
}

/** world delta quaternion for a hand given finger direction and palm normal (world) */
export function handQ(side, finger, palm) {
  const sx = side === 'left' ? 1 : -1;
  return frameQuat(v3(sx, 0, 0), v3(0, -1, 0), finger, palm);
}

/** stance: foot plants for a body centred at (cx,cz) facing yaw */
export function stance(cx, cz, yaw, half = 0.085, stagger = 0, toeOut = 7 * DEG) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const lx = fz, lz = -fx; // left direction
  return {
    left: { x: cx + lx * half - fx * stagger, z: cz + lz * half - fz * stagger, yaw: yaw + toeOut },
    right: { x: cx - lx * half + fx * stagger, z: cz - lz * half + fz * stagger, yaw: yaw - toeOut },
  };
}

export const RELAX = { thumb: [0.25, 0.25], index: 0.28, middle: 0.38, ring: 0.46, little: 0.52 };
export const PINCH = { thumb: [0.75, 0.5], index: 0.42, middle: 0.45, ring: 0.55, little: 0.62 };
export const FLAT = { thumb: [0.15, 0.1], index: 0.08, middle: 0.1, ring: 0.12, little: 0.16 };
export const FIST = { thumb: [0.6, 0.7], index: 1.2, middle: 1.25, ring: 1.3, little: 1.3 };
export function mixFingers(a, b, u) {
  const o = { thumb: [lerp(a.thumb[0], b.thumb[0], u), lerp(a.thumb[1], b.thumb[1], u)] };
  for (const k of ['index', 'middle', 'ring', 'little']) o[k] = lerp(a[k], b[k], u);
  return o;
}
export { lerpAng };
