// camera.js — shot list. Cuts are placed on actions; inside a shot the camera only drifts slowly.
import * as THREE from 'three';
import { K } from './util.js';

const v = (a) => new THREE.Vector3(a[0], a[1], a[2]);
// each shot: t0, name, keys of [time, [px,py,pz, tx,ty,tz, fov], ease]
export const SHOTS = [
  { t0: 0.0, name: 'A 等车 → 拉开成双人全景', keys: [[0, [1.3, 1.04, 3.75, 1.12, 0.9, 0, 27]], [1.75, [1.26, 1.04, 3.62, 1.09, 0.9, 0, 27], 'soft'], [3.1, [-0.6, 1.12, 5.65, -0.65, 0.98, 0, 27], 'io'], [5.05, [-0.3, 1.12, 5.2, -0.35, 0.98, 0, 27], 'soft']] },
  { t0: 5.05, name: 'B 女儿·抬头起身', keys: [[5.05, [-1.35, 1.15, 2.75, 0.8, 0.98, 0.1, 30]], [6.1, [-1.35, 1.17, 2.75, 0.8, 1.0, 0.1, 30]], [6.9, [-1.35, 1.3, 2.75, 0.7, 1.22, 0.1, 30], 'io'], [7.45, [-1.35, 1.32, 2.75, 0.66, 1.25, 0.1, 30]]] },
  { t0: 7.45, name: 'C 父亲·躲目光', keys: [[7.45, [0.95, 1.36, 2.3, -0.5, 1.43, 0.36, 21]], [8.5, [0.88, 1.36, 2.2, -0.5, 1.43, 0.36, 21], 'soft']] },
  { t0: 8.5, name: 'D 过肩·探头/遮挡', keys: [[8.5, [-1.85, 1.12, 1.95, 0.2, 1.2, 0.2, 30]], [10.25, [-1.75, 1.12, 1.8, 0.2, 1.2, 0.2, 30], 'soft']] },
  { t0: 10.25, name: 'E 侧面双人·叹气/递信', keys: [[10.25, [0.0, 1.22, 3.7, 0.0, 1.16, 0.3, 28]], [13.25, [0.0, 1.2, 3.1, 0.0, 1.14, 0.3, 28], 'soft']] },
  { t0: 13.25, name: 'F 近景双人·看信/抬头/不敢看', keys: [[13.25, [-0.35, 1.36, 2.75, 0.0, 1.3, 0.33, 25]], [15, [-0.3, 1.36, 2.55, 0.0, 1.3, 0.33, 25], 'soft']] },
];

export function cameraAt(t) {
  if (window.debugCam) return window.debugCam;
  let s = SHOTS[0];
  for (const sh of SHOTS) if (t >= sh.t0) s = sh;
  const k = K(t, s.keys);
  return { pos: v(k), target: v(k.slice(3)), fov: k[6], shot: s };
}
