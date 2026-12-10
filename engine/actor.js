// 演员：一组连续的状态轨 → 任意时刻的姿态。没有跨帧状态，pose(t) 是纯函数。
import { Track, PathTrack } from './tracks.js';
import { basePose, solve, worldToHandLocal } from './puppet.js';
import { resolvePersona } from './persona.js';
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
  chin: { loc: [0.16, 0.07, -0.13], pole: [-0.1, -0.8, 0.6] },
  cheek: { loc: [0.13, 0.13, -0.02], pole: [-0.1, -0.7, 0.8] },
  eye: { loc: [0.17, 0.2, -0.1], pole: [-0.1, -0.7, 0.8] },
  brow: { loc: [0.17, 0.26, -0.1], pole: [-0.1, -0.5, 0.9] },
  nape: { loc: [-0.06, 0.2, -0.06], pole: [-0.4, 0.1, 1] },
  belly: { loc: [0.16, -0.24, -0.11], pole: [-0.4, -0.3, 0.9] },
  clasp: { loc: [0.13, -0.35, -0.11], pole: [-0.5, -0.2, 0.9] },
  foldL: { loc: [0.17, -0.19, -0.2], pole: [-0.2, -0.7, 0.7] }, // 抱臂时压在下面的那只手
  elbow: { loc: [0.1, -0.27, -0.21], pole: [-0.4, -0.4, 0.8] },  // 一只手横过身前握住另一条胳膊
  back: { loc: [-0.11, -0.34, -0.1], pole: [-0.9, 0.1, 0.8] }, // 背着手（贴着后腰；behind 是把东西藏在身后，伸得更远）
  heart: { loc: [0.15, -0.07, -0.19], pole: [-0.2, -0.6, 0.8] },
  up: { loc: [0.1, 0.42, 0.1], pole: [-0.3, -0.3, 0.9] },
  out: { loc: [0.1, -0.12, 0.3], pole: [-0.5, -0.5, 0.5] },
  stop: { loc: [0.33, 0.02, 0.0], pole: [-0.2, -0.8, 0.5] },
  point: { loc: [0.38, 0.0, 0.02], pole: [-0.2, -0.8, 0.5] },
  umbrella: { loc: [0.17, -0.06, 0.03], pole: [-0.3, -0.8, 0.4] },
  carry: { loc: [0.04, -0.4, 0.06], pole: [-0.6, -0.2, 0.8] },
  tray: { loc: [0.24, -0.17, -0.02], pole: [-0.4, -0.6, 0.6] },
  table: { loc: [0.26, -0.2, -0.02], pole: [-0.4, -0.3, 0.9] },
  fist: { loc: [0.08, -0.36, 0.09], pole: [-0.6, -0.2, 0.8] },
};
// 步态预设（相对角色基础步态的修饰）
export const GAITS = {
  normal: {},
  slow: { strideK: 0.82, lift: 0.05, armSwing: 0.09 },
  old: { strideK: 0.8, lift: 0.045, bob: 0.02, sway: 0.02, armSwing: 0.08, leanK: 1.6 },
  heavy: { strideK: 0.78, lift: 0.04, bob: 0.024, sway: 0.016, armSwing: 0.05, leanK: 2.2 },
  light: { strideK: 1.0, lift: 0.09, bob: 0.03, sway: 0.008, armSwing: 0.17, leanK: 0.6 },
  brisk: { strideK: 1.12, lift: 0.08, bob: 0.022, armSwing: 0.2, leanK: 1.5 },
  sneak: { strideK: 0.7, lift: 0.1, bob: 0.035, sway: 0.006, armSwing: 0.02, leanK: 2.6, crouch: 0.05 },
  run: { strideK: 1.5, lift: 0.14, bob: 0.04, sway: 0.006, armSwing: 0.26, leanK: 3.4, run: 1 },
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
  fear: { wide: 0.8, brow: 0.5, browAng: 0.7, open: 0.15, shrug: 0.7, lean: -0.05, mouthW: -0.2 },
  nervous: { browAng: 0.4, wide: 0.15, smile: -0.1, shrug: 0.55, mouthW: -0.15 },
  shy: { smile: 0.3, browAng: 0.4, lid: 0.3, blush: 0.9, headPitch: 0.12, shrug: 0.35 },
  embarrassed: { smile: 0.25, browAng: 0.6, squint: 0.2, blush: 1, shrug: 0.5, mouthSkew: 0.4 },
  proud: { smile: 0.45, lid: 0.3, brow: 0.25, chestUp: 0.015, lean: -0.04, headPitch: -0.08 },
  smug: { smile: 0.5, lid: 0.4, browL: 0.5, mouthSkew: 0.7, headPitch: -0.05 },
  playful: { smile: 0.6, browL: 0.4, squint: 0.2, headRoll: 0.08 },
  bored: { lid: 0.5, smile: -0.15, bend: 0.08, brow: -0.1 },
  tired: { lid: 0.55, smile: -0.1, bend: 0.14, shrug: -0.4, headPitch: 0.1 },
  determined: { browAng: -0.6, brow: -0.2, smile: 0.05, mouthW: 0.1, lid: 0.1, chestUp: 0.01 },
  stern: { browAng: -0.45, lid: 0.3, smile: -0.3 },
  confused: { browL: 0.6, browAng: 0.3, mouthSkew: 0.5, headRoll: 0.1, squint: 0.1 },
  disgust: { browAng: -0.5, squint: 0.45, smile: -0.5, mouthSkew: 0.6, lean: -0.04 },
  relief: { browAng: 0.5, lid: 0.35, smile: 0.4, shrug: -0.4, bend: 0.04 },
  love: { smile: 0.6, lid: 0.3, browAng: 0.3, blush: 0.8, squint: 0.2, headRoll: 0.06 },
  cold: { shrug: 0.7, squint: 0.1, bend: 0.05, smile: -0.1 },
  pleading: { browAng: 1, brow: 0.3, wide: 0.3, smile: -0.2, lean: 0.05 },
};
const EMO_ALIAS = { joy: 'happy', glad: 'happy', shock: 'surprise', shocked: 'surprise', afraid: 'fear', scared: 'fear', anxious: 'nervous', worried: 'worry', sorrow: 'sad', mad: 'angry', touched: 'moved', tender: 'warm', gentle: 'warm', doubt: 'suspicious', wary: 'suspicious', awkward: 'embarrassed', ashamed: 'guilty', calm_down: 'calm', relieved: 'relief', puzzled: 'confused', serious: 'stern', smile: 'warm', waiting: 'wait', hesitant: 'nervous', firm: 'determined' };
export function emoName(k) { return k in EMO ? k : EMO_ALIAS[k] || null; }
export function emoMix(spec) { // 'sad' | {sad:.6, tense:.4} | 原始数值字典
  if (typeof spec === 'string') return { ...EMO[emoName(spec) || 'neutral'] };
  const o = {}; let raw = false;
  for (const k in spec) { if (!emoName(k)) { raw = true; break; } }
  if (raw) return { ...spec };
  for (const k in spec) { const e = EMO[emoName(k)]; for (const c in e) o[c] = (o[c] || 0) + e[c] * spec[k]; }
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
      hipDy: T(0), crouchDy: T(0), hipFwd: T(0), hipSide: T(0), lean: T(0), bend: T(0), side: T(0), twist: T(0), shrugL: T(0), shrugR: T(0),
      headYaw: T(0), headPitch: T(0), headRoll: T(0), y: T(0),
      gazeE: T(null), gazeH: T(null), headW: T(0.7),
      handL: T(HAND.hang), handR: T(HAND.hang), gripL: T(0.3), gripR: T(0.3),
      emo: T(zeroFill({})), fx: T(zeroFill({})), mouth: T({ open: 0, mouthW: 0, pucker: 0 }), energy: T(1), on: T(start.on ?? 1),
    };
    this.seat = start.seat || null; // {h, depth}
    this.blinks = []; this.puffs = []; // 眨眼时刻；呼气/说话的哈气时刻 [{t,k}]
    this.shapes = { L: [], R: [] };    // 手型的阶跃轨 [{t, v}]
    this._cacheOn = false; this._cache = new Map();
    this.per = start.per || resolvePersona(null); // 个性参数（engine/persona.js）；默认是中性值
    this.gait = { stride: 0.62 * this.body.scale, lift: 0.07, bob: 0.018, sway: 0.012, armSwing: 0.13, leanK: 1, ...(def.gait || {}) };
  }

  // 粗略头部位置（不依赖注视，给别人当注视目标用，避免相互递归）
  approxHead(t) {
    const p = this.path.at(t); const sit = this.tr.sit.at(t); const b = this.body;
    const f = this.tr.face.at(t);
    const hipY = lerp(b.hipH, (this.seat ? this.seat.h : 0.37) , sit) + this.tr.hipDy.at(t) + this.tr.crouchDy.at(t);
    const back = sit * (this.seat ? this.seat.depth : 0.24);
    return [p.x - Math.sin(f) * back, hipY + b.spine1 + b.spine2 + b.neck + b.headR * 0.9, p.z - Math.cos(f) * back];
  }
  approxChest(t) { const h = this.approxHead(t); return [h[0], h[1] - this.body.headR * 1.5, h[2]]; }

  // 不含手臂世界目标与注视的"身体"姿态
  _bodyPose(t) {
    const tr = this.tr, b = this.body, g = this.gait, per = this.per; const P = basePose(); const stance = b.stance * per.stance;
    const pa = this.path.at(t);
    P.x = pa.x; P.z = pa.z; P.face = tr.face.at(t);
    const emo = { ...tr.emo.at(t) }; const fx = tr.fx.at(t);
    for (const k in fx) emo[k] = (emo[k] || 0) + fx[k];
    { const m = tr.mouth.at(t); emo.open = (emo.open || 0) + m.open; emo.mouthW = (emo.mouthW || 0) + m.mouthW; emo.pucker = (emo.pucker || 0) + m.pucker; if (m.open > 0.05) emo.smile = (emo.smile || 0) * (1 - 0.35 * clamp(m.open * 2)); }
    const en = tr.energy.at(t);
    P.hipDy = tr.hipDy.at(t) + tr.crouchDy.at(t); /* crouchDy：蹲/躲的深度单独一条轨，其它动作的 hipDy 小脉冲叠加在它上面 */ P.hipFwd = tr.hipFwd.at(t); P.hipSide = tr.hipSide.at(t);
    P.lean = tr.lean.at(t) + (emo.lean || 0); P.bend = tr.bend.at(t) + (emo.bend || 0);
    P.side = tr.side.at(t); P.twist = tr.twist.at(t);
    P.shrugL = clamp(tr.shrugL.at(t) + (emo.shrug || 0), -1, 1.15); P.shrugR = clamp(tr.shrugR.at(t) + (emo.shrug || 0), -1, 1.15);
    P.chestUp = (emo.chestUp || 0);
    // 呼吸与极轻的重心漂移（"活着的保持"）
    const br = Math.sin((t / 3.7 + this.seed) * TAU) * per.breath, fg = per.fidget;
    P.chestUp += 0.004 * br * en; P.shrugL += 0.05 * br * en; P.shrugR += 0.05 * br * en;
    P.side += 0.01 * fbm1(t * 0.23, this.seed) * en * fg; P.hipSide += 0.006 * fbm1(t * 0.19, this.seed + 5) * en * fg;
    P.lean += 0.008 * fbm1(t * 0.21, this.seed + 9) * en * fg;

    // —— 行走 ——
    const sit = tr.sit.at(t);
    // 个性体态：站姿上的常量偏移（坐下时前倾类减半、屈膝与送胯取消）
    { const k = 1 - 0.5 * sit, ks = 1 - sit; P.bend += per.bend * k; P.lean += per.lean * k; P.shrugL = clamp(P.shrugL + per.shrug, -1, 1.15); P.shrugR = clamp(P.shrugR + per.shrug, -1, 1.15); P.chestUp += per.chestUp; P.hipDy -= per.knee * ks; P.hipFwd += per.hipFwd * ks; }
    const seg = pa.seg; const gm = seg ? { ...g, ...(GAITS[seg.gait] || {}) } : g;
    const Lc = g.stride * 2 * (gm.strideK ?? 1); // 一个完整步态周期的路程
    const fr = { f: [Math.sin(P.face), 0, Math.cos(P.face)], r: [-Math.cos(P.face), 0, Math.sin(P.face)] };
    const walking = pa.moving ? clamp(pa.speed / 0.45) : 0;
    const D = seg ? pa.dist - seg.c0 : 0, Dseg = seg ? seg.cd : 0; // 相位按整条折线（chain）算，拐弯不重起
    const footAt = (phi, sign) => {
      if (!seg) return { p: [pa.x + fr.r[0] * sign * stance, 0, pa.z + fr.r[2] * sign * stance], heel: 0 };
      // "站定"的脚位钉在这趟路的起点 / 终点（世界坐标），而不是跟着身体滑：起步时脚留在原地，收步时脚先到位
      const A0 = this.path.pointAt(seg.c0), A1 = this.path.pointAt(seg.c0 + Dseg), aw = smooth(clamp((D / (Dseg || 1) - 0.35) / 0.3));
      const sx = lerp(A0.x, A1.x, aw) + fr.r[0] * sign * stance, sz = lerp(A0.z, A1.z, aw) + fr.r[2] * sign * stance;
      const c = D / Lc + phi; const n = Math.floor(c), u = c - n;
      const plant = (k) => clamp((k - phi + 0.7) * Lc, 0, Dseg);
      const swingEnd = gm.run ? 0.55 : 0.4;
      let d, lift = 0, heel = 0;
      if (u < swingEnd) { const w = u / swingEnd; const a = plant(n - 1), bb = plant(n); const e = smooth(w); d = lerp(a, bb, e); const mv = Math.min(1, Math.abs(bb - a) / (Lc * 0.5)); lift = Math.sin(Math.PI * w) * gm.lift * mv; heel = Math.sin(Math.PI * Math.min(1, w * 1.6)) * 0.9 * mv; }
      else { d = plant(n); const w = (u - swingEnd) / (1 - swingEnd); heel = w > 0.75 && plant(n + 1) > plant(n) + 0.01 ? (w - 0.75) / 0.25 * 0.6 : 0; }
      const q = this.path.pointAt(seg.c0 + d);
      const dirx = q.dir[0], dirz = q.dir[1]; const nx = -dirz, nz = dirx; // 用落脚点所在那一段的方向（拐弯时已落地的脚不跟着身体转）
      let rx = fr.r[0], rz = fr.r[2];
      // 面朝行进方向走：左右脚固定在路线两侧（急拐弯身体转过 90° 也不换边）。保持朝向的小步（侧移、后退、边走边转身）：脚跟着身体的左右，不看路线
      if (!q.kf) { rx = lerp(fr.r[0], nx, walking); rz = lerp(fr.r[2], nz, walking); const l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l; }
      // 起步/收步：速度低时双脚收回到"站定"位置（身体正下方），带一点点抬脚
      const gx = q.x + rx * sign * stance, gz = q.z + rz * sign * stance;
      const kd = gm.run ? clamp(Math.min(D, Dseg - D) / (0.22 * Lc)) : 1; // 跑：起步太猛，光看速度会让脚一帧之内跳到步态位置，再按已跑出的路程限一道
      const k = smooth(Math.min(walking, kd)); const off = Math.hypot(gx - sx, gz - sz);
      const settleLift = Math.sin(Math.PI * k) * Math.min(0.035, off * 0.25);
      return { p: [lerp(sx, gx, k), lift * k + settleLift, lerp(sz, gz, k)], heel: heel * k };
    };
    const fL = footAt(0, -1), fR = footAt(0.5, 1);
    // 原地转身：按转过的角度交替抬脚换步（每 ~38° 一步）
    if (!pa.moving && sit < 0.5) {
      const rate = (tr.face.at(t + 0.04) - tr.face.at(t - 0.04)) / 0.08; const k = clamp((Math.abs(rate) - 0.25) / 0.9);
      if (k > 0) { const ph = P.face / (38 * DEG); const n = Math.floor(ph), u = ph - n; const up = Math.sin(Math.PI * u) * 0.04 * k * b.scale; const ft = ((n % 2) + 2) % 2 === 0 ? fL : fR; ft.p[1] += up; ft.heel = Math.max(ft.heel, 0.5 * Math.sin(Math.PI * u) * k); P.hipDy -= 0.006 * k; }
    }
    const jy = tr.y.at(t); if (jy) { P.y = jy; fL.p[1] += jy; fR.p[1] += jy; fL.heel = Math.max(fL.heel, clamp(jy * 12)); fR.heel = Math.max(fR.heel, clamp(jy * 12)); }
    P.footL = fL.p; P.footR = fR.p; P.heelL = fL.heel; P.heelR = fR.heel;
    if (pa.moving) {
      const c = (D / Lc) * TAU;
      P.hipDy += -gm.bob * (0.5 - 0.5 * Math.cos(c * 2)) * walking - (0.006 + (gm.crouch || 0)) * walking;
      P.hipSide += Math.sin(c) * -gm.sway * walking;
      P.lean += 0.05 * walking * (gm.leanK ?? 1); P.twist += Math.sin(c) * 0.13 * walking;
      P._swing = Math.sin(c) * gm.armSwing * walking; // 手臂前后摆（右手与左脚同相）
      P._run = (gm.run || 0) * walking;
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

  // 身体 + 双手（不含注视）。别人"看我的手/够我的手"时用它，避免注视之间相互递归。
  _reach(t) {
    if (this._cacheOn && this._cache.has(t)) return this._cache.get(t);
    const tr = this.tr, b = this.body; const P = this._bodyPose(t);
    let sk = solve(b, P);
    const handVal = (side) => tr['hand' + side].at(t, (v) => {
      if (typeof v === 'function') v = v(t);
      if (v.world) { const w = typeof v.world === 'function' ? v.world(t) : v.world; const l = worldToHandLocal(b, sk, side, w); return [...l, ...(v.pole || [-0.2, -0.8, 0.5])]; }
      return [...v.loc, ...(v.pole || HAND.hang.pole)];
    });
    const hL = handVal('L'), hR = handVal('R');
    const sw = P._swing || 0; const sitK = P._sit;
    // 垂手时才摆臂（手离"垂手位"越远，摆动越小）
    const hangK = (h) => clamp(1 - Math.hypot(h[0] - 0.03, h[1] + 0.4, h[2] - 0.05) / 0.12);
    const run = P._run || 0; // 跑：屈肘
    P.handL = [hL[0] - sw * hangK(hL) + 0.1 * run * hangK(hL), hL[1] + (Math.abs(sw) * 0.15 + 0.16 * run) * hangK(hL), hL[2]]; P.poleL = hL.slice(3);
    P.handR = [hR[0] + sw * hangK(hR) + 0.1 * run * hangK(hR), hR[1] + (Math.abs(sw) * 0.15 + 0.16 * run) * hangK(hR), hR[2]]; P.poleR = hR.slice(3);
    // 坐着且垂手 → 手自然放在腿上
    if (sitK > 0.01) { const lap = HAND.lap.loc; for (const s of ['L', 'R']) { const h = P['hand' + s]; const k = hangK(s === 'L' ? hL : hR) * smooth(sitK); P['hand' + s] = [lerp(h[0], lap[0], k), lerp(h[1], lap[1], k), lerp(h[2], lap[2], k)]; } }
    sk = solve(b, P);
    const r = { P, sk };
    if (this._cacheOn) { if (this._cache.size > 64) this._cache.clear(); this._cache.set(t, r); }
    return r;
  }
  // 手的世界坐标。别人的手可以以它为目标（接东西、牵手），所以可能互相引用：嵌套太深就退回"胸前"这个近似点，不让求值打转
  handPos(side, t) {
    if ((this._hpDepth || 0) >= 3) { const c = this.approxChest(t); return [c[0], c[1] - 0.05, c[2] + 0.12]; }
    this._hpDepth = (this._hpDepth || 0) + 1;
    try { const { sk } = this._reach(t); return side === 'R' ? sk.armR.wr : sk.armL.wr; } finally { this._hpDepth--; }
  }
  // 只解一只手（自己的另一只手要去够它时用，避免两只手互相依赖）
  handSolo(side, t) {
    const b = this.body; const P = this._bodyPose(t); const sk0 = solve(b, P);
    const h = this.tr['hand' + side].at(t, (v) => { if (typeof v === 'function') v = v(t); if (v.world) { const w = typeof v.world === 'function' ? v.world(t) : v.world; return [...worldToHandLocal(b, sk0, side, w), ...(v.pole || [-0.2, -0.8, 0.5])]; } return [...v.loc, ...(v.pole || HAND.hang.pole)]; });
    P['hand' + side] = h.slice(0, 3); P['pole' + side] = h.slice(3); const sk = solve(b, P); return side === 'R' ? sk.armR.wr : sk.armL.wr;
  }
  jointPos(name, t) { const { sk } = this._reach(t); return name.split('.').reduce((o, k) => o[k], sk); }
  freeze() { this._cacheOn = true; this._cache = new Map(); return this; }

  pose(t) {
    const tr = this.tr, b = this.body;
    const r0 = this._reach(t); const P = { ...r0.P }; const emo = P._emo;
    let sk = r0.sk;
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
    // 目标转到正后方时没法"看"：越接近正后方越回正，避免 ±180° 处左右翻转
    const behindK = (y) => { const k = Math.abs(y); return k < 2.2 ? 1 : smooth(clamp((Math.PI - k) / (Math.PI - 2.2))); };
    yawE = clamp(yawE, -2.2, 2.2) * behindK(yawE); yawH = clamp(yawH, -2.2, 2.2) * behindK(yawH);
    const hw = tr.headW.at(t);
    let headYaw = clamp(yawH * hw, -1.25, 1.25) + tr.headYaw.at(t);
    const per = this.per;
    let headPitch = clamp(-pitH * hw * 0.7, -0.4, 0.4) + tr.headPitch.at(t) + (emo.headPitch || 0) + per.headPitch;
    headPitch = clamp(headPitch, -0.45, this.def.look && this.def.look.cap ? 0.3 : 0.4); // 低头有上限：再低就只剩头顶（戴帽子的更早被帽檐挡住）
    // 借位：头的世界朝向尽量不背离观众超过 maxCam（剩余角度交给眼睛）
    { const maxCam = this.maxHeadCam ?? 54 * DEG; const base = P.face + P.twist; const wy = wrapPi(base + headYaw);
      const want = clamp(wy, -maxCam, maxCam); const ny = wrapPi(want - base);
      if (Math.abs(ny) <= 1.35) headYaw = ny; }
    // 头的细微漂移
    headYaw += 0.02 * fbm1(t * 0.3, this.seed + 20) * per.fidget; headPitch += 0.012 * fbm1(t * 0.27, this.seed + 30) * per.fidget;
    P.headYaw = headYaw; P.headPitch = headPitch; P.headRoll = tr.headRoll.at(t) + (emo.headRoll || 0) + per.headRoll;
    // 眼睛补足剩余角度
    const gx = clamp((yawE - headYaw) / (36 * DEG), -1, 1), gy = clamp((-pitE - (headPitch - (emo.headPitch || 0) * 0.3)) / (28 * DEG), -1, 1);
    sk = solve(b, P);

    // —— 脸 ——
    const face = { gaze: [gx, gy] };
    for (const k of FACE_KEYS) face[k] = emo[k] || 0;
    face.lid = 0.1 + face.lid; face.smile += 0.04;
    // 眨眼：规律眨眼 + 剧本指定的眨眼
    let bl = 0; const period = per.blink;
    const n = Math.floor(t / period + this.seed);
    for (const k of [n - 1, n]) { const tb = (k - this.seed + 0.25 + 0.6 * hash(k * 7.7 + this.seed)) * period; bl = Math.max(bl, blinkPulse(t - tb)); }
    for (const tb of this.blinks) bl = Math.max(bl, blinkPulse(t - tb));
    face.lid = clamp(face.lid + bl * (1 - face.lid));
    face.lookDown = clamp(gy);
    // 向下看时上眼睑自然下垂
    face.lid = clamp(face.lid + Math.max(0, gy) * 0.22);
    return { P, sk, face, emo, on: tr.on.at(t), shapeL: this.shapeAt('L', t), shapeR: this.shapeAt('R', t), gripL: tr.gripL.at(t), gripR: tr.gripR.at(t) };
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
  pulse(name, t0, tPeak, t1, v, base = 0, e1 = 'out', e2 = 'inOut') { this.tr[name].pulse(t0, tPeak, t1, v, base, e1, e2); return this; }
  shape(side, t, v) { const a = this.shapes[side]; a.push({ t, v }); a.sort((x, y) => x.t - y.t); return this; }
  shapeAt(side, t) { let v = 'relaxed'; for (const k of this.shapes[side]) { if (k.t <= t) v = k.v; else break; } return v; }
  puff(t, k = 1) { this.puffs.push({ t, k }); return this; }
  walkTo(t, to, o = {}) {
    const [x0, z0] = this.path.posEnd(); const dx = to[0] - x0, dz = to[1] - z0; const d = Math.hypot(dx, dz);
    const speed = o.speed ?? 0.95;
    if (o.via && o.via.length) { // 绕行：经过拐点连续走，每到一个拐点身体转向下一段
      const r = this.path.walkVia(t, [...o.via, to], speed, o);
      r.segs.forEach((sg, i) => { const yaw = Math.atan2(sg.dx, sg.dz); const cur = this.tr.face.last().v; const tgt = cur + wrapPi(yaw - cur); const lead = i ? 0.28 : 0.05; this.tr.face.to(sg.t0 - lead, sg.t0 + (i ? 0.3 : Math.min(0.78, 0.25 + Math.abs(tgt - this.tr.face.at(sg.t0)) * 0.22)), tgt, 'inOut'); });
      if (o.endFace != null) { const cur = this.tr.face.last().v; const tgt = cur + wrapPi(o.endFace - cur); this.tr.face.to(r.t1 - 0.45, r.t1 + 0.15, tgt, 'inOut'); }
      return r.t1;
    }
    const t1 = this.path.walk(t, to, speed, o);
    if (d < 1e-4) return t;
    const yaw = Math.atan2(dx, dz);
    if (!o.keepFace && d > 0.25) { const cur = this.tr.face.last().v; const tgt = cur + wrapPi(yaw - cur); this.tr.face.to(t - 0.05, t + Math.min(0.78, 0.25 + Math.abs(tgt - this.tr.face.at(t)) * 0.22), tgt, 'inOut'); /* 用此刻真实的朝向算转身用时：前一个转身可能还没转完 */ }
    if (o.endFace != null) { const cur = this.tr.face.last().v; const tgt = cur + wrapPi(o.endFace - cur); this.tr.face.to(t1 - 0.45, t1 + 0.15, tgt, 'inOut'); }
    return t1;
  }
  turn(t, face, dur = 0.5) { const cur = this.tr.face.last().v; dur = Math.max(dur, Math.abs(cur + wrapPi(face - cur) - this.tr.face.at(t)) / 3.6); /* 转得越多用时越长：半圈至少 0.85 秒，否则脚会在地上拧 */ this.tr.face.to(t, t + dur, cur + wrapPi(face - cur), 'inOut'); return t + dur; }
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
    const d = o.dur ?? 1.1; const tr = this.tr; if (o.seat) this.seat = o.seat;
    tr.lean.to(t, t + d * 0.45, 0.4, 'inOut'); tr.sit.to(t + d * 0.1, t + d * 0.75, 1, 'inOut');
    tr.lean.to(t + d * 0.6, t + d * 1.1, o.lean ?? 0.02, 'inOut');
    tr.hipDy.pulse(t + d * 0.7, t + d * 0.82, t + d * 1.2, -0.015, 0);
    return t + d;
  }
}

function blinkPulse(dt) { if (dt < 0 || dt > 0.26) return 0; if (dt < 0.07) return smooth(dt / 0.07); if (dt < 0.11) return 1; return 1 - smooth((dt - 0.11) / 0.15); }
const ALLK = ['lean', 'bend', 'shrug', 'chestUp', 'headPitch', 'headRoll', ...FACE_KEYS];
function zeroFill(o) { const z = {}; for (const k of ALLK) z[k] = o[k] || 0; for (const k in o) z[k] = o[k]; return z; }
