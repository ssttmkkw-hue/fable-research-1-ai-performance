// util.js — time-curve helpers. Everything here is a pure function of t.
import * as THREE from 'three';

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, u) => a + (b - a) * u;
export const seg = (t, t0, t1) => clamp((t - t0) / (t1 - t0));
export const sstep = (u) => u * u * (3 - 2 * u);
export const sstep5 = (u) => u * u * u * (u * (u * 6 - 15) + 10);
export const pulse = (t, t0, t1, fade = 0.2) => sstep(seg(t, t0, t0 + fade)) * (1 - sstep(seg(t, t1 - fade, t1)));

export const EASE = {
  lin: (u) => u,
  io: sstep5,                               // slow in / slow out
  soft: sstep,
  o: (u) => sstep5(Math.pow(u, 0.6)),       // quick (but C1) start, long settle
  i: (u) => u * u * u,                      // slow start
  // overshoot then settle (8%): for arrivals with weight
  back: (u) => sstep5(Math.pow(Math.min(1, u / 0.7), 0.7)) + 0.06 * Math.sin(Math.PI * sstep(clamp((u - 0.4) / 0.6))),
  // anticipation: dips ~7% the wrong way first, then goes
  ant: (u) => { const c = 1.6; const e = u * u * ((c + 1) * u - c); return lerp(e, sstep5(u), u); },
  // anticipation + overshoot
  antback: (u) => { const a = EASE.ant(u), b = EASE.back(u); return lerp(a, b, sstep(u)); },
};

/**
 * Keyframe track. keys = [[time, value, ease?], ...] (ease belongs to the segment that ENDS at that key).
 * value may be a number or an array of numbers. Holds are just repeated values.
 */
export function K(t, keys) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 1;
  while (keys[i][0] < t) i++;
  const a = keys[i - 1], b = keys[i];
  const u = (EASE[b[2] || 'io'])((t - a[0]) / (b[0] - a[0]));
  if (typeof a[1] === 'number') return a[1] + (b[1] - a[1]) * u;
  const out = new Array(a[1].length);
  for (let k = 0; k < out.length; k++) out[k] = a[1][k] + (b[1][k] - a[1][k]) * u;
  return out;
}
export const KV = (t, keys) => { const v = K(t, keys); return new THREE.Vector3(v[0], v[1], v[2]); };

/** Quaternion keyframe track (slerp). keys = [[time, Quaternion, ease?], ...] */
export function KQ(t, keys) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1].clone();
  if (t >= keys[n - 1][0]) return keys[n - 1][1].clone();
  let i = 1;
  while (keys[i][0] < t) i++;
  const a = keys[i - 1], b = keys[i];
  const u = (EASE[b[2] || 'io'])((t - a[0]) / (b[0] - a[0]));
  return a[1].clone().slerp(b[1], u);
}

/** smooth deterministic value noise in [-1,1] */
export function noise(t, seed = 0) {
  const i = Math.floor(t), f = t - i;
  const h = (n) => { const x = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453; return x - Math.floor(x); };
  const u = f * f * (3 - 2 * f);
  return (h(i) * (1 - u) + h(i + 1) * u) * 2 - 1;
}

/** blink track: 1 = closed. times = list of blink start times */
export function blink(t, times, dur = 0.24) {
  let v = 0;
  for (const b of times) {
    const u = (t - b) / dur;
    if (u > 0 && u < 1) v = Math.max(v, u < 0.35 ? sstep(u / 0.35) : 1 - sstep((u - 0.35) / 0.65));
  }
  return v;
}

/**
 * Gaze track: keys = [[time, [x,y,z] | fn(t)->Vector3, dur?], ...] — at `time` the gaze starts
 * moving to the new target and arrives after `dur`. `delay`/`scale` shift it for head/chest so that
 * eyes lead, head follows, body follows the head.
 */
export function gazeTrack(t, keys, delay = 0, slow = 1, origin = null) {
  const val = (k) => (typeof k[1] === 'function' ? k[1](t) : k[1].isVector3 ? k[1].clone() : new THREE.Vector3(k[1][0], k[1][1], k[1][2]));
  let cur = val(keys[0]);
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    const t0 = k[0] + delay, d = (k[2] ?? 0.14) * slow;
    if (t <= t0) break;
    const u = EASE.io(clamp((t - t0) / d));
    const nxt = val(k);
    if (origin && u < 1) {
      // sweep the direction at constant angular rate (a straight-line lerp of the target would whip
      // the head round when the target passes close by)
      const a = cur.sub(origin), b = nxt.sub(origin);
      const la = a.length(), lb = b.length();
      a.normalize(); b.normalize();
      const ang = Math.acos(clamp(a.dot(b), -1, 1));
      if (ang > 1e-4) {
        const s = Math.sin(ang);
        a.multiplyScalar(Math.sin((1 - u) * ang) / s).addScaledVector(b, Math.sin(u * ang) / s);
      }
      cur = a.multiplyScalar(la + (lb - la) * u).add(origin);
    } else cur = cur.lerp(nxt, u);
  }
  return cur;
}

/** monotone cubic (PCHIP-like) interpolation through [[t, v], ...] with zero end slopes */
export function pchip(t, pts) {
  const n = pts.length;
  if (t <= pts[0][0]) return pts[0][1];
  if (t >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 0;
  while (pts[i + 1][0] < t) i++;
  const slope = (j) => {
    if (j === 0 || j === n - 1) return 0;
    const d0 = (pts[j][1] - pts[j - 1][1]) / (pts[j][0] - pts[j - 1][0]);
    const d1 = (pts[j + 1][1] - pts[j][1]) / (pts[j + 1][0] - pts[j][0]);
    if (d0 * d1 <= 0) return 0;
    return (2 * d0 * d1) / (d0 + d1);
  };
  const h = pts[i + 1][0] - pts[i][0], u = (t - pts[i][0]) / h;
  const m0 = slope(i) * h, m1 = slope(i + 1) * h;
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * pts[i][1] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * pts[i + 1][1] + (u3 - u2) * m1;
}

/** C1 keyframe track for positions: monotone cubic through [[t, [x,y,z]], ...] (flows through keys, no stop-and-go) */
export function KP(t, keys) {
  const n = keys[0][1].length, out = new Array(n);
  for (let k = 0; k < n; k++) out[k] = pchip(t, keys.map((q) => [q[0], q[1][k]]));
  return out;
}
