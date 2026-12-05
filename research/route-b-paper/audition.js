// 试镜片段（15 秒）：等待 → 进场 → "爸？" → 隐瞒/察觉 → 交接 → 沉默
import { Actor, HAND } from './lib/actor.js';
import { Track } from './lib/tracks.js';
import { CAST } from './lib/cast.js';
import { DEG, lerp, clamp, smooth, sub, mul, add } from './lib/math.js';
import { gripPoint, drawEnvelope } from './lib/props.js';

export const DUR = 15;

export function build() {
  const xm = new Actor('xiaoman', CAST.xiaoman, { x: 0.7, z: -0.44, face: -28 * DEG, sit: 1, seat: { h: 0.365, depth: 0.25 } });
  const lz = new Actor('laozhou', CAST.laozhou, { x: -6.4, z: -0.18, face: 90 * DEG });
  lz.gait = { ...lz.gait, stride: 0.5, lift: 0.05, bob: 0.02, sway: 0.02, armSwing: 0.09, leanK: 1.6 };
  const headOf = (a) => (t) => a.approxHead(t);
  const farRight = [9, 0.9, 0.5], lapPt = (t) => { const h = xm.approxHead(t); return [h[0] - 0.05, h[1] - 0.62, h[2] + 0.5]; };

  // ---------- 小满：等 ----------
  xm.emote(-1, { wait: 1 }, 0.1);
  xm.gazeAt(-1, farRight, { headW: 0.75 });
  xm.key('bend', -1, -0.9, 0.05); xm.key('lean', -1, -0.9, 0.03);
  xm.gazeAt(1.25, lapPt, { headDur: 0.8, headW: 0.8 });       // 低头看手
  xm.hand('R', 1.5, 0.6, { loc: [0.2, -0.27, -0.12], pole: HAND.lap.pole });
  xm.hand('L', 1.6, 0.6, { loc: [0.21, -0.28, -0.12], pole: HAND.lap.pole });
  xm.key('bend', 1.3, 2.2, 0.11); xm.key('shrugL', 1.9, 2.3, 0.5, 'out'); xm.key('shrugR', 1.9, 2.3, 0.5, 'out'); // 轻轻吸气
  xm.key('shrugL', 2.4, 3.2, 0); xm.key('shrugR', 2.4, 3.2, 0);                                           // 呼出

  // ---------- 老周：进场（手背在身后） ----------
  lz.emote(-1, { guilty: 0.6, tense: 0.4 }, 0.1);
  lz.tr.handR.set(-1, HAND.behind); lz.tr.gripR.set(-1, 0.9);
  lz.gazeAt(-1, headOf(xm), { headW: 0.5 });
  const tArr = lz.walkTo(2.3, [-1.5, -0.18], { speed: 1.25, dur: 2.6 });
  lz.glance(3.7, [-1.2, 0.0, 0.6], headOf(xm), 0.45);        // 走着走着不敢看她
  const tArr2 = lz.walkTo(tArr + 0.25, [-1.18, -0.18], { speed: 0.5, dur: 0.75, keepFace: true }); // 迟疑的小半步
  lz.key('face', tArr - 0.3, tArr + 0.3, 70 * DEG);
  lz.key('bend', 4.4, 5.3, 0.06); lz.key('shrugR', 4.6, 5.2, 0.5);

  // ---------- 小满：听见、抬头、起身、"爸？" ----------
  xm.gazeAt(4.75, headOf(lz), { eyeDur: 0.12, headDelay: 0.14, headDur: 0.45, headW: 0.8 });
  xm.key('bend', 4.9, 5.4, 0.0, 'out'); xm.emote(4.95, { surprise: 0.55, curious: 0.4 }, 0.3, 'out');
  xm.hand('R', 5.3, 0.5, 'knee'); xm.hand('L', 5.35, 0.5, 'knee');
  const tUp = xm.standUp(5.55, { dur: 1.0 });
  xm.turn(5.9, -62 * DEG, 0.8);
  xm.hand('R', 6.2, 0.6, 'hang'); xm.hand('L', 6.25, 0.6, 'hang');
  xm.emote(6.1, { curious: 0.5, warm: 0.5 }, 0.5);
  xm.fxPulse(6.45, { open: 0.75, mouthW: 0.2 }, 0.1, 0.28, 0.22); // "爸？"
  xm.key('headRoll', 6.5, 6.9, -0.09); xm.key('lean', 6.75, 7.2, 0.05);

  // ---------- 隐瞒 / 察觉 ----------
  lz.gazeAt(6.95, [-0.6, 0.0, 1.2], { headW: 0.85, headDur: 0.6 }); // 躲开目光：看地
  lz.emote(6.9, { guilty: 1, tense: 0.3 }, 0.5);
  lz.key('shrugR', 7.2, 7.6, 0.9); lz.key('twist', 7.2, 7.9, -0.12);  // 背着的那只手往里收
  lz.key('hipSide', 7.3, 8.0, -0.02);
  const hidden = (t) => { const h = lz.approxChest(t); return [h[0] - 0.22, h[1] - 0.25, h[2] + 0.05]; };
  xm.gazeAt(7.55, hidden, { eyeDur: 0.14, headDelay: 0.25, headDur: 0.5, headW: 0.6 }); // 眼睛先落到他背后的手
  xm.emote(7.7, { suspicious: 0.8, curious: 0.3 }, 0.45);
  xm.key('headRoll', 7.7, 8.1, 0.12);
  const tStep = xm.walkTo(8.05, [0.1, -0.05], { speed: 0.8, dur: 0.95, keepFace: true });
  xm.key('face', 8.05, 8.9, -70 * DEG);
  xm.key('lean', 8.3, 9.0, 0.4); xm.key('side', 8.4, 9.0, -0.14); xm.key('hipDy', 8.4, 9.0, -0.05); xm.key('bend', 8.4, 9.0, -0.12); xm.key('bend', 9.45, 10.1, 0); // 探身
  xm.key('headYaw', 8.5, 9.0, -0.15);
  // 老周下意识转身挡：后撤半步，背转向观众（观众看得见信封，她看不见）
  const tBack = lz.walkTo(8.75, [-1.42, -0.3], { speed: 0.7, dur: 0.7, keepFace: true });
  lz.key('face', 8.7, 9.35, 122 * DEG); lz.key('twist', 8.7, 9.3, 0.1);
  lz.gazeAt(8.75, headOf(xm), { headW: 0.9, headDur: 0.4, eyeDur: 0.1 });
  lz.emote(8.75, { tense: 1, surprise: 0.35, guilty: 0.4 }, 0.25, 'out');
  lz.key('lean', 8.75, 9.2, -0.07);
  // 小满收回身子：她明白他藏了东西
  xm.key('lean', 9.45, 10.1, 0.04); xm.key('side', 9.45, 10.1, 0); xm.key('hipDy', 9.45, 10.0, 0); xm.key('headYaw', 9.45, 10.0, 0);
  xm.gazeAt(9.5, headOf(lz), { headW: 0.8, headDur: 0.5 });
  xm.emote(9.5, { suspicious: 0.5, worry: 0.5 }, 0.6); xm.key('headRoll', 9.5, 10.1, 0.0);

  // ---------- 沉默 → 递 ----------
  lz.gazeAt(9.9, [-0.9, 0.0, 1.0], { headW: 0.85, headDur: 0.7 });
  lz.emote(9.9, { guilty: 1, resigned: 0.4 }, 0.8);
  lz.key('lean', 9.9, 10.5, 0.0);
  // 叹气：肩先提后沉
  lz.key('shrugL', 10.15, 10.5, 0.8, 'out'); lz.key('shrugR', 10.15, 10.5, 1.0, 'out');
  lz.key('shrugL', 10.6, 11.4, -0.5); lz.key('shrugR', 10.6, 11.4, -0.4); lz.key('bend', 10.6, 11.4, 0.16);
  lz.emote(10.7, { resigned: 1, guilty: 0.5 }, 0.7);
  lz.key('face', 10.9, 11.6, 68 * DEG); lz.key('twist', 11.0, 11.7, 0);
  lz.walkTo(10.95, [-0.72, -0.12], { speed: 0.7, dur: 1.0, keepFace: true }); // 转回来，上前一步
  const give = (t) => { const a = lz.approxChest(t), b = xm.approxChest(t); return [lerp(a[0], b[0], 0.46), 0.67, lerp(a[2], b[2], 0.5) + 0.14]; };
  lz.hand('R', 11.25, 1.05, { world: give, pole: [-0.2, -0.9, 0.5] }, { arc: [0.0, -0.05, 0.22], ease: 'inOut' });
  lz.gazeAt(11.5, give, { headW: 0.5, headDur: 0.6 });
  xm.gazeAt(11.45, give, { eyeDur: 0.15, headDelay: 0.2, headDur: 0.5, headW: 0.55 });
  xm.emote(11.6, { curious: 0.4, worry: 0.6 }, 0.5);
  const take = (t) => { const g = give(t); return [g[0] + 0.1, g[1] + 0.0, g[2] + 0.01]; };
  xm.hand('L', 11.75, 0.75, { world: take, pole: [-0.2, -0.9, 0.5] }, { ease: 'inOut', grip: 0.9 });
  const TX = 12.55; // 交接瞬间
  // 交接后：他的手停一下再垂下；她把信封收到胸前
  lz.hand('R', 12.95, 0.9, 'hang'); lz.tr.gripR.to(12.6, 12.9, 0.3);
  lz.gazeAt(12.75, [-0.7, 0.0, 1.2], { headW: 0.85, headDur: 0.7 });
  xm.hand('L', 12.8, 0.7, { loc: [0.19, -0.14, -0.1], pole: HAND.hold.pole });
  xm.hand('R', 12.95, 0.7, { loc: [0.2, -0.17, -0.13], pole: HAND.hold.pole });
  const envPt = (t) => { const c = xm.approxChest(t); return [c[0] - 0.2, c[1] - 0.05, c[2] + 0.1]; };
  xm.gazeAt(12.9, envPt, { headW: 0.9, headDur: 0.5 });
  xm.emote(13.5, { realize: 0.9, hurt: 0.3 }, 0.5);
  xm.gazeAt(14.1, headOf(lz), { eyeDur: 0.14, headDelay: 0.16, headDur: 0.5, headW: 0.85 });
  xm.emote(14.2, { hurt: 0.7, realize: 0.3 }, 0.6);
  lz.emote(13.2, { guilty: 1.1 }, 0.8);

  // ---------- 镜头 ----------
  const cam = new Track({ x: 0.75, y: 0.8, w: 5.0, pitch: 5 * DEG });
  cam.to(0, 2.6, { x: 0.62, y: 0.78, w: 4.5, pitch: 5 * DEG }, 'inOut');
  cam.to(2.6, 4.5, { x: -0.75, y: 0.8, w: 5.6, pitch: 5 * DEG }, 'inOut');
  cam.set(4.72, { x: 0.5, y: 0.82, w: 3.0, pitch: 4 * DEG });            // 切：小满中景
  cam.to(4.72, 6.9, { x: 0.42, y: 0.92, w: 2.9, pitch: 4 * DEG }, 'inOut');
  cam.set(6.92, { x: -0.45, y: 0.8, w: 4.0, pitch: 4 * DEG });            // 切：双人
  cam.to(6.92, 10.0, { x: -0.6, y: 0.8, w: 3.6, pitch: 4 * DEG }, 'inOut');
  cam.set(10.05, { x: -1.3, y: 1.0, w: 2.0, pitch: 3 * DEG });           // 切：老周近景（叹气）
  cam.to(10.05, 11.3, { x: -1.2, y: 1.0, w: 1.9, pitch: 3 * DEG });
  cam.set(11.32, { x: -0.32, y: 0.8, w: 2.8, pitch: 4 * DEG });           // 切：交接
  cam.to(11.32, 13.0, { x: -0.3, y: 0.82, w: 2.5, pitch: 4 * DEG });
  cam.set(13.05, { x: -0.12, y: 0.98, w: 1.9, pitch: 3 * DEG });           // 切：小满特写
  cam.to(13.05, 15, { x: -0.14, y: 1.0, w: 1.75, pitch: 3 * DEG });

  const subs = [{ t0: 6.4, t1: 7.5, text: '爸？' }];

  // 道具：信封
  const envelope = (t, poses, P) => {
    const a = poses.laozhou, b = poses.xiaoman;
    const pa = gripPoint(a.sk.armR, lz.body, 1.5), pb = gripPoint(b.sk.armL, xm.body, 1.2);
    const k = smooth(clamp((t - TX) / 0.18));
    const pos = [lerp(pa[0], pb[0], k), lerp(pa[1], pb[1], k), lerp(pa[2], pb[2], k)];
    return { pos, holder: k < 0.5 ? 'laozhou' : 'xiaoman', hand: k < 0.5 ? 'R' : 'L', k };
  };
  return { actors: { xiaoman: xm, laozhou: lz }, cam, subs, envelope, TX };
}
