// 布景：冬夜小站（雾溪站）。全部程序化绘制。
// 提供：机位无关的布景层、灯光、可坐的位置与站位标记，以及"列车进站"舞台提示（cue: train）。
import { clamp, lerp, hash, fbm1, rgba, TAU, mixColor, ease } from '../engine/math.js';

const Z0 = -2.3, Z1 = 1.55;            // 站台前后沿
const LAMP = { x: 2.05, z: -1.15, h: 2.45 };
const BENCH = { x0: -0.2, x1: 1.3, z: -0.7, h: 0.3, depth: 0.34 };
const SIGN = { x: -2.9, z: -1.7 };
const TRAIN = { z: -3.7, car: 6.6, gap: 0.3, h: 2.25, arrive: 9.0 }; // 背景轨道上的列车

function poly(ctx, P, pts, fill) { ctx.beginPath(); pts.forEach((w, i) => { const q = P(w); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
function box(ctx, P, x0, x1, y0, y1, z, fill) { poly(ctx, P, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill); }
function shadowOn(ctx, k = 1) { ctx.shadowColor = 'rgba(5,8,25,0.45)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetX = 2 * k; ctx.shadowOffsetY = 4 * k; }
function shadowOff(ctx) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }

function drawSky(ctx, P, t, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0b1030'); g.addColorStop(0.45, '#1b2452'); g.addColorStop(0.72, '#33416f'); g.addColorStop(1, '#4a5680');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const hz = P([P.cam.x, 0, -200]);
  for (let i = 0; i < 90; i++) {
    const q = P([(hash(i * 3.1) - 0.5) * 420 + P.cam.x * 0.9, 8 + hash(i * 7.7) * 90, -200]); if (q[1] > hz[1] - 6) continue;
    const tw = 0.55 + 0.45 * Math.sin(t * (0.6 + hash(i) * 1.5) + i);
    ctx.fillStyle = rgba('#dfe6ff', 0.25 + 0.5 * hash(i * 1.9) * tw); ctx.beginPath(); ctx.arc(q[0], q[1], 0.6 + hash(i * 5.3) * 1.2, 0, TAU); ctx.fill();
  }
  const m = P([-52 + P.cam.x * 0.92, 62, -200]);
  const mg = ctx.createRadialGradient(m[0], m[1], 0, m[0], m[1], 120); mg.addColorStop(0, 'rgba(220,230,255,0.35)'); mg.addColorStop(1, 'rgba(220,230,255,0)');
  ctx.fillStyle = mg; ctx.fillRect(m[0] - 130, m[1] - 130, 260, 260);
  ctx.fillStyle = '#eef1ff'; ctx.beginPath(); ctx.arc(m[0], m[1], 21, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(190,200,235,0.5)'; ctx.beginPath(); ctx.arc(m[0] - 6, m[1] - 4, 5, 0, TAU); ctx.arc(m[0] + 7, m[1] + 6, 3.4, 0, TAU); ctx.fill();
}
function hills(ctx, P, z, base, amp, col, top, seed, H) {
  const pts = []; for (let x = P.cam.x - 200; x <= P.cam.x + 200; x += 6) pts.push(P([x, base + amp * (0.5 + 0.5 * fbm1(x * 0.011, seed)) + amp * 0.3 * fbm1(x * 0.04, seed + 4), z]));
  ctx.beginPath(); ctx.moveTo(pts[0][0], H); for (const q of pts) ctx.lineTo(q[0], q[1]); ctx.lineTo(pts[pts.length - 1][0], H); ctx.closePath();
  const g = ctx.createLinearGradient(0, P([0, base + amp * 1.3, z])[1], 0, P([0, 0, z])[1]); g.addColorStop(0, top); g.addColorStop(1, col); ctx.fillStyle = g; ctx.fill();
}
function pine(ctx, P, x, z, h, col, snow, seed) {
  const b = P([x, 0, z]), s = b[2]; ctx.fillStyle = col;
  for (let i = 0; i < 4; i++) { const y0 = h * (0.12 + i * 0.2), y1 = h * (0.5 + i * 0.17), wd = h * (0.26 - i * 0.05); ctx.beginPath(); ctx.moveTo(b[0] - wd * s, b[1] - y0 * s); ctx.quadraticCurveTo(b[0], b[1] - (y0 - 0.04 * h) * s, b[0] + wd * s, b[1] - y0 * s); ctx.lineTo(b[0] + (hash(seed + i) - 0.5) * 0.04 * h * s, b[1] - y1 * s); ctx.closePath(); ctx.fill(); }
  ctx.fillStyle = snow;
  for (let i = 0; i < 4; i++) { const y0 = h * (0.12 + i * 0.2), y1 = h * (0.5 + i * 0.17), wd = h * (0.26 - i * 0.05); ctx.beginPath(); ctx.moveTo(b[0] + wd * 0.9 * s, b[1] - (y0 + 0.01 * h) * s); ctx.quadraticCurveTo(b[0] + wd * 0.3 * s, b[1] - (y0 + (y1 - y0) * 0.35) * s, b[0], b[1] - (y1 - 0.01 * h) * s); ctx.quadraticCurveTo(b[0] + wd * 0.5 * s, b[1] - (y0 + (y1 - y0) * 0.45) * s, b[0] + wd * 0.9 * s, b[1] - (y0 + 0.01 * h) * s); ctx.fill(); }
  ctx.fillStyle = col; ctx.fillRect(b[0] - 0.03 * h * s, b[1] - 0.14 * h * s, 0.06 * h * s, 0.14 * h * s);
}

// —— 列车（背景轨道，自右向左进站，减速停稳，开门）——
function trainState(env) {
  const tau = env.cue ? env.cue('train') : -1; if (tau < 0) return null;
  const u = clamp(tau / TRAIN.arrive); let x = lerp(46, 0, ease.out3(u));
  let speed = tau < TRAIN.arrive ? (46 * 3 * (1 - u) * (1 - u)) / TRAIN.arrive : 0;
  let door = clamp((tau - TRAIN.arrive - 0.7) / 1.1);
  // 开车（cue: train_leave）：先关门，约 1.3 秒后起步，向左加速驶离
  const tl = env.cue('train_leave'); let leaving = 0;
  if (tl >= 0 && tau >= TRAIN.arrive) { door *= 1 - clamp(tl / 0.9); const g = Math.max(0, tl - 1.3); x = -1.0 * g * g; speed = 2.0 * g; leaving = clamp(g / 2); }
  return { tau, x, speed, door, stopped: tau >= TRAIN.arrive && !leaving, leaving };
}
const DOOR_X = -1.25; // 停稳后某节车厢的车门正对的位置
function carLayout(tr) { // 返回各节车厢左端 x
  const L = TRAIN.car + TRAIN.gap; const cars = [];
  // 让第 2 节车厢的前门停在 DOOR_X
  const base = DOOR_X - 1.15 - L + tr.x;
  for (let i = -1; i < 6; i++) cars.push({ x: base + i * L, i });
  return cars;
}
function drawTrain(ctx, P, t, tr, W) {
  const z = TRAIN.z; const cars = carLayout(tr);
  for (const c of cars) {
    const a = P([c.x, 0, z]), b = P([c.x + TRAIN.car, 0, z]); if (b[0] < -60 || a[0] > W + 60) continue;
    const loco = c.i === -1;
    const y0 = -0.5, y1 = TRAIN.h;
    // 车身
    ctx.fillStyle = '#243f3d'; const tl = P([c.x, y1, z]), br = P([c.x + TRAIN.car, y0, z]);
    rr(ctx, tl[0], tl[1], br[0] - tl[0], br[1] - tl[1], 0.18 * a[2]); ctx.fill();
    box(ctx, P, c.x, c.x + TRAIN.car, 0.62, 0.78, z, '#d9cfae');                 // 腰线
    box(ctx, P, c.x + 0.05, c.x + TRAIN.car - 0.05, y1 - 0.06, y1 + 0.12, z, '#182a2c'); // 车顶
    poly(ctx, P, [[c.x + 0.1, y1 + 0.12, z], [c.x + TRAIN.car - 0.1, y1 + 0.12, z], [c.x + TRAIN.car - 0.3, y1 + 0.2, z], [c.x + 0.3, y1 + 0.21, z]], '#a9b8e0'); // 积雪
    // 窗与门
    const win = (x0, x1, yy0, yy1, k = 1) => {
      const g = ctx.createLinearGradient(0, P([0, yy1, z])[1], 0, P([0, yy0, z])[1]); g.addColorStop(0, rgba('#ffe6ae', k)); g.addColorStop(1, rgba('#f3b566', k));
      box(ctx, P, x0, x1, yy0, yy1, z, g);
    };
    if (loco) { win(c.x + TRAIN.car - 1.5, c.x + TRAIN.car - 0.5, 1.15, 1.85, 0.9); win(c.x + 0.5, c.x + 1.3, 1.15, 1.85, 0.75); }
    else {
      for (const dx of [1.15, TRAIN.car - 1.15]) { // 车门
        const o = dx === 1.15 && c.i === 1 ? tr.door : 0;
        box(ctx, P, c.x + dx - 0.4, c.x + dx + 0.4, 0.0, 1.78, z, '#1a2f30');
        if (o > 0) win(c.x + dx - 0.36 * o, c.x + dx + 0.36 * o, 0.02, 1.74, 1);
        else { win(c.x + dx - 0.27, c.x + dx - 0.04, 1.0, 1.6, 0.8); win(c.x + dx + 0.04, c.x + dx + 0.27, 1.0, 1.6, 0.8); }
      }
      for (let k = 0; k < 4; k++) { const wx = c.x + 1.9 + k * ((TRAIN.car - 3.8 - 0.75) / 3); win(wx, wx + 0.75, 1.0, 1.72, 0.92); ctx.fillStyle = 'rgba(60,40,30,0.5)'; const q = P([wx + 0.2 + hash(c.i * 7 + k) * 0.3, 1.0, z]); if (hash(c.i * 3.3 + k * 1.7) > 0.45) { ctx.beginPath(); ctx.arc(q[0], q[1] - 0.17 * q[2], 0.12 * q[2], 0, TAU); ctx.fill(); ctx.fillRect(q[0] - 0.14 * q[2], q[1] - 0.1 * q[2], 0.28 * q[2], 0.1 * q[2]); } }
    }
  }
  // 窗光的光晕
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  for (const c of cars) { if (c.i === -1) continue; const m = P([c.x + TRAIN.car / 2, 1.35, z]); if (m[0] < -400 || m[0] > W + 400) continue; const r = 3.6 * m[2]; const g = ctx.createRadialGradient(m[0], m[1], 0, m[0], m[1], r); g.addColorStop(0, 'rgba(255,200,120,0.2)'); g.addColorStop(1, 'rgba(255,200,120,0)'); ctx.save(); ctx.translate(m[0], m[1]); ctx.scale(1.5, 0.6); ctx.translate(-m[0], -m[1]); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(m[0], m[1], r, 0, TAU); ctx.fill(); ctx.restore(); }
  // 车头灯
  const lc = cars[0]; const hl = P([lc.x + 0.1, 1.0, z]);
  if (hl[0] > -500 && hl[0] < W + 900) { const r = 3.2 * hl[2]; const g = ctx.createRadialGradient(hl[0], hl[1], 0, hl[0], hl[1], r); g.addColorStop(0, 'rgba(255,244,214,0.9)'); g.addColorStop(0.06, 'rgba(255,225,170,0.4)'); g.addColorStop(0.35, 'rgba(255,220,160,0.08)'); g.addColorStop(1, 'rgba(255,220,160,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hl[0], hl[1], r, 0, TAU); ctx.fill(); }
  ctx.restore();
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

function drawStationHouse(ctx, P, t) {
  const z = -2.25; shadowOn(ctx); box(ctx, P, -9.5, -4.3, 0, 2.9, z, '#262d52'); shadowOff(ctx);
  ctx.strokeStyle = 'rgba(10,14,40,0.35)'; ctx.lineWidth = 1.2;
  for (let x = -9.2; x < -4.3; x += 0.42) { const a = P([x, 0, z]), b = P([x, 2.9, z]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  const wq0 = P([-6.4, 1.05, z]), wq1 = P([-5.2, 2.15, z]); const mx = (wq0[0] + wq1[0]) / 2, my = (wq0[1] + wq1[1]) / 2;
  const gl = ctx.createRadialGradient(mx, my, 5, mx, my, 190); gl.addColorStop(0, 'rgba(255,205,130,0.38)'); gl.addColorStop(1, 'rgba(255,205,130,0)');
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = gl; ctx.fillRect(mx - 200, my - 200, 400, 400); ctx.globalCompositeOperation = 'source-over';
  box(ctx, P, -6.5, -5.1, 0.98, 2.22, z, '#3b3340');
  const flick = 0.92 + 0.08 * fbm1(t * 1.3, 3);
  const wg = ctx.createLinearGradient(0, wq1[1], 0, wq0[1]); wg.addColorStop(0, rgba('#ffe3a6', flick)); wg.addColorStop(1, rgba('#f2a85a', flick));
  box(ctx, P, -6.4, -5.2, 1.05, 2.15, z, wg);
  ctx.strokeStyle = '#3b3340'; ctx.lineWidth = 3; const cx = P([-5.8, 1.05, z]), cx2 = P([-5.8, 2.15, z]), cy = P([-6.4, 1.6, z]), cy2 = P([-5.2, 1.6, z]);
  ctx.beginPath(); ctx.moveTo(cx[0], cx[1]); ctx.lineTo(cx2[0], cx2[1]); ctx.moveTo(cy[0], cy[1]); ctx.lineTo(cy2[0], cy2[1]); ctx.stroke();
  shadowOn(ctx); poly(ctx, P, [[-9.8, 2.85, z], [-3.9, 2.85, z], [-3.6, 3.1, z + 0.5], [-9.8, 3.1, z + 0.5]], '#1c2244'); shadowOff(ctx);
  poly(ctx, P, [[-9.8, 3.08, z + 0.5], [-3.6, 3.08, z + 0.5], [-3.75, 3.26, z + 0.4], [-9.8, 3.3, z + 0.4]], '#aab8e0');
}

function drawGround(ctx, P, tr) {
  const a = P([0, 0, Z0]), b = P([0, 0, Z1]);
  const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, '#4c5a8c'); g.addColorStop(1, '#6878ab');
  poly(ctx, P, [[-60, 0, Z0], [60, 0, Z0], [60, 0, Z1], [-60, 0, Z1]], g);
  for (let i = 0; i < 46; i++) { const x = -9 + hash(i * 3.3) * 18, z = Z0 + 0.25 + hash(i * 5.1) * (Z1 - Z0 - 0.4); const q = P([x, 0, z]); ctx.fillStyle = rgba(hash(i) > 0.5 ? '#8494c6' : '#3f4b7c', 0.16); ctx.beginPath(); ctx.ellipse(q[0], q[1], (0.2 + hash(i * 2) * 0.5) * q[2], 0.035 * q[2], 0, 0, TAU); ctx.fill(); }
  // 后沿：警示线 + 一条亮边
  poly(ctx, P, [[-60, 0, Z0 + 0.12], [60, 0, Z0 + 0.12], [60, 0, Z0 + 0.24], [-60, 0, Z0 + 0.24]], 'rgba(214,170,90,0.36)');
  poly(ctx, P, [[-60, 0, Z0], [60, 0, Z0], [60, 0, Z0 + 0.05], [-60, 0, Z0 + 0.05]], '#93a3d4');
  // 列车窗光落在站台上
  if (tr) {
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    for (const c of carLayout(tr)) { if (c.i === -1) continue;
      const spots = [[c.x + 1.15, 0.8, c.i === 1 ? 0.5 + 0.9 * tr.door : 0.5], [c.x + TRAIN.car - 1.15, 0.8, 0.5]]; for (let k = 0; k < 4; k++) spots.push([c.x + 1.9 + k * ((TRAIN.car - 3.8 - 0.75) / 3) + 0.37, 0.75, 0.6]);
      for (const [sx, w, k] of spots) { const p0 = P([sx - w / 2, 0, Z0]), p1 = P([sx + w / 2, 0, Z0]), p2 = P([sx + w / 2 + 0.25, 0, Z0 + 2.0]), p3 = P([sx - w / 2 - 0.25, 0, Z0 + 2.0]); if (p1[0] < -50 || p0[0] > 1400) continue;
        const gg = ctx.createLinearGradient(0, p0[1], 0, p2[1]); gg.addColorStop(0, rgba('#ffc98a', 0.34 * k)); gg.addColorStop(1, 'rgba(255,200,140,0)');
        ctx.fillStyle = gg; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath(); ctx.fill(); }
    }
    ctx.restore();
  }
  // 前沿：警示线 + 立面 + 近侧轨道
  poly(ctx, P, [[-60, 0, Z1 - 0.32], [60, 0, Z1 - 0.32], [60, 0, Z1 - 0.2], [-60, 0, Z1 - 0.2]], 'rgba(214,170,90,0.42)');
  poly(ctx, P, [[-60, 0, Z1], [60, 0, Z1], [60, -0.75, Z1], [-60, -0.75, Z1]], '#1a2040');
  poly(ctx, P, [[-60, 0.0, Z1], [60, 0.0, Z1], [60, -0.07, Z1], [-60, -0.07, Z1]], '#93a3d4');
  poly(ctx, P, [[-60, -0.75, Z1], [60, -0.75, Z1], [60, -0.75, 8], [-60, -0.75, 8]], '#252c50');
  for (const rz of [2.5, 3.5]) { poly(ctx, P, [[-60, -0.62, rz], [60, -0.62, rz], [60, -0.62, rz + 0.08], [-60, -0.62, rz + 0.08]], '#9aa7d0'); poly(ctx, P, [[-60, -0.62, rz + 0.08], [60, -0.62, rz + 0.08], [60, -0.75, rz + 0.1], [-60, -0.75, rz + 0.1]], '#0f1430'); }
  for (let x = -20; x < 20; x += 0.7) poly(ctx, P, [[x, -0.74, 2.3], [x + 0.22, -0.74, 2.3], [x + 0.22, -0.74, 3.8], [x, -0.74, 3.8]], 'rgba(15,20,46,0.55)');
}
function drawLampPool(ctx, P, k) {
  const c = P([LAMP.x - 0.5, 0, LAMP.z + 0.75]); ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.translate(c[0], c[1]); ctx.scale(1, 0.26);
  const r = 3.6 * c[2]; const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, rgba('#ffcf8e', 0.62 * k)); g.addColorStop(0.45, rgba('#f0a868', 0.3 * k)); g.addColorStop(1, 'rgba(240,160,100,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
}
function drawBench(ctx, P) {
  const B = BENCH; const zf = B.z + B.depth / 2, zb = B.z - B.depth / 2; const wood = '#5d4636', woodD = '#3f2e25', snow = '#b9c6ea';
  shadowOn(ctx, 0.8);
  for (const x of [B.x0 + 0.12, B.x1 - 0.12]) { box(ctx, P, x - 0.035, x + 0.035, 0, B.h, zb, woodD); box(ctx, P, x - 0.035, x + 0.035, 0, B.h, zf, '#2f221c'); }
  for (const [y0, y1] of [[0.4, 0.5], [0.54, 0.64]]) box(ctx, P, B.x0, B.x1, y0, y1, zb - 0.02, wood);
  for (const x of [B.x0 + 0.12, B.x1 - 0.12]) box(ctx, P, x - 0.03, x + 0.03, B.h, 0.66, zb - 0.03, woodD);
  poly(ctx, P, [[B.x0, B.h, zb], [B.x1, B.h, zb], [B.x1, B.h, zf], [B.x0, B.h, zf]], '#6b5140');
  box(ctx, P, B.x0, B.x1, B.h - 0.04, B.h, zf, woodD); shadowOff(ctx);
  poly(ctx, P, [[B.x0 - 0.01, 0.64, zb - 0.02], [B.x1 + 0.01, 0.64, zb - 0.02], [B.x1, 0.675, zb - 0.02], [B.x0 + 0.3, 0.69, zb - 0.02], [B.x0, 0.67, zb - 0.02]], snow);
}
function drawSign(ctx, P, name) {
  const S = SIGN; shadowOn(ctx, 0.8);
  for (const dx of [-0.5, 0.5]) box(ctx, P, S.x + dx - 0.03, S.x + dx + 0.03, 0, 1.75, S.z, '#161c3c');
  box(ctx, P, S.x - 0.72, S.x + 0.72, 1.15, 1.8, S.z + 0.01, '#e8e4d6'); shadowOff(ctx);
  box(ctx, P, S.x - 0.72, S.x + 0.72, 1.15, 1.28, S.z + 0.01, '#2e4a86');
  const c = P([S.x, 1.56, S.z]); ctx.fillStyle = '#1c2340'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${0.3 * c[2]}px "LXGW WenKai","Noto Serif SC","Songti SC","WenQuanYi Zen Hei",serif`; ctx.fillText(name, c[0], c[1]);
  ctx.font = `${0.075 * c[2]}px sans-serif`; ctx.fillStyle = '#e8e4d6'; const c2 = P([S.x, 1.215, S.z]); ctx.fillText('W U X I', c2[0], c2[1]);
  poly(ctx, P, [[S.x - 0.74, 1.8, S.z], [S.x + 0.74, 1.8, S.z], [S.x + 0.72, 1.86, S.z], [S.x - 0.3, 1.885, S.z], [S.x - 0.72, 1.85, S.z]], '#b9c6ea');
}
function lampHead(P) { const a = P([LAMP.x, LAMP.h, LAMP.z]), b = P([LAMP.x - 0.55, LAMP.h + 0.12, LAMP.z]); return [b[0], b[1] + 0.11 * a[2], a[2], a, b]; }
function drawLampPost(ctx, P, k) {
  const L = LAMP; shadowOn(ctx, 0.8);
  box(ctx, P, L.x - 0.05, L.x + 0.05, 0, L.h, L.z, '#12173a'); box(ctx, P, L.x - 0.09, L.x + 0.09, 0, 0.35, L.z, '#12173a');
  const [, , , a, b] = lampHead(P);
  ctx.strokeStyle = '#12173a'; ctx.lineWidth = 0.07 * a[2]; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(a[0], b[1] - 0.12 * a[2], b[0], b[1]); ctx.stroke();
  ctx.fillStyle = '#12173a'; ctx.beginPath(); ctx.moveTo(b[0] - 0.24 * a[2], b[1] + 0.1 * a[2]); ctx.quadraticCurveTo(b[0], b[1] - 0.18 * a[2], b[0] + 0.24 * a[2], b[1] + 0.1 * a[2]); ctx.closePath(); ctx.fill();
  shadowOff(ctx);
  ctx.fillStyle = rgba('#fff0c8', k); ctx.beginPath(); ctx.ellipse(b[0], b[1] + 0.11 * a[2], 0.17 * a[2], 0.06 * a[2], 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#b9c6ea'; ctx.beginPath(); ctx.ellipse(b[0], b[1] - 0.03 * a[2], 0.2 * a[2], 0.05 * a[2], 0, Math.PI, TAU); ctx.fill();
}
function drawLampGlow(ctx, lp, k) {
  const [x, y, s] = lp; ctx.save(); ctx.globalCompositeOperation = 'screen';
  const g = ctx.createLinearGradient(0, y, 0, y + 2.9 * s); g.addColorStop(0, rgba('#ffd9a0', 0.2 * k)); g.addColorStop(1, 'rgba(255,217,160,0)');
  ctx.filter = `blur(${0.12 * s}px)`; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - 0.12 * s, y); ctx.lineTo(x + 0.12 * s, y); ctx.lineTo(x + 1.5 * s, y + 2.6 * s); ctx.lineTo(x - 1.9 * s, y + 2.6 * s); ctx.closePath(); ctx.fill(); ctx.filter = 'none';
  const h = ctx.createRadialGradient(x, y, 0, x, y, 1.5 * s); h.addColorStop(0, rgba('#ffe7bd', 0.75 * k)); h.addColorStop(0.18, rgba('#ffc98a', 0.32 * k)); h.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = h; ctx.beginPath(); ctx.arc(x, y, 1.5 * s, 0, TAU); ctx.fill(); ctx.restore();
}
function drawSnow(ctx, P, t, zMin, zMax, n, seed, lp, wind, W, H) {
  for (let i = 0; i < n; i++) {
    const h1 = hash(i * 3.17 + seed), h2 = hash(i * 7.31 + seed), h3 = hash(i * 1.73 + seed), h4 = hash(i * 9.9 + seed);
    const z = lerp(zMin, zMax, h2); const sp = 0.45 + h3 * 0.5; const top = 6;
    const y = top - ((t * sp + h4 * top) % top);
    const x = P.cam.x + (h1 - 0.5) * 16 + Math.sin(t * (0.4 + h3) + h4 * 9) * 0.25 + (t * 0.12 + wind * (0.6 + h3)) ;
    const xx = ((x - P.cam.x + 8) % 16 + 16) % 16 - 8 + P.cam.x;
    const q = P([xx, y, z]); if (q[0] < -20 || q[0] > W + 20 || q[1] < -20 || q[1] > H + 20) continue;
    const r = (0.012 + h3 * 0.012) * q[2];
    const d = Math.hypot(q[0] - lp[0], q[1] - lp[1] - 1.2 * lp[2]) / (2.2 * lp[2]); const lit = clamp(1 - d);
    const col = mixColor('#cfd8f5', '#ffe2b0', lit);
    if (r > 5) { const g = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r * 1.6); g.addColorStop(0, rgba(col, 0.32)); g.addColorStop(1, rgba(col, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q[0], q[1], r * 1.6, 0, TAU); ctx.fill(); }
    else { ctx.fillStyle = rgba(col, 0.45 + 0.5 * lit); ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(0.7, r), 0, TAU); ctx.fill(); }
  }
}
// 列车带起的风：雪片被向左吹（位移是时间的闭式函数）
function windShift(tr) { if (!tr) return 0; const a = TRAIN.arrive; const tau = tr.tau; return -(tau < a ? 2.4 * (tau * tau) / (2 * a) * 1.2 : 2.4 * a * 0.6 + 0 * (tau - a)) * 0.5; }

export default {
  id: 'platform_night', name: '冬夜小站', desc: '下雪的小镇火车站台，夜。一盏路灯、一张长椅、站牌"雾溪"。背景轨道可有列车进站（cue: train）。',
  cold: true, ground: 'snow', groundColor: '#3d4878',
  bounds: { x0: -3.4, x1: 3.0, z0: -1.7, z1: 1.0 },
  marks: {
    center: [0.0, -0.1], left: [-1.5, -0.15], right: [1.7, -0.2], far_left: [-2.8, -0.2], far_right: [2.8, -0.1],
    off_left: [-4.5, -0.18], off_right: [4.7, -0.1], front: [0.2, 0.75], back: [0.3, -1.5],
    bench: [0.72, -0.44], bench_left: [0.2, -0.44], bench_right: [1.05, -0.44], lamp: [1.5, -0.55], sign: [-2.6, -1.0],
    edge: [0.2, 0.95], door: [DOOR_X, -1.75],
  },
  seats: { bench: { spots: { bench: [0.72, -0.44], bench_left: [0.2, -0.44], bench_right: [1.05, -0.44] }, face: 0, h: 0.365, depth: 0.25 } },
  surfaces: { bench: { y: 0.3, pos: [1.15, -0.62] }, ground: { y: 0 } },
  looks: { sky: [0.5, 6, -6], tracks: [0, -0.7, 3.2], far_left: [-12, 1.0, 0.2], far_right: [12, 1.0, 0.2], clock: [-5.8, 2.0, -2.2], train: [0.5, 1.2, -3.6] },
  cues: { train: '背景轨道上一列火车自右向左进站，约 9 秒停稳，之后车门打开，暖光洒在站台上', train_leave: '（列车停稳后）车门关闭，列车向左驶离，约 9 秒出画' },
  // 门洞：演员可以 exit 到这里——走进去并淡出
  portals: { train_door: { pos: [DOOR_X, -3.05], fade: 0.7, needs: 'train', desc: '停稳的列车车门（上车）' } },
  dof: 1, vignette: 0.62, wide: { x: 0.45, y: 0.8, w: 5.3 },
  obstacles: [{ x0: -0.3, x1: 1.4, z0: -0.95, z1: -0.5 }],
  lighting(t, env) {
    const k = env.lightK ?? 1; const tr = trainState(env);
    const keys = [{ pos: [LAMP.x - 0.5, 2.3, LAMP.z + 0.6], color: '#ffc58a', rim: '#ffe0b0', radius: 3.4, strength: k }];
    if (tr) { const pres = clamp(1 - Math.abs(tr.x) / 14); keys.push({ pos: [DOOR_X + tr.x * 0.2, 1.3, -2.5], color: '#ffd29a', rim: '#ffe6bd', radius: 4.2, strength: 0.75 * pres * (0.7 + 0.3 * tr.door) }); }
    return { amb: ['#a3aede', '#727fc0', '#4b579c'], ambA: [0.74, 0.5], keys, fill: { color: '#a9b8ee', alpha: 0.35, dir: [0.8, 0.5] }, shadow: { color: '#0a0e2c', alpha: 0.36 } };
  },
  drawFar(ctx, P, t, env) {
    const { W, H } = env; const tr = trainState(env);
    drawSky(ctx, P, t, W, H);
    hills(ctx, P, -160, 2, 38, '#242e5c', '#3a4678', 1, H); hills(ctx, P, -90, 0, 20, '#1d2650', '#2f3b6c', 5, H);
    for (let i = 0; i < 14; i++) { const q = P([-70 + i * 9 + hash(i) * 6, 2.5 + hash(i * 3) * 3, -85]); ctx.fillStyle = rgba('#ffd9a0', 0.5 + 0.3 * Math.sin(t * 0.7 + i * 2)); ctx.beginPath(); ctx.arc(q[0], q[1], 1.4, 0, TAU); ctx.fill(); }
    const hz = P([0, 0, -85]); const fg = ctx.createLinearGradient(0, hz[1] - 70, 0, hz[1] + 30); fg.addColorStop(0, 'rgba(110,125,175,0)'); fg.addColorStop(0.7, 'rgba(110,125,175,0.35)'); fg.addColorStop(1, 'rgba(110,125,175,0.1)');
    ctx.fillStyle = fg; ctx.fillRect(0, hz[1] - 70, W, 100);
    for (let i = 0; i < 26; i++) { const x = -34 + i * 2.7 + hash(i * 2.2) * 1.4; const z = -13 - hash(i * 9.1) * 6; pine(ctx, P, x, z, 3.0 + hash(i * 4.4) * 2.4, '#19214a', 'rgba(150,165,210,0.45)', i); }
    poly(ctx, P, [[-60, 0, -40], [60, 0, -40], [60, 0, Z0], [-60, 0, Z0]], '#3a4675');
    for (let i = 0; i < 9; i++) { const x = -15 + i * 3.6 + hash(i * 6.6) * 1.5; if (i % 3 !== 1) pine(ctx, P, x, -6.4 - hash(i) * 2.2, 1.9 + hash(i * 3.3) * 1.5, '#131a3a', 'rgba(170,185,225,0.55)', i + 40); }
    // 背景轨道
    poly(ctx, P, [[-60, -0.3, -4.6], [60, -0.3, -4.6], [60, -0.3, Z0], [-60, -0.3, Z0]], '#2a3260');
    for (const rz of [-4.1, -3.3]) poly(ctx, P, [[-60, -0.2, rz], [60, -0.2, rz], [60, -0.2, rz + 0.07], [-60, -0.2, rz + 0.07]], '#8f9dca');
    if (tr) drawTrain(ctx, P, t, tr, W);
    drawStationHouse(ctx, P, t);
    drawGround(ctx, P, tr);
    drawLampPool(ctx, P, env.lightK ?? 1);
    drawSnow(ctx, P, t, -9, -2.5, 60, 11, [-999, -999, 1], windShift(tr), W, H);
  },
  pieces(P, t, env) {
    const k = env.lightK ?? 1;
    return [
      { z: SIGN.z, draw: (ctx) => drawSign(ctx, P, env.signName || '雾溪') },
      { z: LAMP.z, draw: (ctx) => drawLampPost(ctx, P, k) },
      { z: BENCH.z, draw: (ctx) => drawBench(ctx, P) },
    ];
  },
  drawFront(ctx, P, t, env) {
    const { W, H } = env; const lp = lampHead(P); const k = env.lightK ?? 1; const wind = windShift(trainState(env));
    drawSnow(ctx, P, t, -2.3, 2.5, 90, 23, lp, wind, W, H);
    drawLampGlow(ctx, lp, k);
    drawSnow(ctx, P, t, 3, 9, 26, 37, lp, wind, W, H);
    const fog = ctx.createLinearGradient(0, 0, 0, H); fog.addColorStop(0, 'rgba(8,10,35,0.25)'); fog.addColorStop(0.5, 'rgba(8,10,35,0)'); fog.addColorStop(1, 'rgba(10,12,40,0.35)');
    ctx.fillStyle = fog; ctx.fillRect(0, 0, W, H);
  },
};
