// 演员：一组连续的状态轨 → 任意时刻的姿态。没有跨帧状态，pose(t) 是纯函数。
import { Track, PathTrack } from './tracks.js';
import { basePose, solve, worldToHandLocal } from './puppet.js';
import { clamp, lerp, smooth, fbm1, noise1, hash, strSeed, wrapPi, sub, add, mul, norm, dot, DEG, TAU, ease } from './math.js';

// 手位预设：相对肩膀 [前, 上, 外] + 肘倾向
export const HAND = {
  hang: { loc: [0.03, -0.4, 0.05], pole: [-0.6, -0.2, 0.8] },
  behind: { loc: [-0.2, -0.3, -0.11], pole: [-1, 0.1, 0.7] },
  behindLow: { loc: [-0.19, -0.36, -0.08], pole: [-1, 0.1, 0.7] },
  hip: { loc: [0.0, -0.25, 0.07], pole: [-0.7, 0, 1] },
  pocket: { loc: [0.07, -0.32, 0.01], pole: [-0.8, -0.1, 0.6] },
  chest: { loc: [0.15, -0.1, -0.12], pole: [-0.2, -0.6, 0.8] },
  hold: { loc: [0.2, -0.2, -0.07], pole: [-0.3, -0.5, 0.8] },
  holdHigh: { loc: [0.2, -0.08, -0.08], pole: [-0.3, -0.6, 0.7] },
  offer: { loc: [0.37, -0.1, -0.03], pole: [-0.2, -0.8, 0.5] },
  mouth: { loc: [0.17, 0.11, -0.13], pole: [-0.1, -0.7, 0.7] },
  lap: { loc: [0.17, -0.3, -0.06], pole: [-0.5, -0.1, 0.9] },
  knee: { loc: [0.27, -0.34, 0.0], pole: [-0.5, 0.2, 0.9] },
  head: { loc: [0.03, 0.3, -0.03], pole: [-0.2, -0.3, 1] },
  neck: { loc: [-0.03, 0.14, -0.08], pole: [-0.5, -0.2, 1] },
  wave: { loc: [0.12, 0.27, 0.13], pole: [-0.3, -0.6, 0.8] },
  fold: { loc: [0.16, -0.16, -0.2], pole: [-0.2, -0.7, 0.7] },
};

// 情绪配方：脸 + 体态一起变（数值是相对中性的偏移）
export const EMO = {
  neutral: {},
  calm: { lid: 0.08, smile: 0.05 },
  wait: { lid: 0.15, smile: -0.08, bend: 0.05, browAng: 0.15 },
  happy: { smile: 0.85, squint: 0.4, brow: 0.2, chestUp: 0.01, blush: 0.3 },
  warm: { smile: 0.5, squint: 0.22, browAng: 0.25, lid: 0.12, blush: 0.25 },
  sad: { smile: -0.55, browAng: 0.85, lid: 0.3, lidTilt: 0.5, bend: 0.13, headPitch: 0.12, shrug: -0.25 },
  worry: { browAng: 0.65, brow: 0.25, smile: -0.28, shrug: 0.25, lid: 0.05 },
  guilty: { browAng: 0.55, lid: 0.38, lidTilt: 0.3, smile: -0.3, bend: 0.13, headPitch: 0.16, shrug: 0.5 },
  tense: { shrug: 0.6, brow: 0.1, wide: 0.2, smile: -0.2, mouthW: -0.2 },
  angry: { smile: -0.5, browAng: -1, brow: -0.45, lid: 0.2, squint: 0.2, shrug: 0.3, lean: 0.04 },
  surprise: { wide: 1, brow: 1, open: 0.45, mouthW: -0.35, lid: -0.1, lean: -0.05, shrug: 0.4 },
  curious: { brow: 0.45, browL: 0.35, wide: 0.25, smile: 0.05, lean: 0.03 },
  suspicious: { browAng: -0.45, brow: -0.1, browL: 0.5, squint: 0.35, lid: 0.2, smile: -0.2, mouthSkew: 0.6 },
  realize: { wide: 0.6, brow: 0.6, browAng: 0.35, open: 0.18, mouthW: -0.2 },
  hurt: { browAng: 0.9, brow: 0.1, lid: 0.15, lidTilt: 0.4, smile: -0.45, open: 0.08, bend: 0.06 },
  moved: { browAng: 0.75, brow: 0.2, smile: 0.35, squint: 0.2, lid: 0.15, blush: 0.4, wet: 0.8 },
  resigned: { browAng: 0.5, lid: 0.45, smile: -0.12, bend: 0.1, headPitch: 0.1, shrug: -0.3 },
};
export function emoMix(spec) { // 'sad' | {sad:.6, tense:.4} | 原始数值字典
  if (typeof spec === 'string') return { ...EMO[spec] };
  const o = {}; let raw = false;
  for (const k in spec) { if (!(k in EMO)) { raw = true; break; } }
  if (raw) return { ...spec };
  for (const k in spec) for (const c in EMO[k]) o[c] = (o[c] || 0) + EMO[k][c] * spec[k];
  return o;
}

const FACE_KEYS = ['lid', 'squint', 'wide', 'lidTilt', 'brow', 'browL', 'browR', 'browAng', 'browPinch', 'smile', 'open', 'mouthW', 'pucker', 'mouthSkew', 'teeth', 'blush', 'lidL', 'lidR', 'smileEye', 'wet'];

export class Actor {
  constructor(id, def, start = {}) {
    this.id = id; this.def = def; this.body = def.body; this.look = def.look; this.seed = strSeed(id) * 100;
    this.path = new PathTrack(start.x ?? 0, start.z ?? 0);
    const T = (v) => new Track(v);
    this.tr = {
      face: T(start.face ?? 0), sit: T(start.sit ?? 0),
      hipDy: T(0), hipFwd: T(0), hipSide: T(0), lean: T(0), bend: T(0), side: T(0), twist: T(0), shrugL: T(0), shrugR: T(0),
      headYaw: T(0), headPitch: T(0), headRoll: T(0),
      gazeE: T(null), gazeH: T(null), headW: T(0.7),
      handL: T(HAND.hang), handR: T(HAND.hang), gripL: T(0.3), gripR: T(0.3),
      emo: T(zeroFill({})), fx: T(zeroFill({})), energy: T(1), stepOff: T(null), on: T(start.on ?? 1),
    };
    this.seat = start.seat || null; // {h, depth}
    this.blinks = [];
    this.gait = { stride: 0.62 * this.body.scale, lift: 0.07, bob: 0.018, sway: 0.012, armSwing: 0.13, ...(def.gait || {}) };
  }

  // 粗略头部位置（不依赖注视，给别人当注视目标用，避免相互递归）
  approxHead(t) {
    const p = this.path.at(t); const sit = this.tr.sit.at(t); const b = this.body;
    const f = this.tr.face.at(t);
    const hipY = lerp(b.hipH, (this.seat ? this.seat.h : 0.37) , sit) + this.tr.hipDy.at(t);
    const back = sit * (this.seat ? this.seat.depth : 0.24);
    return [p.x - Math.sin(f) * back, hipY + b.spine1 + b.spine2 + b.neck + b.headR * 0.9, p.z - Math.cos(f) * back];
  }
  approxChest(t) { const h = this.approxHead(t); return [h[0], h[1] - this.body.headR * 1.5, h[2]]; }

  // 不含手臂世界目标与注视的"身体"姿态
  _bodyPose(t) {
    const tr = this.tr, b = this.body, g = this.gait; const P = basePose();
    const pa = this.path.at(t);
    P.x = pa.x; P.z = pa.z; P.face = tr.face.at(t);
    const emo = { ...tr.emo.at(t) }; const fx = tr.fx.at(t);
    for (const k in fx) emo[k] = (emo[k] || 0) + fx[k];
    const en = tr.energy.at(t);
    P.hipDy = tr.hipDy.at(t); P.hipFwd = tr.hipFwd.at(t); P.hipSide = tr.hipSide.at(t);
    P.lean = tr.lean.at(t) + (emo.lean || 0); P.bend = tr.bend.at(t) + (emo.bend || 0);
    P.side = tr.side.at(t); P.twist = tr.twist.at(t);
    P.shrugL = clamp(tr.shrugL.at(t) + (emo.shrug || 0), -1, 1.15); P.shrugR = clamp(tr.shrugR.at(t) + (emo.shrug || 0), -1, 1.15);
    P.chestUp = (emo.chestUp || 0);
    // 呼吸与极轻的重心漂移（"活着的保持"）
    const br = Math.sin((t / 3.7 + this.seed) * TAU);
    P.chestUp += 0.004 * br * en; P.shrugL += 0.05 * br * en; P.shrugR += 0.05 * br * en;
    P.side += 0.01 * fbm1(t * 0.23, this.seed) * en; P.hipSide += 0.006 * fbm1(t * 0.19, this.seed + 5) * en;
    P.lean += 0.008 * fbm1(t * 0.21, this.seed + 9) * en;

    // —— 行走 ——
    const sit = tr.sit.at(t);
    const D = pa.dist, Dtot = this.path.total(); const Lc = g.stride * 2; // 一个完整步态周期的路程
    const fr = { f: [Math.sin(P.face), 0, Math.cos(P.face)], r: [-Math.cos(P.face), 0, Math.sin(P.face)] };
    const walking = pa.moving ? clamp(pa.speed / 0.45) : 0;
    const footAt = (phi, sign) => {
      const c = D / Lc + phi; const n = Math.floor(c), u = c - n;
      const plant = (k) => clamp((k - phi + 0.7) * Lc, 0, Dtot);
      const swingEnd = 0.4;
      let d, lift = 0, heel = 0;
      if (u < swingEnd) { const w = u / swingEnd; const a = plant(n - 1), bb = plant(n); const e = smooth(w); d = lerp(a, bb, e); const mv = Math.min(1, Math.abs(bb - a) / (Lc * 0.5)); lift = Math.sin(Math.PI * w) * g.lift * mv; heel = Math.sin(Math.PI * Math.min(1, w * 1.6)) * 0.9 * mv; }
      else { d = plant(n); const w = (u - swingEnd) / (1 - swingEnd); heel = w > 0.75 && plant(n + 1) > plant(n) + 0.01 ? (w - 0.75) / 0.25 * 0.6 : 0; }
      const q = this.path.pointAt(d);
      // 横向站距沿路径法线；静止时用身体的右方向
      const nx = -q.dir[1], nz = q.dir[0]; // 路径左法线… 取与角色右方向一致的符号
      let rx = fr.r[0], rz = fr.r[2];
      if (walking > 0) { const sgn = (nx * fr.r[0] + nz * fr.r[2]) >= 0 ? 1 : -1; rx = lerp(fr.r[0], nx * sgn, walking); rz = lerp(fr.r[2], nz * sgn, walking); const l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l; }
      // 起步/收步：速度低时双脚收回到"站定"位置（身体正下方），带一点点抬脚
      const gx = q.x + rx * sign * b.stance, gz = q.z + rz * sign * b.stance;
      const sx = pa.x + fr.r[0] * sign * b.stance, sz = pa.z + fr.r[2] * sign * b.stance;
      const k = smooth(walking); const off = Math.hypot(gx - sx, gz - sz);
      const settleLift = Math.sin(Math.PI * k) * Math.min(0.035, off * 0.25);
      return { p: [lerp(sx, gx, k), lift * k + settleLift, lerp(sz, gz, k)], heel: heel * k, yaw: null };
    };
    let fL = null, fR = null;
    if (this.path.segs.length) {
      const a = footAt(0, -1), c = footAt(0.5, 1);
      fL = a; fR = c;
    }
    // 站定时的小跨步/重心：stepOff 轨给双脚的额外偏移（"半步"）
    if (fL) { P.footL = fL.p; P.footR = fR.p; P.heelL = fL.heel; P.heelR = fR.heel; }
    if (pa.moving) {
      const c = (D / Lc) * TAU;
      P.hipDy += -g.bob * (0.5 - 0.5 * Math.cos(c * 2)) * walking - 0.006 * walking;
      P.hipSide += Math.sin(c) * -g.sway * walking;
      P.lean += 0.05 * walking * (g.leanK ?? 1); P.twist += Math.sin(c) * 0.13 * walking;
      P._swing = Math.sin(c) * g.armSwing * walking; // 手臂前后摆（右手与左脚同相）
      // 走路方向与身体朝向不一致时，脚尖沿行进方向
      const yawDir = Math.atan2(pa.dir[0], pa.dir[1]);
      const fwd = Math.cos(wrapPi(yawDir - P.face)) >= 0 ? yawDir : yawDir + Math.PI;
      P.footYawL = P.footYawR = lerp(P.face, P.face + wrapPi(fwd - P.face), 0.7);
    }
    // —— 坐 ——
    if (sit > 0.001) {
      const seat = this.seat || { h: 0.37, depth: 0.24 };
      P.hipDy += (seat.h - b.hipH) * sit; P.hipFwd += -seat.depth * smooth(sit);
      P.kneeOut = 0.12 + 0.1 * sit;
    }
    P._emo = emo; P._sit = sit; P._walking = walking;
    return P;
  }

  pose(t, world) {
    const tr = this.tr, b = this.body;
    const P = this._bodyPose(t); const emo = P._emo;
    // 预解一次骨架，拿到胸腔坐标系
    let sk = solve(b, P);
    // —— 注视：眼睛先到，头后到 ——
    const toLocalDir = (w, skel) => { // 世界点 → 相对胸腔的 yaw / pitch
      const d = sub(w, skel.head); const cf = skel.chestFr;
      const x = dot(d, mul(cf.r, -1)), y = d[1], z = dot(d, cf.f);
      return [Math.atan2(x, z), Math.atan2(y, Math.hypot(x, z))];
    };
    const ahead = () => add(sk.head, mul(sk.chestFr.f, 3));
    const gz = (track) => { const v = track.at(t, (v) => (v == null ? ahead() : (typeof v === 'function' ? v(t) : v))); return v; };
    const tgtE = gz(tr.gazeE), tgtH = gz(tr.gazeH);
    let [yawE, pitE] = toLocalDir(tgtE, sk), [yawH, pitH] = toLocalDir(tgtH, sk);
    yawE = clamp(yawE, -2.2, 2.2); yawH = clamp(yawH, -2.2, 2.2);
    const hw = tr.headW.at(t);
    let headYaw = clamp(yawH * hw, -1.25, 1.25) + tr.headYaw.at(t);
    let headPitch = clamp(-pitH * hw * 0.7, -0.4, 0.4) + tr.headPitch.at(t) + (emo.headPitch || 0);
    headPitch = clamp(headPitch, -0.45, 0.5);
    // 借位：头的世界朝向尽量不背离观众超过 maxCam（剩余角度交给眼睛）
    { const maxCam = this.maxHeadCam ?? 54 * DEG; const base = P.face + P.twist; const wy = wrapPi(base + headYaw);
      const want = clamp(wy, -maxCam, maxCam); const ny = wrapPi(want - base);
      if (Math.abs(ny) <= 1.35) headYaw = ny; }
    // 头的细微漂移
    headYaw += 0.02 * fbm1(t * 0.3, this.seed + 20); headPitch += 0.012 * fbm1(t * 0.27, this.seed + 30);
    P.headYaw = headYaw; P.headPitch = headPitch; P.headRoll = tr.headRoll.at(t) + (emo.headRoll || 0);
    // 眼睛补足剩余角度
    const gx = clamp((yawE - headYaw) / (36 * DEG), -1, 1), gy = clamp((-pitE - (headPitch - (emo.headPitch || 0) * 0.3)) / (28 * DEG), -1, 1);

    // —— 手 ——
    const handVal = (side) => tr['hand' + side].at(t, (v) => {
      if (typeof v === 'function') v = v(t);
      if (v.world) { const w = typeof v.world === 'function' ? v.world(t) : v.world; const l = worldToHandLocal(b, sk, side, w); return [...l, ...(v.pole || [-0.2, -0.8, 0.5])]; }
      return [...v.loc, ...(v.pole || HAND.hang.pole)];
    });
    const hL = handVal('L'), hR = handVal('R');
    const sw = P._swing || 0; const sitK = P._sit;
    // 垂手时才摆臂（手离"垂手位"越远，摆动越小）
    const hangK = (h) => clamp(1 - Math.hypot(h[0] - 0.03, h[1] + 0.4, h[2] - 0.05) / 0.12);
    P.handL = [hL[0] - sw * hangK(hL), hL[1] + Math.abs(sw) * 0.15 * hangK(hL), hL[2]]; P.poleL = hL.slice(3);
    P.handR = [hR[0] + sw * hangK(hR), hR[1] + Math.abs(sw) * 0.15 * hangK(hR), hR[2]]; P.poleR = hR.slice(3);
    // 坐着且垂手 → 手自然放在腿上
    if (sitK > 0.01) { const lap = HAND.lap.loc; for (const s of ['L', 'R']) { const h = P['hand' + s]; const k = hangK(s === 'L' ? hL : hR) * smooth(sitK); P['hand' + s] = [lerp(h[0], lap[0], k), lerp(h[1], lap[1], k), lerp(h[2], lap[2], k)]; } }
    sk = solve(b, P);

    // —— 脸 ——
    const face = { gaze: [gx, gy] };
    for (const k of FACE_KEYS) face[k] = emo[k] || 0;
    face.lid = 0.1 + face.lid; face.smile += 0.04;
    // 眨眼：规律眨眼 + 剧本指定的眨眼
    let bl = 0; const period = 3.4;
    const n = Math.floor(t / period + this.seed);
    for (const k of [n - 1, n]) { const tb = (k - this.seed + 0.25 + 0.6 * hash(k * 7.7 + this.seed)) * period; bl = Math.max(bl, blinkPulse(t - tb)); }
    for (const tb of this.blinks) bl = Math.max(bl, blinkPulse(t - tb));
    face.lid = clamp(face.lid + bl * (1 - face.lid));
    face.lookDown = clamp(gy);
    // 向下看时上眼睑自然下垂
    face.lid = clamp(face.lid + Math.max(0, gy) * 0.22);
    return { P, sk, face, emo, on: tr.on.at(t) };
  }

  // ====== 编排用的小工具（把动作写进轨道）======
  gazeAt(t, target, o = {}) { // target: (t)=>[x,y,z] | [x,y,z] | null(正前方)
    const dE = o.eyeDur ?? 0.16, hd = o.headDelay ?? 0.1, dH = o.headDur ?? 0.55;
    this.tr.gazeE.to(t, t + dE, target, 'out');
    this.tr.gazeH.to(t + hd, t + hd + dH, target, o.ease || 'inOut');
    if (o.headW != null) this.tr.headW.to(t + hd, t + hd + dH, o.headW);
    if (o.blink !== false) this.blinks.push(t + 0.02);
    return this;
  }
  glance(t, target, back, hold = 0.5, o = {}) { // 只动眼睛的一瞥，然后回到 back
    this.tr.gazeE.to(t, t + 0.12, target, 'out'); this.tr.gazeE.to(t + 0.12 + hold, t + 0.28 + hold, back, 'out'); return this;
  }
  emote(t, spec, dur = 0.6, e = 'inOut') { this.tr.emo.to(t, t + dur, zeroFill(emoMix(spec)), e); return this; }
  fxPulse(t, spec, up = 0.15, hold = 0.3, down = 0.4) { const z = {}; for (const k in spec) z[k] = 0; this.tr.fx.to(t, t + up, zeroFill(spec), 'out'); this.tr.fx.to(t + up + hold, t + up + hold + down, zeroFill({}), 'inOut'); return this; }
  hand(side, t, dur, goal, o = {}) { // goal: 预设名 | {loc,pole} | {world}
    const g = typeof goal === 'string' ? HAND[goal] : goal;
    this.tr['hand' + side].to(t, t + dur, g, o.ease || 'inOut', o.arc ? { arc: [...o.arc, 0, 0, 0] } : undefined);
    if (o.grip != null) this.tr['grip' + side].to(t, t + dur, o.grip);
    return this;
  }
  key(name, t0, t1, v, e) { this.tr[name].to(t0, t1, v, e); return this; }
  walkTo(t, to, o = {}) {
    const [x0, z0] = this.path.posEnd(); const dx = to[0] - x0, dz = to[1] - z0; const d = Math.hypot(dx, dz);
    const speed = o.speed ?? 0.95; const t1 = this.path.walk(t, to, speed, o);
    const yaw = Math.atan2(dx, dz);
    if (!o.keepFace && d > 0.25) { const cur = this.tr.face.last().v; const tgt = cur + wrapPi(yaw - cur); this.tr.face.to(t - 0.05, t + Math.min(0.5, 0.25 + Math.abs(wrapPi(yaw - cur)) * 0.25), tgt, 'inOut'); }
    if (o.endFace != null) { const cur = this.tr.face.last().v; const tgt = cur + wrapPi(o.endFace - cur); this.tr.face.to(t1 - 0.45, t1 + 0.15, tgt, 'inOut'); }
    return t1;
  }
  turn(t, face, dur = 0.5) { const cur = this.tr.face.last().v; this.tr.face.to(t, t + dur, cur + wrapPi(face - cur), 'inOut'); return t + dur; }
  // 起立：前倾蓄力 → 起身 → 站直落定
  standUp(t, o = {}) {
    const d = o.dur ?? 1.0; const tr = this.tr;
    tr.lean.to(t, t + d * 0.38, 0.42, 'inOut'); tr.bend.to(t, t + d * 0.38, 0.1, 'inOut');
    tr.sit.to(t + d * 0.28, t + d * 0.85, 0, 'inOut');
    tr.lean.to(t + d * 0.5, t + d * 1.05, 0, 'inOut'); tr.bend.to(t + d * 0.5, t + d, 0, 'inOut');
    tr.hipDy.pulse(t + d * 0.8, t + d * 0.95, t + d * 1.25, 0.012, 0);
    return t + d;
  }
  sitDown(t, o = {}) {
    const d = o.dur ?? 1.1; const tr = this.tr;
    tr.lean.to(t, t + d * 0.45, 0.4, 'inOut'); tr.sit.to(t + d * 0.1, t + d * 0.75, 1, 'inOut');
    tr.lean.to(t + d * 0.6, t + d * 1.1, o.lean ?? 0.02, 'inOut');
    tr.hipDy.pulse(t + d * 0.7, t + d * 0.82, t + d * 1.2, -0.015, 0);
    return t + d;
  }
}

function blinkPulse(dt) { if (dt < 0 || dt > 0.26) return 0; if (dt < 0.07) return smooth(dt / 0.07); if (dt < 0.11) return 1; return 1 - smooth((dt - 0.11) / 0.15); }
const ALLK = ['lean', 'bend', 'shrug', 'chestUp', 'headPitch', 'headRoll', ...FACE_KEYS];
function zeroFill(o) { const z = {}; for (const k of ALLK) z[k] = o[k] || 0; for (const k in o) z[k] = o[k]; return z; }
