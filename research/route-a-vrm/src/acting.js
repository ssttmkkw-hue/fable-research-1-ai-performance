// acting.js — the audition performance for 老周 (father) and 小满 (daughter).
// Each actor is a pure function pose(t): tracks -> IK targets -> Rig.
import * as THREE from 'three';
import { qYPR, qYaw, qAxis, X, Y, Z } from './rig.js';
import { K, KV, KQ, KP, EASE, clamp, lerp, seg, sstep, sstep5, pulse, noise, blink, gazeTrack, pchip } from './util.js';
import { footAt, ankleOf, hipsHeight, handQ, stance, v3, DEG, RELAX, PINCH, FLAT, FIST, mixFingers } from './body.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion;

// ---------------------------------------------------------------- stage layout (metres)
export const STAGE = {
  bench: { x0: 0.66, x1: 2.1, zc: -0.02, seatY: 0.44, depth: 0.42 },
  seatX: 1.08,
  walkZ: 0.36,
  lamp: { x: 0.12, z: -1.5 },
};
// envelope: 24 x 12 cm. In the holder's hand frame (model axes, right hand): along fingers.
export const ENV = { L: 0.24, W: 0.12 };
const GRIP_IN = 0.055;          // how far the fingers overlap the envelope end
// hand-off beats
export const T_GRIP = 12.35, T_RELEASE = 12.85;

// =================================================================== 老周 (father)
export function makeFather(rig) {
  const S = STAGE, wz = S.walkZ, hw = rig.len.hipW + 0.012;
  const palm = 0.085 * (rig.len.arm / 0.47);          // wrist -> knuckles
  const handLen = 0.175 * (rig.len.arm / 0.47);       // wrist -> fingertips
  // envelope centre in right-hand frame (fingers = -X, palm normal = -Y, thumb = +Z)
  const envOff = v3(-(handLen - GRIP_IN + ENV.L / 2), -0.016, 0.012);

  // ---- footsteps. Facing +X: left foot is upstage (-Z), right foot is camera side (+Z).
  const SH = 0.05;                                      // shift whole walk along x
  const yawW = 90 * DEG;
  const st = (t0, t1, x, zoff, yaw, extra = {}) => ({ t0, t1, x: x + SH, z: wz + zoff, yaw, roll: true, h: 0.06, ...extra });
  const initL = { x: -4.7 + SH, z: wz - hw, yaw: yawW + 6 * DEG }, initR = { x: -5.25 + SH, z: wz + hw, yaw: yawW - 6 * DEG };
  const stepsR = [
    st(0.80, 1.25, -4.15, hw, yawW - 6 * DEG), st(1.92, 2.35, -3.05, hw, yawW - 6 * DEG),
    st(3.02, 3.45, -1.95, hw, yawW - 6 * DEG), st(4.13, 4.58, -0.95, hw, yawW - 8 * DEG, { h: 0.05 }),
    // hesitant half step: starts, almost commits, lands short
    st(5.74, 6.16, -0.44, hw + 0.01, yawW - 14 * DEG, { roll: false, h: 0.035, pre: 0.16 }),
    // "block" step: retreats and opens the body away from her
    st(9.02, 9.36, -0.50, hw + 0.10, yawW + 6 * DEG, { roll: false, h: 0.03, pre: 0.1 }),
  ];
  const stepsL = [
    st(1.37, 1.80, -3.60, -hw, yawW + 6 * DEG), st(2.47, 2.90, -2.50, -hw, yawW + 6 * DEG),
    st(3.57, 4.00, -1.42, -hw, yawW + 6 * DEG), st(4.72, 5.22, -0.62, -hw, yawW + 2 * DEG, { h: 0.045 }),
    st(9.30, 9.56, -0.66, -hw - 0.02, yawW + 22 * DEG, { roll: false, h: 0.012, pre: 0.08 }),
  ];
  // pelvis x: through the mid-point of the feet at every heel strike, then authored weight shifts
  const px = [[0.6, -4.975], [1.25, -4.40], [1.80, -3.85], [2.35, -3.30], [2.90, -2.75], [3.45, -2.20], [4.00, -1.66], [4.58, -1.17], [5.22, -0.77],
    [5.70, -0.66], [6.16, -0.575], [6.75, -0.60], [7.3, -0.605], [9.0, -0.60], [9.45, -0.63], [10.6, -0.62], [11.2, -0.61], [12.3, -0.545], [13.0, -0.55], [14.0, -0.60], [15, -0.60]]
    .map(([t, x]) => [t, x + SH]);
  // pelvis z: sway towards the stance foot at mid-stance
  const pz = [[0.6, 0], [1.25, 0], [1.52, 0.022], [1.80, 0], [2.07, -0.022], [2.35, 0], [2.62, 0.022], [2.90, 0], [3.17, -0.022], [3.45, 0], [3.72, 0.022], [4.00, 0],
    [4.29, -0.024], [4.58, 0], [4.90, 0.026], [5.22, 0], [5.75, -0.035], [6.16, -0.02], [6.8, -0.035], [9.0, -0.035], [9.2, -0.05], [9.45, 0.03], [10.4, 0.035], [11.3, 0.02], [12.3, 0.0], [13.2, 0.005], [14.2, 0.03], [15, 0.03]]
    .map(([t, z]) => [t, wz + z]);

  const pelvisX = (t) => pchip(t, px);
  const headApprox = (t) => v3(pelvisX(t) + 0.04, rig.len.headH + 0.06 - 0.03, pchip(t, pz));

  function pose(t, ctx) {
    const her = ctx.daughterHead(t);
    const fL = footAt(t, initL, stepsL), fR = footAt(t, initR, stepsR);
    const aL = ankleOf(rig, 'left', fL), aR = ankleOf(rig, 'right', fR);

    // ---- pelvis
    const yaw = K(t, [[4.4, 90 * DEG], [5.3, 80 * DEG], [8.95, 80 * DEG], [9.5, 105 * DEG, 'back'], [9.6, 105 * DEG], [9.95, 113 * DEG], [10.9, 110 * DEG], [12.1, 90 * DEG], [15, 90 * DEG]]);
    const fwdDiff = (fR.x - fL.x);                               // right foot ahead -> pelvis turns left (+yaw)
    const walkAmt = 1 - sstep(seg(t, 5.2, 6.4)) * 0.6;
    const yawOsc = clamp(fwdDiff, -0.7, 0.7) * 0.15 * walkAmt;
    const roll = (fL.lift - fR.lift) * 0.9 + (fL.air - fR.air) * 0.012;     // swing side drops a little
    const stoop = K(t, [[4.4, 0.11], [5.4, 0.04], [6.2, 0.04], [6.7, 0.01], [7.4, 0.04], [10.1, 0.05], [10.45, 0.04], [11.2, 0.06, 'o'], [12.3, 0.07], [13.2, 0.05], [15, 0.04]]);
    const D = qYPR(yaw + yawOsc, stoop, roll);
    const x = pelvisX(t), z = pchip(t, pz);
    const crouch = K(t, [[5.0, 0.012], [5.6, 0.006], [9.1, 0.006], [9.3, 0.02], [9.7, 0.008], [10.45, 0.004], [11.2, 0.016, 'o'], [15, 0.014]]);
    const y = hipsHeight(rig, x, z, D, rig.len.hipsH - crouch, aL, aR, fL, fR);
    rig.root(v3(x, y, z), D);

    // ---- spine: old-man stoop + counter-rotation while walking + acting beats
    const breath = Math.sin(t * 1.9 + 1.0);
    const sigh = K(t, [[10.05, 0], [10.5, -0.6, 'soft'], [11.25, 1, 'o'], [12.6, 0.8], [15, 0.9]]);  // -1 inhale, +1 collapsed
    const bend = 0.20 + sigh * 0.06 + breath * 0.006 + K(t, [[4.6, 0.04], [5.5, 0], [6.3, 0], [6.75, -0.05, 'o'], [7.5, 0.0], [12.0, 0.0], [12.35, 0.03], [13.2, 0.0], [15, 0.0]]);
    const twist = -yawOsc * 1.5
      + K(t, [[7.1, 0], [7.6, -0.05], [8.0, -0.05], [8.5, -0.2], [8.95, -0.2], [9.45, 0.2, 'back'], [10.8, 0.16], [11.6, -0.12], [12.35, -0.2], [13.0, -0.16], [14.0, -0.14], [14.7, -0.3], [15, -0.3]]);
    const side = roll * -0.8 + K(t, [[9.0, 0], [9.45, 0.05], [10.8, 0.04], [12.0, 0], [15, 0]]);
    const mh = sstep(seg(t, 5.3, 6.2));                              // moving hold once he has stopped
    rig.spine(bend + noise(t * 0.5, 3) * 0.012 * mh, twist + noise(t * 0.4, 4) * 0.014 * mh, side + noise(t * 0.45, 5) * 0.008 * mh, [0.15, 0.35, 0.5]);

    // ---- gaze: eyes lead, head follows
    const ground = (dx, dz) => (tt) => v3(pelvisX(tt) + dx, 0.0, wz + dz);
    const herHead = () => her.clone();
    const env = (tt) => v3(-0.1, 0, 0.6).applyQuaternion(qYaw(90 * DEG)).add(v3(pelvisX(tt), 1.08, wz));
    const gk = [
      [0, ground(1.6, 0.2)],
      [3.25, herHead, 0.16],                   // looks up at her while walking
      [4.25, ground(1.1, 0.5), 0.2],           // can't keep looking: eyes drop
      [5.05, herHead, 0.16],                   // stops; looks at her
      [7.2, (tt) => v3(pelvisX(tt) + 1.5, 0.72, wz - 0.05), 0.16],          // she said "爸?" -> eyes drop from her face
      [7.85, (tt) => v3(pelvisX(tt) + 0.25, 1.05, wz + 4.0), 0.2],   // looks away, towards the tracks
      [8.92, herHead, 0.12],                   // catches her peeking
      [9.55, ground(0.75, 0.25), 0.2],
      [10.5, ground(0.45, 0.3), 0.3],
      [11.35, env, 0.25],
      [13.05, () => her.clone().add(v3(0, -0.28, 0)), 0.2],   // watches her hands open it
      [14.02, ground(0.45, 1.9), 0.16],        // she looks up -> he can't meet her eyes
    ];
    const eyeO = headApprox(t);
    const eyeT = gazeTrack(t, gk, 0, 1, eyeO);
    const headT = gazeTrack(t, gk, 0.09, 3.6, eyeO);
    const headW = K(t, [[0, 0.65], [7.0, 0.7], [7.8, 0.7], [8.2, 0.85], [8.9, 0.85], [9.2, 0.45], [10.4, 0.6], [15, 0.75]]);
    const nod = 0.04 + sigh * 0.12 + K(t, [[14.0, 0], [14.6, 0.12], [15, 0.12]]);
    rig.head(headT, headW, K(t, [[7.9, 0], [8.5, -0.06], [9.0, 0], [14.0, 0], [14.6, -0.07], [15, -0.07]]), nod);
    rig.gazeObj.position.copy(eyeT);

    // ---- shoulders
    const shrug = Math.max(0, -sigh) * 0.10 - Math.max(0, sigh) * 0.07 + K(t, [[8.9, 0], [9.2, 0.07, 'o'], [10.0, 0.03], [10.4, 0]]) + breath * 0.004;
    const hide = 1 - sstep(seg(t, 11.0, 11.9));          // right shoulder rolled back while concealing
    rig.shoulder('left', shrug, 0.05 + Math.max(0, sigh) * 0.08);
    rig.shoulder('right', shrug + hide * 0.03, -0.22 * hide + (1 - hide) * 0.12);

    // ---- legs
    const fwd = v3(Math.sin(yaw), 0, Math.cos(yaw));
    const kneeDir = (f, sgn) => v3(Math.sin(f.yaw), 0, Math.cos(f.yaw)).lerp(fwd, 0.5).add(v3(0, 0.05, 0));
    rig.leg('left', aL.ankle, aL.D, kneeDir(fL), aL.toe);
    rig.leg('right', aR.ankle, aR.D, kneeDir(fR), aR.toe);

    // ---- left arm: hangs, swings against the left leg, a little tension in the hand
    {
      const sh = rig.pos('leftUpperArm');
      const swing = clamp(fwdDiff, -0.7, 0.7) * 0.38 * walkAmt + 0.06;        // rad forward
      const len = rig.len.arm * 0.965;
      const lag = (pelvisX(t - 0.12) - x) * 0.6;
      const local = v3(0.055, -Math.cos(swing) * len, Math.sin(swing) * len + 0.02);
      const tgt = local.applyQuaternion(qYaw(yaw)).add(sh).add(v3(lag, 0, 0));
      const pole = v3(0.15, 0.1, -1).applyQuaternion(qYaw(yaw));
      rig.arm('left', tgt, pole, null, qYPR(0, 0, 0));
      const tense = K(t, [[5.0, 0.2], [5.7, 0.5], [6.2, 0.35], [8.9, 0.35], [9.3, 0.75], [10.5, 0.6], [11.3, 0.25], [15, 0.15]]);
      rig.fingers('left', mixFingers(RELAX, FIST, tense));
    }

    // ---- right arm: A behind the back -> B pulled further round (block) -> S out by the hip -> O offering -> hang
    {
      const hipsToW = (v) => rig.toWorld('hips', v);
      const spineQ = rig.quat('spine');
      const bob = Math.sin(t * 7.3) * 0.004 * walkAmt;
      const A = hipsToW(v3(-0.035, 0.11 + bob, -0.14));
      const qA = spineQ.clone().multiply(handQ('right', v3(0.28, -0.80, -0.53), v3(0.85, 0.35, -0.10)));
      const B = hipsToW(v3(-0.16, 0.08, -0.12));
      const qB = spineQ.clone().multiply(handQ('right', v3(0.10, -0.90, -0.42), v3(0.90, 0.20, -0.20)));
      const Sd = hipsToW(v3(-0.30, 0.02, 0.02));
      const qS = spineQ.clone().multiply(handQ('right', v3(-0.1, -0.75, 0.65), v3(0.85, 0.3, 0.45)));
      // offering point: in front of him, low chest, slightly to camera side; palm half up
      const yq = qYaw(yaw);
      const O = v3(-0.10, 0, 0.40).applyQuaternion(yq).add(v3(x, 1.10, z));
      const qO = yq.clone().multiply(handQ('right', v3(-0.05, 0.16, 1.0), v3(0.90, 0.42, -0.05)));
      const wB = K(t, [[9.0, 0], [9.4, 1, 'o'], [15, 1]]);
      const w1 = K(t, [[11.0, 0], [11.8, 1, 'io'], [15, 1]]);
      const w2 = K(t, [[11.4, 0], [12.3, 1, 'io'], [15, 1]]);
      let p = A.clone().lerp(B, wB).lerp(Sd, w1).lerp(O, w2);
      let q = qA.clone().slerp(qB, wB).slerp(qS, w1).slerp(qO, w2);
      // tiny hesitation half-way through offering + co-hold "give" towards her
      p.addScaledVector(v3(Math.sin(yaw), 0, Math.cos(yaw)), -0.03 * pulse(t, 11.95, 12.25, 0.12) + 0.012 * pulse(t, T_GRIP, T_RELEASE + 0.2, 0.2));
      // after release: hand lingers, opens, then sinks to his side
      const wH = K(t, [[T_RELEASE + 0.1, 0], [13.5, 0.25, 'o'], [13.7, 0.25], [14.7, 1, 'io'], [15, 1]]);
      const sh = rig.pos('rightUpperArm');
      const hang = v3(-0.06, -rig.len.arm * 0.955, 0.07).applyQuaternion(yq).add(sh);
      const qHang = yq.clone().multiply(handQ('right', v3(0, -0.98, 0.18), v3(1, 0, 0)));
      p.lerp(hang, wH); q.slerp(qHang, sstep(wH));
      const pole = v3(-0.5, -0.3, -1).lerp(v3(-0.55, -0.6, -0.6), w2).lerp(v3(-0.2, 0.1, -1), wH).applyQuaternion(yq);
      rig.arm('right', p, pole, q);
      const open = K(t, [[T_RELEASE, 0], [T_RELEASE + 0.35, 1, 'o'], [13.6, 1], [14.6, 0.3], [15, 0.3]]);
      const grip = mixFingers(PINCH, FIST, 0.15 * hide + 0.25 * pulse(t, 9.0, 10.8, 0.3));
      rig.fingers('right', mixFingers(grip, RELAX, open));
    }
    // envelope pose while he holds it
    const hd = rig.byName.rightHand;
    const envPos = envOff.clone().applyQuaternion(hd.D).add(hd.P);
    const envQuat = hd.D.clone();

    // ---- face
    const face = {};
    face.BRW_Sorrow = K(t, [[0, 0.35], [5.0, 0.4], [5.6, 0.6], [7.0, 0.55], [8.9, 0.6], [9.2, 0.35], [10.2, 0.6], [11.2, 0.95], [15, 0.9]]);
    face.BRW_Surprised = K(t, [[8.9, 0], [9.15, 0.6, 'o'], [9.9, 0.1], [15, 0]]);
    face.EYE_Surprised = K(t, [[8.9, 0], [9.12, 0.5, 'o'], [9.7, 0.0], [15, 0]]);
    face.EYE_Sorrow = K(t, [[6.9, 0.1], [7.4, 0.45], [8.9, 0.45], [9.1, 0.1], [9.8, 0.4], [15, 0.6]]);
    face.MTH_A = K(t, [[5.45, 0], [5.72, 0.3, 'o'], [5.95, 0.26], [6.25, 0.0], [15, 0]]);          // almost speaks
    face.MTH_Sorrow = K(t, [[6.2, 0.2], [7.3, 0.5], [10.4, 0.5], [10.7, 0.25], [11.3, 0.6], [15, 0.7]]);
    face.MTH_U = K(t, [[10.5, 0], [10.75, 0.35], [11.2, 0.25], [11.5, 0], [15, 0]]);               // the exhale
    const lids = 0.12 + K(t, [[10.4, 0], [10.9, 0.55], [11.35, 0.15], [12.9, 0.1], [14.0, 0.1], [14.5, 0.42], [15, 0.45]]);
    face.EYE_Close = clamp(lids + blink(t, [0.9, 3.22, 4.27, 5.03, 6.5, 7.1, 8.0, 8.5, 9.52, 10.2, 11.36, 12.6, 13.06, 14.03]));
    return { face, envPos, envQuat };
  }
  return { pose, headApprox, pelvisX };
}

// =================================================================== 小满 (daughter)
export function makeDaughter(rig) {
  const S = STAGE, sx0 = S.seatX, hw = rig.len.hipW + 0.004;
  const seatY = S.bench.seatY + 0.085, seatZ = S.bench.zc + 0.0;
  const standH = rig.len.hipsH - 0.004;
  const thigh = rig.len.upperLeg;
  const handLen = 0.165 * (rig.len.arm / 0.45);
  // her left-hand grip on the far end of the envelope, expressed in envelope frame
  // (envelope frame = father's right-hand frame: -X along his fingers towards her, -Y = his palm normal)

  // ---- feet
  const yaw0 = 6 * DEG;
  const initL = { x: sx0 + 0.08, z: seatZ + thigh - 0.01, yaw: yaw0 + 3 * DEG };
  const initR = { x: sx0 - 0.07, z: seatZ + thigh - 0.07, yaw: yaw0 - 4 * DEG };
  const yawS = -64 * DEG;                                   // standing, facing him (cheated to camera)
  const C1 = { x: 0.69, z: 0.37 };
  const s1 = stance(C1.x, C1.z, yawS, hw, 0.04);
  const stepsR = [
    { t0: 5.62, t1: 5.84, x: initR.x - 0.02, z: initR.z - 0.07, yaw: yaw0 - 8 * DEG, h: 0.02 },      // tucks a foot under to get up
    { t0: 6.64, t1: 6.98, x: s1.right.x, z: s1.right.z, yaw: s1.right.yaw - 6 * DEG, h: 0.04 },      // opens towards him
    { t0: 8.52, t1: 8.86, x: 0.50, z: 0.19, yaw: yawS - 4 * DEG, h: 0.035 },                         // steps round to peek
  ];
  const stepsL = [
    { t0: 7.02, t1: 7.34, x: s1.left.x, z: s1.left.z, yaw: s1.left.yaw, h: 0.04 },
    { t0: 10.25, t1: 10.6, x: 0.60, z: 0.40, yaw: yawS + 10 * DEG, h: 0.03 },                        // closes the stance again
  ];

  const hipTrack = (t) => {
    const p = KP(t, [
      [0, [sx0, seatY, seatZ]], [5.7, [sx0, seatY, seatZ]],
      [6.08, [sx0 - 0.01, seatY + 0.005, seatZ + 0.05], 'io'],        // anticipation: weight forward over the feet
      [6.34, [sx0 - 0.015, seatY + 0.13, seatZ + 0.20]],              // hips travel forward first, then up
      [6.72, [sx0 - 0.02, standH, seatZ + thigh - 0.07], 'o'],        // rise
      [6.98, [0.86, standH - 0.012, 0.335]],                           // first step towards him
      [7.36, [C1.x, standH - 0.006, C1.z], 'o'],
      [8.45, [C1.x - 0.005, standH - 0.008, C1.z]],
      [8.95, [0.585, standH - 0.02, 0.255], 'io'],                    // weight onto the peeking foot
      [9.9, [0.58, standH - 0.02, 0.25]],
      [10.65, [0.56, standH - 0.003, 0.30], 'io'],                    // straightens
      [11.7, [0.56, standH - 0.003, 0.30]],
      [12.35, [0.515, standH - 0.008, 0.305], 'io'],                    // leans in to take it
      [13.5, [0.565, standH - 0.003, 0.30], 'io'],
      [15, [0.565, standH - 0.003, 0.30]],
    ]);
    return v3(p[0], p[1], p[2]);
  };
  const headApprox = (t) => {
    const h = hipTrack(t);
    const up = K(t, [[6.0, 0.60], [6.2, 0.52], [6.8, 0.60], [15, 0.60]]);
    return v3(h.x + K(t, [[8.5, 0], [9.0, -0.1], [9.9, -0.1], [10.6, 0], [15, 0]]), h.y + up, h.z + K(t, [[5.9, 0.03], [6.2, 0.22], [6.75, 0.03], [8.5, 0.0], [9.0, -0.1], [9.9, -0.1], [10.6, 0], [15, 0]]));
  };

  function pose(t, ctx) {
    const dad = ctx.fatherHead(t);
    const fL = footAt(t, initL, stepsL), fR = footAt(t, initR, stepsR);
    // seated: heels can lift a little (cold feet) — motivated, twice
    const aL = ankleOf(rig, 'left', fL), aR = ankleOf(rig, 'right', fR);

    // ---- pelvis
    const yaw = K(t, [[5.2, yaw0], [5.75, yaw0 - 5 * DEG], [6.62, -14 * DEG], [6.98, -42 * DEG], [7.38, yawS, 'o'], [8.5, yawS], [8.95, yawS - 10 * DEG], [9.9, yawS - 10 * DEG], [10.6, yawS + 3 * DEG], [15, yawS + 3 * DEG]]);
    const sit = 1 - sstep(seg(t, 6.05, 6.7));
    // pelvis pitch: seated slouch back; forward to get up; upright
    const pitch = K(t, [[0, -0.04], [0.5, 0.10], [1.05, 0.10], [1.55, -0.15, 'io'], [1.95, -0.18], [4.9, -0.17], [5.4, -0.10], [5.75, -0.06], [6.12, 0.36, 'io'], [6.42, 0.34], [6.8, 0.03, 'io'], [7.0, 0.0],
      [8.5, 0.02], [8.95, 0.10], [9.9, 0.10], [10.6, 0.0], [11.9, 0.0], [12.35, 0.07], [13.3, 0.0], [15, 0.0]]);
    const proll = K(t, [[8.5, 0], [8.95, 0.13], [9.9, 0.13], [10.6, 0], [15, 0]]);       // + = leans to own right (upstage)
    const D = qYPR(yaw, pitch + 0.045 * sstep(seg(t, 6.9, 7.5)), proll);
    const hp = hipTrack(t);
    const y = hipsHeight(rig, hp.x, hp.z, D, hp.y, aL, aR, fL, fR);
    rig.root(v3(hp.x, lerp(y, hp.y, sit), hp.z), D);

    // ---- spine
    const breath = Math.sin(t * 2.3);
    const cold = pulse(t, 2.95, 4.3, 0.35);                      // hunches against the cold
    const bend = K(t, [[0, 0.16], [0.5, 0.08], [1.05, 0.08], [1.55, 0.26, 'io'], [1.95, 0.30], [4.2, 0.30], [4.5, 0.24], [5.15, 0.22], [5.6, 0.14, 'o'], [5.8, 0.12], [6.12, 0.10], [6.75, 0.0, 'io'], [6.95, -0.03], [7.4, 0.0],
      [8.5, 0.0], [8.95, 0.08], [9.9, 0.08], [10.6, -0.02], [11.3, -0.02], [11.75, 0.05], [12.35, 0.06], [13.2, 0.04], [13.8, 0.07], [14.2, 0.01], [15, 0.01]]) + cold * 0.05 + breath * 0.007;
    const twist = K(t, [[0, 0.26], [0.5, 0.40], [1.05, 0.40], [1.55, 0.02, 'io'], [4.2, 0.0], [4.45, 0.10], [5.05, 0.10], [5.25, 0.06], [5.75, -0.42, 'io'], [6.1, -0.36], [6.7, -0.42], [7.4, 0.0, 'io'],
      [8.5, 0.0], [8.95, 0.16], [9.9, 0.16], [10.6, 0.0], [11.8, 0.0], [12.35, -0.14], [13.4, -0.02], [15, 0]]);
    const side = K(t, [[8.5, 0], [8.98, 0.28, 'back'], [9.3, 0.28], [9.6, 0.40], [9.95, 0.36], [10.6, 0.0, 'io'], [15, 0]]);
    const up = sstep(seg(t, 6.9, 7.5));                               // standing: a touch of forward engagement + moving hold
    rig.spine(bend + up * 0.075 + noise(t * 0.5, 11) * 0.01, twist + noise(t * 0.42, 12) * 0.014, side + noise(t * 0.47, 13) * 0.008);

    // ---- gaze
    const far = v3(9, 1.25, 2.4);                                 // down the line: where the train comes from
    const lap = () => rig.toWorld('hips', v3(0.0, 0.10, 0.30));
    const dadHead = () => dad.clone();
    const dadHand = () => ctx.envelopePos.clone();
    const dadSide = () => v3(ctx.fatherX(t) - 0.12, 0.95, STAGE.walkZ + 0.05);
    const gk = [
      [0, far],
      [0.42, [10, 1.15, 3.6], 0.12],        // small search along the track
      [1.18, lap, 0.2],                      // nothing. looks at her hands
      [4.18, [9, 1.2, 2.6], 0.14],           // checks the track once more
      [4.98, [-1.2, 0.9, 0.9], 0.15],        // footsteps: eyes snap left first
      [5.32, dadHead, 0.12],                 // sees him
      [7.75, dadSide, 0.14],                 // notices the arm behind his back
      [8.25, dadHead, 0.12],                 // back to his face: "what's that?"
      [8.6, dadSide, 0.12],                  // peeks
      [9.75, dadHead, 0.14],                 // he blocked: looks at him
      [11.5, dadHand, 0.14],                 // the envelope appears
      [12.1, dadHand, 0.1],
      [13.85, dadHead, 0.13],                // understands; looks up at him
    ];
    const eyeO = headApprox(t);
    const eyeT = gazeTrack(t, gk, 0, 1, eyeO);
    const headT = gazeTrack(t, gk, 0.1, 3.4, eyeO);
    const headW = K(t, [[0, 0.8], [1.2, 0.85], [4.15, 0.85], [4.3, 0.45], [4.95, 0.45], [5.1, 0.85], [7.7, 0.85], [7.85, 0.5], [8.2, 0.85], [15, 0.85]]);
    const tilt = K(t, [[1.3, 0], [1.9, 0.06], [4.2, 0.06], [5.0, 0], [5.35, 0], [5.7, -0.09, 'o'], [6.6, -0.05], [7.2, -0.12, 'o'], [7.9, -0.1], [8.5, -0.05], [8.98, 0.18, 'back'], [9.3, 0.18], [9.6, 0.28], [9.95, 0.22], [10.6, 0.0], [11.4, 0.0], [11.8, -0.09], [12.6, -0.04], [13.0, 0], [13.6, -0.08], [14.2, -0.03], [15, -0.05]]);
    const nod = K(t, [[0, -0.02], [0.5, -0.08], [1.05, -0.08], [1.4, 0], [5.35, 0], [5.55, -0.07, 'o'], [5.9, 0], [8.5, 0], [8.95, -0.05], [9.9, -0.05], [10.6, 0], [15, 0]]);
    rig.head(headT, headW, tilt, nod);
    rig.gazeObj.position.copy(eyeT);

    // ---- shoulders
    const sighD = pulse(t, 1.25, 1.75, 0.22);
    const shrug = cold * 0.12 + K(t, [[0.3, 0.02], [0.9, 0.06], [1.3, 0.07], [1.75, -0.03, 'o'], [2.5, 0], [5.3, 0], [5.55, 0.07, 'o'], [6.0, 0.03], [7.5, 0], [15, 0]]) + breath * 0.004;
    rig.shoulder('left', shrug, 0.10 * sit + 0.04);
    rig.shoulder('right', shrug, 0.10 * sit + 0.04);

    // ---- legs
    const fwd = v3(Math.sin(yaw), 0, Math.cos(yaw));
    const kneeDir = (f, out) => v3(Math.sin(f.yaw), 0, Math.cos(f.yaw)).lerp(fwd, 0.5).add(v3(0, 0.3 * sit, 0)).add(v3(-out * 0.04, 0, 0).applyQuaternion(qYaw(yaw)));
    rig.leg('left', aL.ankle, aL.D, kneeDir(fL, 1), aL.toe);
    rig.leg('right', aR.ankle, aR.D, kneeDir(fR, -1), aR.toe);

    // ---- arms
    const yq = qYaw(yaw);
    const chestQ = rig.quat('upperChest');
    const hipsQ = rig.quat('hips');
    // (a) hands folded in the lap, rubbing for warmth
    const rub = (pulse(t, 1.75, 2.75, 0.25) + pulse(t, 3.0, 4.15, 0.3)) * Math.sin(t * 9.5);
    const lapL = rig.toWorld('hips', v3(0.035 + rub * 0.004, 0.118, 0.275 + rub * 0.016));
    const lapR = rig.toWorld('hips', v3(-0.03, 0.098, 0.265 - rub * 0.006));
    const qLapL = hipsQ.clone().multiply(handQ('left', v3(-0.72, -0.12, 0.68), v3(-0.15, -0.97, -0.2)));
    const qLapR = hipsQ.clone().multiply(handQ('right', v3(0.66, -0.1, 0.74), v3(0.25, -0.95, -0.2)));
    // (b) pushing off the thighs to get up
    const pushL = rig.toWorld('hips', v3(0.10, 0.10, 0.27)), pushR = rig.toWorld('hips', v3(-0.10, 0.10, 0.27));
    const qPushL = hipsQ.clone().multiply(handQ('left', v3(-0.25, -0.2, 0.95), v3(-0.1, -0.97, -0.2)));
    const qPushR = hipsQ.clone().multiply(handQ('right', v3(0.25, -0.2, 0.95), v3(0.1, -0.97, -0.2)));
    // (c) hanging at her sides, dragging behind the body a little
    const lagV = hipTrack(t - 0.14).sub(hipTrack(t)).multiplyScalar(0.7); lagV.y = 0;
    const hangOf = (side) => {
      const sx = side === 'left' ? 1 : -1;
      const sh = rig.pos(side + 'UpperArm');
      const sway = side === 'left' ? 0.0 : 0.0;
      return v3(sx * 0.03, -rig.len.arm * 0.915, 0.09 + sway).applyQuaternion(yq).add(sh).add(lagV);
    };
    const qHangL = chestQ.clone().multiply(handQ('left', v3(-0.08, -0.95, 0.3), v3(-1, 0, 0.25)));
    const qHangR = chestQ.clone().multiply(handQ('right', v3(0.08, -0.95, 0.3), v3(1, 0, 0.25)));
    const wPush = K(t, [[5.62, 0], [6.0, 1, 'io'], [6.3, 1], [6.62, 0, 'i'], [15, 0]]);
    const wHang = K(t, [[6.25, 0], [6.95, 1, 'io'], [15, 1]]);
    let pL = lapL.clone().lerp(pushL, wPush).lerp(hangOf('left'), wHang);
    let qL = qLapL.clone().slerp(qPushL, wPush).slerp(qHangL, wHang);
    let pR = lapR.clone().lerp(pushR, wPush).lerp(hangOf('right'), wHang);
    let qR = qLapR.clone().slerp(qPushR, wPush).slerp(qHangR, wHang);
    let poleL = v3(0.75, -0.45, -0.6).lerp(v3(0.75, 0.0, -0.65), wHang).applyQuaternion(yq);
    let poleR = v3(-0.75, -0.45, -0.6).lerp(v3(-0.75, 0.0, -0.65), wHang).applyQuaternion(yq);

    // (d) "爸?" — right hand comes up to her scarf, a small unsure gesture, stays through the peek, drops
    const wCh = K(t, [[6.85, 0], [7.4, 1, 'io'], [8.3, 1], [9.0, 0, 'io'], [15, 0]]);
    const chestP = rig.toWorld('upperChest', v3(-0.035, 0.035, 0.125));
    const qCh = chestQ.clone().multiply(handQ('right', v3(0.72, 0.62, 0.3), v3(0.25, -0.3, -0.92)));
    pR.lerp(chestP, wCh); qR.slerp(qCh, wCh);
    poleR.lerp(v3(-0.8, -0.55, -0.25).applyQuaternion(yq), wCh);
    {
      const wPt = K(t, [[8.38, 0], [9.08, 1, 'io'], [9.4, 1], [9.6, 0.82], [10.0, 0.75], [10.8, 0, 'io'], [15, 0]]);
      const shR = rig.pos('rightUpperArm');
      const to = v3(ctx.fatherX(t) + 0.02, 1.02, STAGE.walkZ - 0.22).sub(shR);
      const ptP = shR.clone().addScaledVector(to.normalize(), rig.len.arm * 0.78).add(v3(0, -0.04, 0));
      const qPt = handQ('right', to.clone().add(v3(0, 0.12, 0)).normalize(), v3(0.1, -0.85, -0.5));
      pR.lerp(ptP, wPt); qR.slerp(qPt, wPt);
      poleR.lerp(v3(-0.6, -0.75, -0.3).applyQuaternion(yq), wPt);
    }

    // (e) left hand: reach for the envelope, hold it together with him, take it, draw it in to read
    // Envelope frame = father's right-hand frame (his fingers -X, his palm normal -Y, thumbs +Z).
    // Her left hand grips the far end with the same frame orientation (fingers +X point back at him).
    let envPos = null, envQuat = null;
    const gLocal = v3(-(ENV.L / 2 - GRIP_IN + handLen), 0.014, -0.012);
    {
      // aim at where the envelope is going to be offered; lock onto the real envelope for the last 0.3 s
      const live = sstep(seg(t, T_GRIP - 0.3, T_GRIP - 0.02));
      const eP = ctx.envGripPos.clone().lerp(ctx.envelopePos, live), eQ = ctx.envGripQuat.clone().slerp(ctx.envelopeQuat, live);
      const gQ = eQ.clone();
      const gP = gLocal.clone().applyQuaternion(eQ).add(eP);
      const wReach = K(t, [[11.55, 0], [11.92, 0.42, 'io'], [12.06, 0.45], [T_GRIP, 1, 'io'], [15, 1]]);
      // approach from slightly below/behind so the fingers close onto it
      const pre = gP.clone().add(v3(0.10, -0.05, 0.02));
      const reachP = pre.lerp(gP, sstep(seg(t, T_GRIP - 0.3, T_GRIP)));
      pL.lerp(reachP, wReach); qL.slerp(gQ, sstep(wReach));
      poleL.lerp(v3(0.5, -0.75, -0.45).applyQuaternion(yq), wReach);
      // after the release the envelope belongs to her hand. reading pose: low chest, tilted to her face
      const wRead = K(t, [[T_RELEASE, 0], [13.6, 1, 'io'], [15, 1]]);
      const readP = rig.toWorld('upperChest', v3(0.13, -0.13, 0.2));
      const qRead = chestQ.clone().multiply(handQ('left', v3(-0.6, 0.45, 0.66), v3(0.25, 0.6, -0.75)));
      pL.lerp(readP, wRead); qL.slerp(qRead, wRead);
      poleL.lerp(v3(0.7, -0.6, -0.35).applyQuaternion(yq), wRead);
    }
    const armL = rig.arm('left', pL, poleL, qL);
    if (t >= T_RELEASE) {
      // envelope rigidly follows her left hand (inverse of the grip transform)
      const hd = rig.byName.leftHand;
      envQuat = hd.D.clone();
      envPos = hd.P.clone().sub(gLocal.clone().applyQuaternion(envQuat));
    }
    rig.arm('right', pR, poleR, qR);

    // fingers
    const gripAmt = K(t, [[T_GRIP - 0.25, 0], [T_GRIP + 0.05, 1, 'o'], [15, 1]]);
    const lapAmt = 1 - wHang;
    rig.fingers('left', mixFingers(mixFingers(RELAX, FLAT, lapAmt * 0.7), PINCH, gripAmt));
    const joinAmt = 0;
    rig.fingers('right', mixFingers(mixFingers(mixFingers(RELAX, FLAT, lapAmt * 0.7), { thumb: [0.5, 0.4], index: 0.7, middle: 0.8, ring: 0.9, little: 0.95 }, wCh * 0.8), { thumb: [0.3, 0.2], index: 0.12, middle: 0.3, ring: 0.5, little: 0.6 }, pulse(t, 8.5, 10.6, 0.4)));

    // ---- face
    const face = {};
    face.BRW_Surprised = K(t, [[0.3, 0.0], [0.5, 0.2], [1.2, 0.0], [5.3, 0], [5.52, 0.75, 'o'], [6.4, 0.5], [7.3, 0.45], [7.8, 0.1], [13.8, 0.0], [14.05, 0.45, 'o'], [15, 0.35]]);
    face.EYE_Surprised = K(t, [[5.3, 0], [5.5, 0.7, 'o'], [6.3, 0.3], [7.6, 0.1], [13.8, 0.0], [14.05, 0.8, 'o'], [14.5, 0.45], [15, 0.35]]);
    face.BRW_Sorrow = K(t, [[1.2, 0.0], [1.8, 0.3], [4.9, 0.3], [5.3, 0.0], [9.5, 0], [10.4, 0.35], [11.4, 0.3], [13.9, 0.3], [14.3, 0.85], [15, 0.9]]);
    face.BRW_Angry = K(t, [[7.6, 0], [7.95, 0.3], [8.5, 0.45], [9.6, 0.5], [10.4, 0.15], [12.9, 0.1], [13.5, 0.4], [13.95, 0.4], [14.2, 0.0], [15, 0]]);   // puzzled furrow
    face.MTH_A = K(t, [[6.62, 0], [6.8, 0.62, 'o'], [7.05, 0.5], [7.3, 0.06], [13.85, 0.02], [14.15, 0.3, 'o'], [15, 0.2]]);
    face.MTH_Sorrow = K(t, [[1.3, 0], [1.8, 0.25], [4.9, 0.25], [5.3, 0], [14.0, 0], [14.5, 0.5], [15, 0.55]]);
    face.MTH_U = pulse(t, 1.28, 1.7, 0.15) * 0.4;                          // little sigh
    face.EYE_Sorrow = K(t, [[14.0, 0], [14.6, 0.35], [15, 0.4]]);
    const lids = K(t, [[1.2, 0], [1.6, 0.22], [4.15, 0.22], [4.25, 0.0], [4.6, 0.12], [4.98, 0], [7.9, 0], [8.4, 0.12], [9.6, 0.1], [10.3, 0], [12.9, 0], [13.3, 0.25], [13.8, 0.25], [13.95, 0], [15, 0]]);
    face.EYE_Close = clamp(lids + blink(t, [1.2, 2.6, 4.2, 5.0, 6.05, 7.45, 8.27, 9.57, 10.9, 11.52, 12.7, 13.84]));
    return { face, envPos, envQuat };
  }
  return { pose, headApprox, hipTrack };
}
