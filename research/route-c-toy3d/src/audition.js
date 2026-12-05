// audition.js — 试镜片段《两张票》中段的「谱」：两位演员的轨道、道具、镜头。
// 一切都是 t 的纯函数：solve(t) 不读也不写任何跨帧状态（只有按 t 的缓存）。
import * as THREE from 'three';
import { Puppet } from './puppet.js';
import { BENCH, LAMP, rbox } from './set.js';
import { felt } from './materials.js';
import { FACE_DEFAULT } from './face.js';
import { V3, clamp, lerp, sstep, smooth, pulse, bump, track, fnoise, deg } from './util.js';
import { makeFeet, reachHeight, solveGaze, pupilOffset, blendExpr, blinkAt, handPos, wrapPi } from './actor.js';

export const DURATION = 15;
const TAU = Math.PI * 2;
const Y_AXIS = V3(0, 1, 0);

// 关键时刻（改这里就能整体挪动节拍）
export const T = {
  hear: 4.55, rise: 5.74, ba: 6.62, avert: 7.2, notice: 7.55, peek: 7.95, block: 8.75,
  sigh: 10.25, reveal: 11.1, contact: 12.5, release: 13.0, look: 13.2, lookUp: 14.05,
};

// ═════════════════════════ 小满（女儿）═════════════════════════
const SEAT = { x: 0.47, y: BENCH.seatY + 0.068, z: BENCH.z + 0.035 };
const dangle = (sg) => (t) => {
  const env = 1 - sstep(t, 1.3, 2.1);
  const k = Math.sin(t * TAU * 0.78 + (sg > 0 ? 0 : Math.PI));
  const tap = bump(t, 3.25, 0.16) + bump(t, 3.66, 0.16); // 冷，两只脚碰一碰
  const pre = sstep(t, 5.5, 5.74);                         // 起身前脚先往下够
  return [SEAT.x + sg * (0.066 - 0.034 * tap), 0.038 + 0.022 * env * Math.max(0, k) + 0.012 * tap - 0.02 * pre, -0.16 + 0.05 * k * env + 0.03 * pre];
};
const M_STEPS = [
  { f: 'R', t0: 5.74, t1: 5.98, p: [0.335, 0, -0.07], yaw: -1.25, h: 0.03 },
  { f: 'L', t0: 5.95, t1: 6.25, p: [0.395, 0, 0.05], yaw: -1.0, h: 0.05 },
  { f: 'L', t0: 7.9, t1: 8.3, p: [0.26, 0, 0.29], yaw: -1.35, h: 0.06 },   // 探头时迈出的一小步
  { f: 'L', t0: 9.72, t1: 10.08, p: [0.375, 0, 0.075], yaw: -1.05, h: 0.04 },    // 收回来
  { f: 'L', t0: 11.98, t1: 12.3, p: [0.235, 0, 0.115], yaw: -1.15, h: 0.04 },
  { f: 'R', t0: 12.34, t1: 12.6, p: [0.25, 0, -0.03], yaw: -1.3, h: 0.03 },  // 接信封时上前半步
];
const mFeet = makeFeet({ L: { p: dangle(1), yaw: -0.18 }, R: { p: dangle(-1), yaw: 0.18 } }, M_STEPS);
const mTr = {
  yaw: track([[0, 0.14], [1.3, 0.14], [1.9, 0.02], [4.9, 0.0], [5.45, -0.2], [5.76, -0.3], [6.32, -1.18], [7.9, -1.18], [8.4, -1.3], [9.6, -1.3], [10.1, -1.2], [11.95, -1.2], [12.3, -1.25]]),
  pitch: track([[0, -0.05], [1.3, -0.05], [1.95, 0.05], [4.8, 0.05], [5.2, -0.02], [5.45, 0.02], [5.76, 0.40], [6.05, 0.22], [6.4, -0.04, 'out'], [6.75, 0.02], [7.9, 0.02], [8.5, 0.12], [9.4, 0.15], [10.1, 0.03], [11.9, 0.03], [12.5, 0.15], [13.0, 0.12], [13.7, 0.04]]),
  roll: track([[0, 0], [7.9, 0], [8.6, -0.22], [9.4, -0.27], [10.1, 0]]),
  bendF: track([[0, 0.10], [1.3, 0.10], [2.0, 0.42], [4.7, 0.42], [5.15, 0.10], [5.45, 0.12], [5.76, 0.34], [6.1, 0.1], [6.42, -0.07, 'out'], [6.8, 0.04], [7.9, 0.04], [8.5, 0.16], [9.4, 0.2], [10.1, 0.07], [12.9, 0.1], [13.7, 0.30], [14.15, 0.30], [14.7, 0.17]]),
  bendS: track([[0, 0], [7.9, 0], [8.65, -0.42], [9.4, -0.50], [10.1, 0], [14.2, 0], [14.7, 0.06]]),
  twist: track([[0, 0.34], [1.3, 0.34], [1.9, 0.0], [4.85, 0.0], [5.3, -0.42], [5.8, -0.5], [6.32, 0.0], [7.9, 0], [8.5, -0.12], [9.4, -0.12], [10.1, 0]]),
  stretch: track([[0, 1], [5.10, 1], [5.2, 0.965, 'out'], [5.36, 1.035, 'out'], [5.55, 1], [5.76, 0.94], [6.12, 1.06, 'out'], [6.5, 1.0], [15, 1]]),
  dy: track([[0, 0], [5.45, 0], [5.74, -0.012], [6.12, 0.012], [6.5, 0], [15, 0]]),
  weight: track([[0, 0.5], [7.9, 0.5], [8.6, 0.8], [9.4, 0.82], [10.0, 0.5], [11.98, 0.5], [12.35, 0.62], [15, 0.6]]),
  sh: track([[0, [0, 0]], [2, [-0.008, 0.012]], [4.7, [-0.008, 0.012]], [5.2, [0.02, 0]], [6.0, [0, 0]], [6.5, [0.012, 0]], [7.4, [0, 0]], [9.6, [0, 0]], [10.2, [0.012, 0.012]], [13.0, [0.012, 0.012]], [13.9, [-0.006, 0.022]]]),
  headRoll: track([[0, -0.05], [1.3, -0.05], [1.9, 0.07], [4.6, 0.07], [5.1, 0], [6.4, 0], [6.78, 0.16, 'out'], [7.5, 0.16], [7.9, 0.2], [8.55, -0.16], [9.4, -0.18], [10.1, 0.04], [13.2, 0.04], [13.8, 0.1], [14.3, 0.1], [14.75, -0.07]]),
  headOff: track([[0, [0, 0, 0]], [0.2, [0, 0.008, 0.02]], [1.2, [0, 0.008, 0.02]], [1.8, [0, 0, 0]], [7.9, [0, 0, 0]], [8.55, [0, 0.014, 0.045]], [9.4, [0, 0.014, 0.05]], [10.1, [0, 0, 0]], [15, [0, 0, 0]]]),
  headSq: track([[0, 1], [5.12, 1], [5.2, 0.95, 'out'], [5.34, 1.05, 'out'], [5.55, 1], [15, 1]]),
};
const M_GAZE = [
  { t: 0, to: 'far', hf: 0.85 },
  { t: 1.25, to: 'hands', dur: 0.2, hf: 0.95, hdur: 0.6 },
  { t: 2.95, to: 'far', dur: 0.16, hf: 0.85, glance: 0.18 },        // 只动眼睛的一瞥
  { t: 3.55, to: 'hands', dur: 0.18, hf: 0.95 },
  { t: T.hear, to: 'dad', dur: 0.12, hf: 0.9, glance: 0.06, hdur: 0.2 }, // 听见脚步：眼睛先到
  { t: 4.86, to: 'dad', dur: 0.1, hf: 0.9, hdur: 0.42 },    // 头再跟上
  { t: T.notice, to: 'dadArm', dur: 0.2, hf: 0.8 },
  { t: 8.12, to: 'dadBack', dur: 0.2, hf: 0.95, hdur: 0.45 },
  { t: 9.5, to: 'dad', dur: 0.2, hf: 0.9, hdur: 0.6 },
  { t: 11.42, to: 'env', dur: 0.14, hf: 0.55 },
  { t: 12.2, to: 'env', dur: 0.1, hf: 0.95, hdur: 0.4 },
  { t: T.lookUp, to: 'dad', dur: 0.2, hf: 0.86, glance: 0.12, hdur: 0.25 },
  { t: 14.28, to: 'dad', dur: 0.1, hf: 0.86, hdur: 0.5 },
];
const M_EXPR = {
  wait: { browA: 0.25, lid: 0.12, mouthCurve: -0.12 },
  down: { browA: 0.4, lid: 0.2, mouthCurve: -0.25, mouthW: 0.85 },
  alert: { browH: 0.55, wide: 0.45, mouthW: 0.8 },
  surprise: { browH: 1.0, wide: 0.9, mouthOpen: 0.4, mouthW: 0.7, pupil: 0.9 },
  ask: { browH: 0.65, browAsym: 0.45, wide: 0.35, mouthCurve: 0.2, mouthW: 0.9 },
  puzzled: { browH: 0.15, browAsym: 0.75, browA: -0.1, mouthCurve: -0.15, mouthX: 0.5, lid: 0.08 },
  peek: { browAsym: 0.9, browA: -0.3, squint: 0.35, mouthW: 0.65, mouthX: -0.4, mouthOpen: 0.3 },
  worry: { browA: 0.7, browH: 0.2, mouthCurve: -0.4, mouthW: 0.85 },
  see: { browH: 0.7, wide: 0.5, browA: 0.35, mouthOpen: 0.3, mouthW: 0.7 },
  realize: { browA: 0.85, browH: 0.5, wide: 0.3, mouthOpen: 0.32, mouthW: 0.62, mouthCurve: -0.2 },
  soft: { browA: 1.0, browH: 0.3, lid: 0.1, squint: 0.22, mouthCurve: -0.22, mouthW: 0.8, tear: 0.8, blush: 0.75 },
};
const M_EXPR_KEYS = [
  { t: 0, to: 'wait' }, { t: 1.3, to: 'down', dur: 0.5 }, { t: T.hear, to: 'alert', dur: 0.15 }, { t: 5.12, to: 'surprise', dur: 0.13 },
  { t: 5.75, to: 'alert', dur: 0.3 }, { t: 6.42, to: 'ask', dur: 0.25 }, { t: 7.5, to: 'puzzled', dur: 0.35 }, { t: 8.2, to: 'peek', dur: 0.3 },
  { t: 9.5, to: 'worry', dur: 0.45 }, { t: 11.5, to: 'see', dur: 0.25 }, { t: 12.3, to: 'worry', dur: 0.4 }, { t: 13.25, to: 'realize', dur: 0.55 }, { t: 14.2, to: 'soft', dur: 0.55 },
];
const M_BLINKS = [0.85, 1.28, 2.55, 3.55, 4.88, 7.15, 7.92, 9.45, 10.7, 11.2, 12.85, 14.02, [14.62, 0.22]];
const LAP_L = [0.035, 0.078, 0.15], LAP_R = [-0.03, 0.088, 0.16], M_SIDE_L = [0.165, -0.03, 0.035], M_SIDE_R = [-0.165, -0.035, 0.03];
const M_CHEST_L = [0.045, -0.04, 0.135];

// ═════════════════════════ 老周（父亲）═════════════════════════
const ZP = { z: 0.06, x0: -1.41, t0: 2.6, v: 0.47, tb: 4.05, ts: 4.95 };
function zRootX(t) {
  const { x0, t0, v, tb, ts } = ZP;
  let x;
  t = Math.max(t, 1.0);
  if (t < tb) x = x0 + v * (t - t0);
  else { const u = Math.min(t, ts) - tb; x = x0 + v * (tb - t0) + v * u - 0.5 * (v / (ts - tb)) * u * u; }
  x += 0.07 * sstep(t, 5.12, 5.5) - 0.022 * sstep(t, 5.6, 6.2);     // 欲言又止的小半步，又缩回一点
  x += -0.045 * sstep(t, 8.75, 9.35) + 0.03 * sstep(t, 11.5, 12.1);  // 转身挡 / 递出时上前
  return x;
}
const zRootZ = (t) => ZP.z - 0.03 * sstep(t, 8.75, 9.35) + 0.02 * sstep(t, 11.5, 12.1);
const zYaw = track([[0, 1.46], [4.9, 1.46], [5.5, 1.42], [7.15, 1.42], [7.75, 1.24], [8.72, 1.24], [9.36, 0.62], [11.25, 0.62], [12.1, 1.0], [15, 1.0]]);
const Z_STEPS = (() => {
  const s = [], hw = 0.078;
  const lifts = []; for (let k = 0; k < 8; k++) lifts.push([1.0 + 0.42 * k, 0.38]);
  lifts.push([4.38, 0.5]);
  lifts.forEach(([t0, d], k) => {
    const f = k % 2 === 0 ? 'L' : 'R', t1 = t0 + d;
    const next = lifts[k + 2] ? lifts[k + 2][0] : 99;
    const x = zRootX(Math.min(4.99, (t1 + Math.min(next, t1 + 0.5)) / 2)) + (next > 50 ? 0.05 : 0.015);
    s.push({ f, t0, t1, p: [x, 0, ZP.z + (f === 'R' ? hw : -hw)], yaw: 1.46 + (f === 'R' ? -0.1 : 0.1), h: 0.055 });
  });
  // 小半步（右脚只跟上一半）
  s.push({ f: 'R', t0: 5.12, t1: 5.48, p: [-0.50, 0, ZP.z + hw + 0.005], yaw: 1.34, h: 0.03 });
  // 转身挡：右脚后撤，左脚原地拧
  s.push({ f: 'R', t0: 8.78, t1: 9.1, p: [-0.585, 0, 0.082], yaw: 0.5, h: 0.04 });
  s.push({ f: 'L', t0: 9.06, t1: 9.32, p: [-0.445, 0, -0.012], yaw: 0.78, h: 0.022, roll: 0.3 });
  // 递信封：右脚上前半步
  s.push({ f: 'R', t0: 11.5, t1: 11.86, p: [-0.525, 0, 0.125], yaw: 0.88, h: 0.035 });
  return s;
})();
const zFeet = makeFeet({ L: { p: [zRootX(1.0) - 0.06, 0, ZP.z - 0.078], yaw: 1.56 }, R: { p: [zRootX(1.0) + 0.05, 0, ZP.z + 0.078], yaw: 1.36 } }, Z_STEPS);
const zTr = {
  pitch: track([[0, 0.10], [4.4, 0.10], [5.0, 0.04], [5.3, 0.07], [5.6, 0.10], [6.2, 0.03], [15, 0.03]]),
  bendF: track([[0, 0.24], [4.9, 0.24], [5.3, 0.14], [6.1, 0.26], [6.75, 0.26], [6.92, 0.12, 'out'], [7.6, 0.30], [8.7, 0.30], [9.0, 0.18], [9.6, 0.24], [10.22, 0.24], [10.55, 0.08], [11.25, 0.52], [11.9, 0.44], [12.5, 0.30], [13.0, 0.30], [13.9, 0.46], [15, 0.46]]),
  bendS: track([[0, 0], [7.2, 0], [7.8, -0.07], [8.7, -0.07], [9.3, 0.0], [13.0, 0.0], [13.9, -0.06]]),
  twist: track([[0, 0], [7.2, 0], [7.75, -0.22], [8.6, -0.22], [8.95, -0.5], [9.4, -0.1], [11.2, -0.1], [11.7, -0.26], [12.5, 0.2], [13.05, 0.2], [13.9, -0.25], [15, -0.25]]),
  stretch: track([[0, 1], [5.15, 1], [5.4, 1.025], [6.1, 0.99], [6.75, 0.99], [6.9, 1.03, 'out'], [7.4, 0.99], [10.22, 0.99], [10.55, 1.045], [11.25, 0.935], [12.4, 0.965], [15, 0.955]]),
  shL: track([[0, [0, 0]], [5.2, [0, 0]], [5.45, [0.015, 0]], [6.1, [-0.005, 0.008]], [6.8, [-0.005, 0.008]], [6.92, [0.02, 0]], [7.5, [0.012, 0.01]], [10.22, [0.008, 0.01]], [10.55, [0.035, -0.005]], [11.25, [-0.036, 0.024]], [15, [-0.03, 0.022]]]),
  shR: track([[0, [0, -0.02]], [6.8, [0, -0.02]], [6.92, [0.02, -0.025]], [7.5, [0.012, -0.02]], [8.7, [0.012, -0.02]], [9.0, [0.022, -0.045]], [10.22, [0.014, -0.035]], [10.55, [0.038, -0.03]], [11.25, [-0.036, 0.0]], [12.4, [-0.015, 0.03]], [13.2, [-0.02, 0.02]], [14.2, [-0.032, 0.02]], [15, [-0.032, 0.02]]]),
  headRoll: track([[0, 0], [7.2, 0], [7.8, -0.08], [8.5, -0.08], [9.4, 0.05], [10.5, 0.05], [11.3, 0.0], [13.1, 0], [13.9, -0.1], [15, -0.1]]),
  headNod: track([[0, 0.06], [5.2, 0.06], [5.4, -0.04], [6.0, 0.1], [6.75, 0.08], [6.9, -0.05, 'out'], [7.5, 0.12], [10.22, 0.12], [10.55, -0.06], [11.25, 0.34], [11.9, 0.2], [13.0, 0.14], [13.9, 0.3], [15, 0.3]]),
  headOff: track([[0, [0, -0.004, 0.022]], [10.22, [0, -0.004, 0.022]], [10.55, [0, 0.006, 0.01]], [11.25, [0, -0.022, 0.04]], [12.5, [0, -0.012, 0.03]], [13.9, [0, -0.02, 0.04]], [15, [0, -0.02, 0.04]]]),
  breath: track([[0, 0], [10.2, 0], [10.55, 1.6], [11.25, -1.2], [12.2, 0], [15, 0]]),
  stache: track([[0, 0.2], [5.3, 0.0], [6.0, 0.4], [10.5, 0.3], [11.3, 1.0], [15, 1.0]]),
  poleBack: track([[0, 1], [11.15, 1], [11.75, 0], [15, 0]]),
  poleFace: track([[0, 0], [7.3, 0], [7.7, 1], [8.5, 1], [8.95, 0], [15, 0]]),
};
const Z_GAZE = [
  { t: 0, to: 'path', hf: 0.9 },
  { t: 2.95, to: 'girl', dur: 0.22, hf: 0.7 },
  { t: 3.85, to: 'path2', dur: 0.25, hf: 0.85 },
  { t: 4.72, to: 'girl', dur: 0.2, hf: 0.75 },
  { t: 6.05, to: 'low', dur: 0.2, hf: 0.5 },
  { t: 6.74, to: 'girl', dur: 0.1, hf: 0.7, hdur: 0.25 },
  { t: T.avert, to: 'away', dur: 0.16, hf: 0.9, glance: 0.1, hdur: 0.2 },
  { t: 7.4, to: 'away', dur: 0.1, hf: 0.9, hdur: 0.6 },
  { t: 8.4, to: 'girl', dur: 0.12, hf: 0.8, glance: 0.25, hdur: 0.25 },
  { t: 8.98, to: 'away2', dur: 0.18, hf: 0.9, hdur: 0.5 },
  { t: 9.9, to: 'down', dur: 0.3, hf: 0.9 },
  { t: 11.62, to: 'env', dur: 0.2, hf: 0.75, hdur: 0.5 },
  { t: 13.08, to: 'away3', dur: 0.3, hf: 0.9, hdur: 0.7 },
  { t: 14.42, to: 'girl', dur: 0.12, hf: 0.8, glance: 0.07, hdur: 0.25 },   // 偷看一眼，只动眼睛
  { t: 14.74, to: 'away3', dur: 0.14, hf: 0.9, hdur: 0.3 },
];
const Z_EXPR = {
  grim: { browA: 0.35, browH: -0.15, mouthCurve: -0.3, lid: 0.05 },
  hesitate: { browH: 0.45, browA: 0.6, mouthOpen: 0.55, mouthW: 0.8, wide: 0.2 },
  swallow: { browA: 0.5, mouthW: 1.2, mouthCurve: -0.4, squint: 0.25, lid: 0.15 },
  caught: { browH: 0.8, wide: 0.7, browA: 0.3, mouthW: 0.7, mouthOpen: 0.25 },
  avoid: { browA: 0.6, browH: -0.1, lid: 0.35, mouthCurve: -0.45, squint: 0.15 },
  tense: { browA: 0.25, browH: 0.35, wide: 0.4, mouthW: 1.15, mouthCurve: -0.35 },
  inhale: { browA: 0.7, browH: 0.4, lid: 0.25, mouthOpen: 0.2, mouthW: 0.75 },
  sigh: { browA: 1.0, browH: 0.1, lid: 0.95, mouthOpen: 0.45, mouthW: 0.7, mouthCurve: -0.2 },
  give: { browA: 1.0, browH: 0.05, lid: 0.4, mouthCurve: -0.5, squint: 0.1 },
  ashamed: { browA: 1.0, browH: -0.15, lid: 0.55, mouthCurve: -0.55, squint: 0.12 },
};
const Z_EXPR_KEYS = [
  { t: 0, to: 'grim' }, { t: 5.2, to: 'hesitate', dur: 0.28 }, { t: 5.85, to: 'swallow', dur: 0.22 }, { t: 6.74, to: 'caught', dur: 0.13 },
  { t: 7.25, to: 'avoid', dur: 0.4 }, { t: 8.42, to: 'tense', dur: 0.18 }, { t: 9.55, to: 'avoid', dur: 0.5 }, { t: 10.25, to: 'inhale', dur: 0.26 },
  { t: 10.6, to: 'sigh', dur: 0.3 }, { t: 11.45, to: 'give', dur: 0.5 }, { t: 13.1, to: 'ashamed', dur: 0.55 },
];
const Z_BLINKS = [2.3, 3.85, 4.72, 6.1, 7.22, 8.98, 9.9, 11.62, 13.08, 14.74];
const Z_BACK = [-0.03, 0.085, -0.208], Z_SIDE_L = [0.215, -0.04, 0.02], Z_SIDE_R = [-0.215, -0.045, 0.02];

// 信封：长轴 X，面法线 Z。老周捏 -X 端，小满接 +X 端。
const ENV = { L: 0.23, H: 0.135, gz: V3(-0.095, 0, 0), gm: V3(0.092, 0.0, 0) };
const basisQ = (x, zHint) => { const X = x.clone().normalize(); const Z = zHint.clone().addScaledVector(X, -zHint.dot(X)).normalize(); const Yv = V3().crossVectors(Z, X); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Yv, Z)); };
const Q_BACK = basisQ(V3(0.12, -0.9, -0.42), V3(-1, 0, -0.25));   // 骨盆局部：垂在身后，面朝他的右侧（镜头一侧）
const Q_SHOW = basisQ(V3(0.93, 0.16, 0.02), V3(-0.15, 0.62, 0.77)); // 世界：递向女儿，面朝镜头上方
const Q_HERS = basisQ(V3(0.62, 0.1, -0.78), V3(0.57, 0.7, 0.19));  // 小满胸口局部：斜捧着，正面朝镜头和她自己的脸

// ═════════════════════════ 求解 ═════════════════════════
export function buildAudition(scene) {
  const M = new Puppet('xiaoman'), Z = new Puppet('laozhou');
  scene.add(M.group, Z.group);
  const mRig = M.rig, zRig = Z.rig, mS = M.spec, zS = Z.spec;

  // ── 身体（各自独立，可在任意时刻求值）
  const cache = new Map();
  const memo = (key, t, fn) => { const k = key + Math.round(t * 1e4); let v = cache.get(k); if (!v) { if (cache.size > 4000) cache.clear(); v = fn(); cache.set(k, v); } return v; };

  const mBody = (t) => memo('mb', t, () => {
    const feet = mFeet(t);
    const s = sstep(t, 5.80, 6.32);
    const w = mTr.weight(t), yaw = mTr.yaw(t);
    const sx = lerp(feet.R.pos.x, feet.L.pos.x, w), sz = lerp(feet.R.pos.z, feet.L.pos.z, w);
    const standY = reachHeight(mS, sx, sz, yaw, feet, mS.standH) - 0.006;
    const seatZ = SEAT.z + 0.05 * sstep(t, 5.45, 5.76);
    const br = Math.sin(t * TAU / 3.3);
    const c = {
      x: lerp(SEAT.x, sx, s), z: lerp(seatZ, sz, s), y: lerp(SEAT.y, standY, smooth(clamp(s * 1.15))) + mTr.dy(t) + 0.002 * br,
      yaw, pitch: mTr.pitch(t) + 0.012 * fnoise(t * 0.5, 1), roll: mTr.roll(t) + 0.01 * fnoise(t * 0.4, 2),
      bendF: mTr.bendF(t) - 0.015 * br, bendS: mTr.bendS(t), twist: mTr.twist(t) + 0.02 * fnoise(t * 0.45, 3), stretch: mTr.stretch(t),
      hemTilt: 1.15 * (1 - s), footL: feet.L, footR: feet.R,
    };
    const B = mRig.solveBody(c); B.br = br; B.headC = B.neck.pos.clone().add(V3(0, mS.headC, 0)); return B;
  });

  const zBody = (t) => memo('zb', t, () => {
    const feet = zFeet(t), yaw = zYaw(t);
    let x = zRootX(t), z = zRootZ(t);
    // 重心压向支撑脚（玩偶式的左右摇摆）
    const sway = 0.022 * (feet.R.air - feet.L.air); // R 脚在空中 → 偏向 L（-z 一侧）
    z -= sway * Math.sin(yaw); x += sway * Math.cos(yaw) * 0;
    const walk = 1 - sstep(t, 4.9, 5.5);
    const y = reachHeight(zS, x, z, yaw, feet, zS.standH - 0.012) + 0.006 * Math.max(feet.L.air, feet.R.air) * walk;
    const br = zTr.breath(t) + Math.sin(t * TAU / 4.1) * (1 - pulse(t, 10.1, 10.3, 11.6, 12.4));
    const c = {
      x, z, y, yaw,
      pitch: zTr.pitch(t), roll: -0.05 * (feet.R.air - feet.L.air) + 0.008 * fnoise(t * 0.4, 12),
      bendF: zTr.bendF(t) - 0.012 * br, bendS: zTr.bendS(t) + 0.03 * (feet.R.air - feet.L.air), twist: zTr.twist(t) + 0.07 * walk * (feet.L.air - feet.R.air),
      stretch: zTr.stretch(t), hemTilt: 0, footL: feet.L, footR: feet.R,
    };
    const B = zRig.solveBody(c); B.br = br; B.feet = feet; B.headC = B.neck.pos.clone().add(V3(0, zS.headC, 0)); return B;
  });

  // ── 老周：完整姿势（依赖小满的身体位置，仅用于视线）
  const zPose = (t) => memo('zp', t, () => {
    const B = zBody(t), Mb = mBody(t);
    // 右手：背在身后 → 从身侧绕出 → 递出
    const offer = V3(-0.235, 0.47, 0.215);
    const rKeys = [
      { t: 0, s: 'p', p: Z_BACK }, { t: T.reveal, s: 'p', p: Z_BACK },
      { t: 11.55, s: 'p', p: [-0.275, 0.0, -0.07], ease: 'io' },
      { t: 12.0, s: 'p', p: [-0.2, 0.09, 0.2], ease: 'io' },
      { t: T.contact - 0.05, s: 'w', p: [offer.x, offer.y, offer.z], ease: 'io' },
      { t: T.release, s: 'w', p: [offer.x - 0.006, offer.y - 0.004, offer.z] },
      { t: 13.35, s: 'w', p: [offer.x - 0.03, offer.y - 0.02, offer.z + 0.01] },   // 手在空中多停一拍
      { t: 14.25, s: 'p', p: Z_SIDE_R, ease: 'io2' },
    ];
    const rPos = handPos(rKeys, t, zRig, B);
    rPos.y += 0.004 * fnoise(t * 1.3, 21) * pulse(t, 12.0, 12.4, 13.2, 13.6);
    // 视线与头
    const targets = {
      path: () => V3(B.c.x + 1.0, 0, 0.25), path2: () => V3(B.c.x + 0.5, 0, 0.3),
      girl: () => Mb.headC, low: () => V3(0.0, 0.25, 0.1),
      away: () => V3(-0.25, 0.0, 1.6), away2: () => V3(0.35, 0.0, 1.5), down: () => V3(-0.1, 0.0, 0.75), away3: () => V3(-0.75, 0.0, 1.5),
      env: () => rPos,
    };
    const g = solveGaze(Z_GAZE, targets, t, B.headC, B.chestYaw, 0.22);
    const u = { headYaw: g.headYaw, headPitch: clamp(g.headPitch + zTr.headNod(t) * 0.6, -0.5, 0.27), headRoll: zTr.headRoll(t), headOff: zTr.headOff(t), shL: zTr.shL(t), shR: zTr.shR(t) };
    const headQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(u.headPitch, u.headYaw, u.headRoll, 'YXZ'));
    const pivot = V3(...u.headOff).applyQuaternion(B.neck.q).add(B.neck.pos);
    // 左手：垂在身侧（走路时反向摆）→ 欲言又止抬一下 → 压帽檐 → 垂下
    const d = V3().subVectors(B.feet.R.pos, B.feet.L.pos).dot(B.fwd);
    const side = [Z_SIDE_L[0], Z_SIDE_L[1] + 0.012 * Math.abs(d) * 4, Z_SIDE_L[2] + 0.42 * d];
    const brim = () => V3(0.125, zS.headC + 0.10, 0.185).applyQuaternion(headQ).add(pivot);
    const lKeys = [
      { t: 0, s: 'p', p: side }, { t: 5.22, s: 'p', p: side },
      { t: 5.58, s: 'c', p: [0.15, -0.13, 0.19], ease: 'out' }, { t: 5.88, s: 'c', p: [0.15, -0.135, 0.185] },
      { t: 6.4, s: 'p', p: side, ease: 'io2' }, { t: 7.32, s: 'p', p: side },
      { t: 8.0, p: brim, ease: 'io', arc: 0.9 }, { t: 8.55, p: brim },
      { t: 9.3, s: 'p', p: side, ease: 'io2' }, { t: 13.2, s: 'p', p: side }, { t: 14.0, s: 'p', p: [0.2, -0.03, 0.06] },
    ];
    const lPos = handPos(lKeys, t, zRig, B);
    // 压帽檐的小动作：往下一拽
    const tug = bump(t, 8.25, 0.14);
    lPos.y -= 0.012 * tug;
    const pb = zTr.poleBack(t), pf = zTr.poleFace(t);
    u.handR = { pos: rPos, pole: V3(-0.6, -0.5, -0.6).lerp(V3(-1, -0.15, -0.55), pb).applyQuaternion(B.chest.q) };
    u.handL = { pos: lPos, pole: V3(0.6, -0.5, -0.6).lerp(V3(0.75, -0.6, 0.35), pf).applyQuaternion(B.chest.q) };
    const P = zRig.solveUpper(B, u);
    P.eye = g.eye; P.capTug = tug;
    // 信封（放手之前永远跟着他的手）
    const w1 = sstep(t, 11.15, 11.95);
    P.envQ = B.pelvisQ.clone().multiply(Q_BACK).slerp(Q_SHOW, w1);
    P.envPos = P.arms.R.hand.clone().sub(ENV.gz.clone().applyQuaternion(P.envQ));
    return P;
  });

  // ── 小满：完整姿势（依赖老周的姿势：看他、接信封）
  const mPose = (t) => memo('mp', t, () => {
    const B = mBody(t), Zp = zPose(t);
    const grip = (tt) => { const z = zPose(Math.min(tt, T.release)); return z.envPos.clone().add(ENV.gm.clone().applyQuaternion(z.envQ)); };
    const fid = pulse(t, 1.9, 2.3, 4.4, 4.6);
    const lKeys = [
      { t: 0, s: 'p', p: LAP_L }, { t: 5.42, s: 'p', p: LAP_L },
      { t: 5.68, s: 'w', p: [SEAT.x + 0.15, 0.226, -0.24] }, { t: 5.86, s: 'w', p: [SEAT.x + 0.15, 0.226, -0.24] },
      { t: 6.3, s: 'p', p: M_SIDE_L, ease: 'io' }, { t: 6.85, s: 'c', p: M_CHEST_L, ease: 'io', arc: 0.9 },
      { t: 11.85, s: 'c', p: M_CHEST_L },
      { t: T.contact, p: grip, ease: 'io', arc: 0.8 }, { t: T.release, p: grip },
      { t: 13.6, s: 'c', p: [0.105, -0.03, 0.115], ease: 'io2' }, { t: 15, s: 'c', p: [0.105, -0.035, 0.115] },
    ];
    const rLap = [LAP_R[0] + 0.012 * fid * Math.sin(t * 5.2), LAP_R[1] + 0.004 * fid * Math.sin(t * 10.4), LAP_R[2] + 0.014 * fid * Math.cos(t * 5.2)];
    let env = null;
    const solve = (envNow) => {
      const rKeys = [
        { t: 0, s: 'p', p: rLap }, { t: 5.42, s: 'p', p: rLap },
        { t: 5.68, s: 'w', p: [SEAT.x - 0.15, 0.226, -0.24] }, { t: 5.9, s: 'w', p: [SEAT.x - 0.15, 0.226, -0.24] },
        { t: 6.45, s: 'p', p: M_SIDE_R, ease: 'io' }, { t: 8.0, s: 'p', p: M_SIDE_R },
        { t: 8.55, s: 'p', p: [-0.2, -0.01, -0.09] }, { t: 9.5, s: 'p', p: [-0.2, -0.01, -0.09] },
        { t: 10.15, s: 'p', p: M_SIDE_R }, { t: 13.0, s: 'p', p: M_SIDE_R },
        { t: 13.62, p: () => (envNow ? envNow.pos.clone().add(V3(-0.092, -0.012, -0.004).applyQuaternion(envNow.q)) : mRig.toWorld(B, 'c', [-0.05, -0.08, 0.16])), ease: 'io', arc: 0.9 },
        { t: 15, p: () => (envNow ? envNow.pos.clone().add(V3(-0.092, -0.012, -0.004).applyQuaternion(envNow.q)) : mRig.toWorld(B, 'c', [-0.05, -0.08, 0.16])) },
      ];
      const lPos = handPos(lKeys, t, mRig, B), rPos = handPos(rKeys, t, mRig, B);
      const envP = envNow ? envNow.pos : Zp.envPos;
      const targets = {
        far: () => V3(9, 0.62, 1.4), hands: () => mRig.toWorld(B, 'p', [0, 0.06, 0.16]),
        dad: () => Zp.headCenter, dadArm: () => Zp.arms.R.el.clone().lerp(Zp.arms.R.sh, 0.3), dadBack: () => Zp.arms.R.hand,
        env: () => envP,
      };
      const g = solveGaze(M_GAZE, targets, t, B.headC, B.chestYaw, 0.5);
      const u = { headYaw: g.headYaw, headPitch: g.headPitch, headRoll: mTr.headRoll(t), headOff: mTr.headOff(t), headSquash: mTr.headSq(t), shL: mTr.sh(t), shR: mTr.sh(t) };
      u.handL = { pos: lPos }; u.handR = { pos: rPos };
      const P = mRig.solveUpper(B, u); P.eye = g.eye; return P;
    };
    let P = solve(null);
    if (t > T.release) {
      // 放手后信封跟着她的左手；用放手那一刻的误差做补偿，保证不跳
      const rel = relInfo();
      const wq = sstep(t, T.release, T.release + 0.65);
      const q = Q_SHOW.clone().slerp(B.chest.q.clone().multiply(Q_HERS), wq);
      const mk = (Pp) => ({ q, pos: Pp.arms.L.hand.clone().sub(ENV.gm.clone().applyQuaternion(q)).addScaledVector(rel.delta, 1 - sstep(t, T.release, T.release + 0.35)) });
      env = mk(P); P = solve(env); env = mk(P);
    } else env = { pos: Zp.envPos, q: Zp.envQ };
    P.env = env;
    return P;
  });
  let _rel = null;
  const relInfo = () => {
    if (_rel) return _rel;
    const z = zPose(T.release), m = mPose(T.release);
    const mine = m.arms.L.hand.clone().sub(ENV.gm.clone().applyQuaternion(Q_SHOW));
    _rel = { delta: z.envPos.clone().sub(mine) };
    return _rel;
  };

  // ── 道具：信封
  const envG = new THREE.Group(); scene.add(envG);
  const paper = felt(0xf3ead2, { rim: 0.2, emissive: 0x9a8f78, emissiveIntensity: 0.22 });
  const eb = new THREE.Mesh(rbox(ENV.L, ENV.H, 0.012, 0.008, 2), paper); eb.castShadow = true; eb.receiveShadow = true; envG.add(eb);
  const flap = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-ENV.L / 2 + 0.006, ENV.H / 2 - 0.004, 0.0068, ENV.L / 2 - 0.006, ENV.H / 2 - 0.004, 0.0068, 0, -0.004, 0.0068], 3)), felt(0xd9cdb0, { tex: false, rim: 0 }));
  flap.geometry.computeVertexNormals(); envG.add(flap);
  const stamp = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.036), felt(0xb7493b, { tex: false, rim: 0 })); stamp.position.set(ENV.L / 2 - 0.028, ENV.H / 2 - 0.03, -0.0066); stamp.rotation.y = Math.PI; envG.add(stamp);
  // 车票从信封口露出一条边（红色，交接时最显眼）
  const ticket = new THREE.Mesh(rbox(0.11, 0.03, 0.004, 0.004, 1), felt(0xd9584a, { rim: 0.2, emissive: 0x802a22, emissiveIntensity: 0.3 })); ticket.position.set(0.012, ENV.H / 2 + 0.006, 0); envG.add(ticket);

  // ── 脚下的接触阴影 + 雪地脚印 + 呵气
  const blobTex = (() => { const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); return new THREE.CanvasTexture(c); })();
  const mkBlob = (op) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, color: 0x0a1026, transparent: true, opacity: op, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 1; scene.add(m); return m; };
  const blobs = { ML: mkBlob(0.5), MR: mkBlob(0.5), ZL: mkBlob(0.5), ZR: mkBlob(0.5), Mb: mkBlob(0.3), Zb: mkBlob(0.34) };
  const prints = [];
  const addPrint = (p, yaw, tOn) => { const m = mkBlob(0.62); m.material.color.set(0x16204a); m.position.set(p[0], 0.003, p[2]); m.scale.set(0.105, 0.185, 1); m.rotation.z = yaw; prints.push({ m, tOn }); };
  for (const s of Z_STEPS) addPrint(s.p, s.yaw, s.t1);
  for (const s of M_STEPS) addPrint(s.p, s.yaw, s.t1);
  const puffTex = (() => { const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); return new THREE.CanvasTexture(c); })();
  const puffs = [];
  const addPuff = (who, t0, life, size, n = 3) => { for (let i = 0; i < n; i++) { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0xc6d4f2, transparent: true, opacity: 0, depthWrite: false, fog: false })); sp.renderOrder = 7; scene.add(sp); puffs.push({ sp, who, t0: t0 + i * 0.09, life: life * (1 - i * 0.12), size: size * (1 - i * 0.18), i }); } };
  addPuff('Z', 10.66, 1.05, 0.19, 3); addPuff('M', 6.7, 0.7, 0.1, 2); addPuff('Z', 5.92, 0.75, 0.12, 2); addPuff('M', 1.8, 0.8, 0.1, 2); addPuff('Z', 3.4, 0.7, 0.1, 2); addPuff('M', 13.55, 0.8, 0.09, 2);
  const mouthOf = (who, t) => { const P = who === 'Z' ? zPose(t) : mPose(t), sp = who === 'Z' ? zS : mS; const f = V3(0, -sp.headR * 0.42, sp.headR * 1.05).applyQuaternion(P.headQ); return { pos: P.headCenter.clone().add(f), dir: V3(0, -0.15, 1).applyQuaternion(P.headQ) }; };

  // ── 每帧：求解 → 摆网格
  function update(t) {
    const Zp = zPose(t), Mp = mPose(t);
    // 脸
    const zf = blendExpr(Z_EXPR_KEYS, Z_EXPR, FACE_DEFAULT, t);
    const [zgx, zgy] = pupilOffset(Zp.eye, Zp.headCenter, Zp.headQ);
    zf.gx = zgx; zf.gy = zgy; zf.lid += Math.max(0, zgy) * 0.35; zf.blink = blinkAt(Z_BLINKS, t);
    const mf = blendExpr(M_EXPR_KEYS, M_EXPR, FACE_DEFAULT, t);
    const [mgx, mgy] = pupilOffset(Mp.eye, Mp.headCenter, Mp.headQ);
    mf.gx = mgx; mf.gy = mgy; mf.lid += Math.max(0, mgy) * 0.42; mf.blink = blinkAt(M_BLINKS, t);
    // 「爸？」：b 闭唇 → a 张开 → 收
    const ba = pulse(t, T.ba + 0.03, T.ba + 0.12, T.ba + 0.3, T.ba + 0.46);
    mf.mouthOpen = Math.max(mf.mouthOpen * (1 - bump(t, T.ba, 0.08)), ba * 0.95); mf.mouthW *= 1 - 0.15 * bump(t, T.ba, 0.08);
    // 围巾尾巴的滞后（跟随动作）：用稍早时刻的胸口位置
    const lagRoot = (tt) => { const b = mBody(tt), p = mPose(tt); const q = b.neck.q.clone().slerp(p.headQ, 0.3); return V3(0.075, -0.035, 0.09).applyQuaternion(q).add(b.neck.pos).add(V3(0, -0.012, 0.004).applyQuaternion(b.neck.q)); };
    M.apply(Mp, { breathe: Mp.B.br, face: mf, lag: [lagRoot(t - 0.07), lagRoot(t - 0.15)] });
    Z.apply(Zp, { breathe: Zp.B.br, face: zf, stache: zTr.stache(t) });
    if (Z.extras.cap) Z.extras.cap.rotation.x = -0.10 + 0.14 * sstep(t, 8.14, 8.4) - 0.06 * sstep(t, 13.0, 13.4);
    envG.position.copy(Mp.env.pos); envG.quaternion.copy(Mp.env.q);
    // 接触阴影
    const setBlob = (b, pos, sx, sz, yaw, lift) => { b.position.set(pos.x, 0.004, pos.z); b.scale.set(sx * (1 + lift * 3), sz * (1 + lift * 3), 1); b.rotation.z = yaw; b.material.opacity = b.userData.op0 * clamp(1 - lift * 7); };
    for (const k in blobs) blobs[k].userData.op0 ??= blobs[k].material.opacity;
    setBlob(blobs.ML, Mp.B.legs.L.footPos, 0.2, 0.28, Mp.B.c.footL.yaw, Mp.B.legs.L.footPos.y); setBlob(blobs.MR, Mp.B.legs.R.footPos, 0.2, 0.28, Mp.B.c.footR.yaw, Mp.B.legs.R.footPos.y);
    setBlob(blobs.ZL, Zp.B.legs.L.footPos, 0.21, 0.3, Zp.B.c.footL.yaw, Zp.B.legs.L.footPos.y); setBlob(blobs.ZR, Zp.B.legs.R.footPos, 0.21, 0.3, Zp.B.c.footR.yaw, Zp.B.legs.R.footPos.y);
    setBlob(blobs.Mb, Mp.B.pelvisPos, 0.55, 0.5, 0, sstep(t, 5.7, 6.2) < 0.5 ? 0.2 : 0); setBlob(blobs.Zb, Zp.B.pelvisPos, 0.62, 0.56, 0, 0);
    for (const p of prints) { p.m.visible = t >= p.tOn; }
    for (const p of puffs) {
      const u = (t - p.t0) / p.life;
      if (u <= 0 || u >= 1) { p.sp.visible = false; continue; }
      const m = mouthOf(p.who, p.t0);
      p.sp.visible = true;
      p.sp.position.copy(m.pos).addScaledVector(m.dir, 0.04 + 0.2 * (1 - Math.pow(1 - u, 2))).add(V3(0.015 * p.i, 0.05 * u * u - 0.02 * u + 0.01 * p.i, 0));
      p.sp.scale.setScalar(p.size * (0.3 + 0.8 * Math.sqrt(u)));
      p.sp.material.opacity = 0.2 * Math.sin(Math.PI * Math.pow(u, 0.55));
    }
    return { Zp, Mp };
  }

  return { M, Z, update, zPose, mPose, zBody, mBody, SEAT };
}
