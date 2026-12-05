// 舞台：相机、布景（冬夜小站）、灯光合成、雪、后期。全部程序化绘制，画面是 t 的纯函数。
import { clamp, lerp, hash, fbm1, noise1, rgba, smooth, TAU, DEG, mixColor } from './math.js';
import { drawPuppet } from './draw.js';

export const W = 1280, H = 720;

// 带俯角的透视相机。cam: {x,y,z 注视点, w 画面在注视点处的可见宽度(米), dist, pitch}
export function makeCamera(c) {
  const dist = c.dist ?? 13, pitch = c.pitch ?? 5 * DEG;
  const f = (W * dist) / c.w;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fw = [0, -sp, -cp], up = [0, cp, -sp];
  const pos = [c.x - fw[0] * dist, c.y - fw[1] * dist, (c.z || 0) - fw[2] * dist];
  const P = (w) => {
    const rx = w[0] - pos[0], ry = w[1] - pos[1], rz = w[2] - pos[2];
    const depth = Math.max(0.3, rx * fw[0] + ry * fw[1] + rz * fw[2]);
    const s = f / depth;
    return [W / 2 + rx * s + (c.ox || 0), H / 2 - (ry * up[1] + rz * up[2]) * s + (c.oy || 0), s, depth];
  };
  P.cam = c; P.pos = pos; P.f = f;
  return P;
}

// ---------- 小工具 ----------
function poly(ctx, P, pts, fill, stroke) {
  ctx.beginPath(); pts.forEach((w, i) => { const q = P(w); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
}
function box(ctx, P, x0, x1, y0, y1, z, fill) { poly(ctx, P, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill); }
function shadowOn(ctx, k = 1) { ctx.shadowColor = 'rgba(5,8,25,0.45)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetX = 2 * k; ctx.shadowOffsetY = 4 * k; }
function shadowOff(ctx) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }

let _noise = null, _grainPat = null, _paper = null;
function noiseCanvas(size = 256, seed = 1, mono = true, alphaK = 1) {
  const c = new OffscreenCanvas(size, size); const x = c.getContext('2d'); const im = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = hash(i * 1.37 + seed * 91.7); const b = v > 0.5 ? 255 : 0; im.data[i * 4] = b; im.data[i * 4 + 1] = b; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = Math.abs(v - 0.5) * 2 * 255 * alphaK; }
  x.putImageData(im, 0, 0); return c;
}

export const SET = {
  lamp: { x: 2.05, z: -1.15, h: 2.45 },
  bench: { x0: -0.2, x1: 1.3, z: -0.7, h: 0.3, depth: 0.34 },
  sign: { x: -2.9, z: -1.7 },
  platform: { z0: -2.3, z1: 1.55 },
};

// ---------- 背景 ----------
function drawSky(ctx, P, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0b1030'); g.addColorStop(0.45, '#1b2452'); g.addColorStop(0.72, '#33416f'); g.addColorStop(1, '#4a5680');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 星
  const hz = P([P.cam.x, 0, -200]);
  for (let i = 0; i < 90; i++) {
    const w = [(hash(i * 3.1) - 0.5) * 420 + P.cam.x * 0.9, 8 + hash(i * 7.7) * 90, -200];
    const q = P(w); if (q[1] > hz[1] - 6) continue;
    const tw = 0.55 + 0.45 * Math.sin(t * (0.6 + hash(i) * 1.5) + i);
    ctx.fillStyle = rgba('#dfe6ff', 0.25 + 0.5 * hash(i * 1.9) * tw); const r = 0.6 + hash(i * 5.3) * 1.2;
    ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, TAU); ctx.fill();
  }
  // 月
  const m = P([-52 + P.cam.x * 0.92, 62, -200]);
  const mg = ctx.createRadialGradient(m[0], m[1], 0, m[0], m[1], 120); mg.addColorStop(0, 'rgba(220,230,255,0.35)'); mg.addColorStop(1, 'rgba(220,230,255,0)');
  ctx.fillStyle = mg; ctx.fillRect(m[0] - 130, m[1] - 130, 260, 260);
  ctx.fillStyle = '#eef1ff'; ctx.beginPath(); ctx.arc(m[0], m[1], 21, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(190,200,235,0.5)'; ctx.beginPath(); ctx.arc(m[0] - 6, m[1] - 4, 5, 0, TAU); ctx.arc(m[0] + 7, m[1] + 6, 3.4, 0, TAU); ctx.fill();
}

function hills(ctx, P, z, base, amp, col, top, seed, snowCol) {
  ctx.beginPath(); const x0 = P.cam.x - 200, x1 = P.cam.x + 200; let first = true;
  const pts = [];
  for (let x = x0; x <= x1; x += 6) { const y = base + amp * (0.5 + 0.5 * fbm1(x * 0.011, seed)) + amp * 0.3 * fbm1(x * 0.04, seed + 4); pts.push(P([x, y, z])); }
  ctx.moveTo(pts[0][0], H); for (const q of pts) ctx.lineTo(q[0], q[1]); ctx.lineTo(pts[pts.length - 1][0], H); ctx.closePath();
  const g = ctx.createLinearGradient(0, P([0, base + amp * 1.3, z])[1], 0, P([0, 0, z])[1]); g.addColorStop(0, top); g.addColorStop(1, col);
  ctx.fillStyle = g; ctx.fill();
}

function pine(ctx, P, x, z, h, col, snow, seed) {
  const b = P([x, 0, z]), s = b[2];
  ctx.fillStyle = col;
  for (let i = 0; i < 4; i++) {
    const y0 = h * (0.12 + i * 0.2), y1 = h * (0.5 + i * 0.17), wd = h * (0.26 - i * 0.05);
    ctx.beginPath(); ctx.moveTo(b[0] - wd * s, b[1] - y0 * s); ctx.quadraticCurveTo(b[0], b[1] - (y0 - 0.04 * h) * s, b[0] + wd * s, b[1] - y0 * s); ctx.lineTo(b[0] + (hash(seed + i) - 0.5) * 0.04 * h * s, b[1] - y1 * s); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = snow;
  for (let i = 0; i < 4; i++) {
    const y0 = h * (0.12 + i * 0.2), y1 = h * (0.5 + i * 0.17), wd = h * (0.26 - i * 0.05);
    ctx.beginPath(); ctx.moveTo(b[0] + wd * 0.9 * s, b[1] - (y0 + 0.01 * h) * s); ctx.quadraticCurveTo(b[0] + wd * 0.3 * s, b[1] - (y0 + (y1 - y0) * 0.35) * s, b[0], b[1] - (y1 - 0.01 * h) * s); ctx.quadraticCurveTo(b[0] + wd * 0.5 * s, b[1] - (y0 + (y1 - y0) * 0.45) * s, b[0] + wd * 0.9 * s, b[1] - (y0 + 0.01 * h) * s); ctx.fill();
  }
  ctx.fillStyle = col; ctx.fillRect(b[0] - 0.03 * h * s, b[1] - 0.14 * h * s, 0.06 * h * s, 0.14 * h * s);
}

function drawBack(ctx, P, t) {
  drawSky(ctx, P, t);
  hills(ctx, P, -160, 2, 38, '#242e5c', '#3a4678', 1);
  hills(ctx, P, -90, 0, 20, '#1d2650', '#2f3b6c', 5);
  // 远处小镇的灯
  for (let i = 0; i < 14; i++) { const q = P([-70 + i * 9 + hash(i) * 6, 2.5 + hash(i * 3) * 3, -85]); ctx.fillStyle = rgba('#ffd9a0', 0.5 + 0.3 * Math.sin(t * 0.7 + i * 2)); ctx.beginPath(); ctx.arc(q[0], q[1], 1.4, 0, TAU); ctx.fill(); }
  // 雾带
  const hz = P([0, 0, -85]); const fg = ctx.createLinearGradient(0, hz[1] - 70, 0, hz[1] + 30); fg.addColorStop(0, 'rgba(110,125,175,0)'); fg.addColorStop(0.7, 'rgba(110,125,175,0.35)'); fg.addColorStop(1, 'rgba(110,125,175,0.1)');
  ctx.fillStyle = fg; ctx.fillRect(0, hz[1] - 70, W, 100);
  // 松林
  for (let i = 0; i < 26; i++) { const x = -34 + i * 2.7 + hash(i * 2.2) * 1.4; const z = -13 - hash(i * 9.1) * 6; pine(ctx, P, x, z, 3.0 + hash(i * 4.4) * 2.4, '#19214a', 'rgba(150,165,210,0.45)', i); }
  // 远雪地
  poly(ctx, P, [[-60, 0, -40], [60, 0, -40], [60, 0, -2.3], [-60, 0, -2.3]], '#3a4675');
  for (let i = 0; i < 9; i++) { const x = -15 + i * 3.6 + hash(i * 6.6) * 1.5; if (i % 3 !== 1) pine(ctx, P, x, -5.6 - hash(i) * 2.2, 1.9 + hash(i * 3.3) * 1.5, '#131a3a', 'rgba(170,185,225,0.55)', i + 40); }
}

function drawStationHouse(ctx, P, t) {
  // 画左侧的小站房（只露一角）：墙、窗、屋檐积雪
  const z = -2.25; shadowOn(ctx);
  box(ctx, P, -9.5, -4.3, 0, 2.9, z, '#262d52');
  shadowOff(ctx);
  // 木板线
  ctx.strokeStyle = 'rgba(10,14,40,0.35)'; ctx.lineWidth = 1.2;
  for (let x = -9.2; x < -4.3; x += 0.42) { const a = P([x, 0, z]), b = P([x, 2.9, z]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  // 窗（暖光）
  const wq0 = P([-6.4, 1.05, z]), wq1 = P([-5.2, 2.15, z]);
  const gl = ctx.createRadialGradient((wq0[0] + wq1[0]) / 2, (wq0[1] + wq1[1]) / 2, 5, (wq0[0] + wq1[0]) / 2, (wq0[1] + wq1[1]) / 2, 190);
  gl.addColorStop(0, 'rgba(255,205,130,0.38)'); gl.addColorStop(1, 'rgba(255,205,130,0)');
  ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = gl; ctx.fillRect(wq0[0] - 200, wq1[1] - 200, 500, 500); ctx.globalCompositeOperation = 'source-over';
  box(ctx, P, -6.5, -5.1, 0.98, 2.22, z, '#3b3340');
  const flick = 0.92 + 0.08 * fbm1(t * 1.3, 3);
  const wg = ctx.createLinearGradient(0, wq1[1], 0, wq0[1]); wg.addColorStop(0, rgba('#ffe3a6', flick)); wg.addColorStop(1, rgba('#f2a85a', flick));
  box(ctx, P, -6.4, -5.2, 1.05, 2.15, z, wg);
  ctx.strokeStyle = '#3b3340'; ctx.lineWidth = 3; const cx = P([-5.8, 1.05, z]), cx2 = P([-5.8, 2.15, z]), cy = P([-6.4, 1.6, z]), cy2 = P([-5.2, 1.6, z]);
  ctx.beginPath(); ctx.moveTo(cx[0], cx[1]); ctx.lineTo(cx2[0], cx2[1]); ctx.moveTo(cy[0], cy[1]); ctx.lineTo(cy2[0], cy2[1]); ctx.stroke();
  // 屋檐与积雪
  shadowOn(ctx); poly(ctx, P, [[-9.8, 2.85, z], [-3.9, 2.85, z], [-3.6, 3.1, z + 0.5], [-9.8, 3.1, z + 0.5]], '#1c2244'); shadowOff(ctx);
  poly(ctx, P, [[-9.8, 3.08, z + 0.5], [-3.6, 3.08, z + 0.5], [-3.75, 3.26, z + 0.4], [-9.8, 3.3, z + 0.4]], '#aab8e0');
}

function drawFence(ctx, P) {
  const z = SET.platform.z0;
  ctx.fillStyle = '#1b2247';
  for (let x = -4.0; x < 12; x += 0.9) { const a = P([x, 0, z]), b = P([x, 0.78, z]); ctx.fillRect(a[0] - 0.045 * a[2], b[1], 0.09 * a[2], a[1] - b[1]); ctx.fillStyle = '#9fb0dc'; ctx.fillRect(a[0] - 0.05 * a[2], b[1] - 0.03 * a[2], 0.1 * a[2], 0.035 * a[2]); ctx.fillStyle = '#1b2247'; }
  for (const y of [0.34, 0.62]) { const a = P([-4.0, y, z]), b = P([12, y, z]); ctx.fillRect(a[0], a[1] - 0.035 * a[2], b[0] - a[0], 0.07 * a[2]); }
}

function drawGround(ctx, P, t) {
  const { z0, z1 } = SET.platform;
  // 站台面（雪）
  const a = P([0, 0, z0]), b = P([0, 0, z1]);
  const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, '#4c5a8c'); g.addColorStop(1, '#6878ab');
  poly(ctx, P, [[-60, 0, z0], [60, 0, z0], [60, 0, z1], [-60, 0, z1]], g);
  // 雪面的起伏与脚印感的浅斑
  for (let i = 0; i < 46; i++) { const x = -9 + hash(i * 3.3) * 18, z = z0 + 0.25 + hash(i * 5.1) * (z1 - z0 - 0.4); const q = P([x, 0, z]); ctx.fillStyle = rgba(hash(i) > 0.5 ? '#8494c6' : '#3f4b7c', 0.16); ctx.beginPath(); ctx.ellipse(q[0], q[1], (0.2 + hash(i * 2) * 0.5) * q[2], 0.035 * q[2], 0, 0, TAU); ctx.fill(); }
  // 站台边缘：黄色警示线（被雪盖了一半）+ 立面
  poly(ctx, P, [[-60, 0, z1 - 0.32], [60, 0, z1 - 0.32], [60, 0, z1 - 0.2], [-60, 0, z1 - 0.2]], 'rgba(214,170,90,0.42)');
  poly(ctx, P, [[-60, 0, z1], [60, 0, z1], [60, -0.75, z1], [-60, -0.75, z1]], '#1a2040');
  poly(ctx, P, [[-60, 0.0, z1], [60, 0.0, z1], [60, -0.07, z1], [-60, -0.07, z1]], '#93a3d4');
  // 轨道床
  poly(ctx, P, [[-60, -0.75, z1], [60, -0.75, z1], [60, -0.75, 8], [-60, -0.75, 8]], '#252c50');
  for (const rz of [2.5, 3.5]) { poly(ctx, P, [[-60, -0.62, rz], [60, -0.62, rz], [60, -0.62, rz + 0.08], [-60, -0.62, rz + 0.08]], '#9aa7d0'); poly(ctx, P, [[-60, -0.62, rz + 0.08], [60, -0.62, rz + 0.08], [60, -0.75, rz + 0.1], [-60, -0.75, rz + 0.1]], '#0f1430'); }
  for (let x = -20; x < 20; x += 0.7) poly(ctx, P, [[x, -0.74, 2.3], [x + 0.22, -0.74, 2.3], [x + 0.22, -0.74, 3.8], [x, -0.74, 3.8]], 'rgba(15,20,46,0.55)');
}

function drawLampPool(ctx, P, lightK) {
  const L = SET.lamp; const c = P([L.x - 0.5, 0, L.z + 0.75]);
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  ctx.translate(c[0], c[1]); ctx.scale(1, 0.26);
  const r = 3.6 * c[2]; const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, rgba('#ffcf8e', 0.62 * lightK)); g.addColorStop(0.45, rgba('#f0a868', 0.3 * lightK)); g.addColorStop(1, 'rgba(240,160,100,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
}

function drawBench(ctx, P) {
  const B = SET.bench; const zf = B.z + B.depth / 2, zb = B.z - B.depth / 2; const wood = '#5d4636', woodD = '#3f2e25', snow = '#b9c6ea';
  shadowOn(ctx, 0.8);
  // 腿
  for (const x of [B.x0 + 0.12, B.x1 - 0.12]) { box(ctx, P, x - 0.035, x + 0.035, 0, B.h, zb, woodD); box(ctx, P, x - 0.035, x + 0.035, 0, B.h, zf, '#2f221c'); }
  // 靠背
  for (const [y0, y1] of [[0.4, 0.5], [0.54, 0.64]]) box(ctx, P, B.x0, B.x1, y0, y1, zb - 0.02, wood);
  for (const x of [B.x0 + 0.12, B.x1 - 0.12]) box(ctx, P, x - 0.03, x + 0.03, B.h, 0.66, zb - 0.03, woodD);
  // 座面
  poly(ctx, P, [[B.x0, B.h, zb], [B.x1, B.h, zb], [B.x1, B.h, zf], [B.x0, B.h, zf]], '#6b5140');
  box(ctx, P, B.x0, B.x1, B.h - 0.04, B.h, zf, woodD);
  shadowOff(ctx);
  // 靠背上的积雪
  poly(ctx, P, [[B.x0 - 0.01, 0.64, zb - 0.02], [B.x1 + 0.01, 0.64, zb - 0.02], [B.x1, 0.675, zb - 0.02], [B.x0 + 0.3, 0.69, zb - 0.02], [B.x0, 0.67, zb - 0.02]], snow);
}

function drawSign(ctx, P, name = '雾溪') {
  const S = SET.sign; shadowOn(ctx, 0.8);
  for (const dx of [-0.5, 0.5]) box(ctx, P, S.x + dx - 0.03, S.x + dx + 0.03, 0, 1.75, S.z, '#161c3c');
  box(ctx, P, S.x - 0.72, S.x + 0.72, 1.15, 1.8, S.z + 0.01, '#e8e4d6');
  shadowOff(ctx);
  box(ctx, P, S.x - 0.72, S.x + 0.72, 1.15, 1.28, S.z + 0.01, '#2e4a86');
  const c = P([S.x, 1.56, S.z]); ctx.fillStyle = '#1c2340'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${0.3 * c[2]}px "LXGW WenKai","Noto Serif SC","Songti SC","WenQuanYi Zen Hei",serif`; ctx.fillText(name, c[0], c[1]);
  ctx.font = `${0.075 * c[2]}px sans-serif`; ctx.fillStyle = '#e8e4d6'; const c2 = P([S.x, 1.215, S.z]); ctx.fillText('W U X I', c2[0], c2[1]);
  poly(ctx, P, [[S.x - 0.74, 1.8, S.z], [S.x + 0.74, 1.8, S.z], [S.x + 0.72, 1.86, S.z], [S.x - 0.3, 1.885, S.z], [S.x - 0.72, 1.85, S.z]], '#b9c6ea');
}

function drawLampPost(ctx, P, t, lightK) {
  const L = SET.lamp; shadowOn(ctx, 0.8);
  box(ctx, P, L.x - 0.05, L.x + 0.05, 0, L.h, L.z, '#12173a');
  box(ctx, P, L.x - 0.09, L.x + 0.09, 0, 0.35, L.z, '#12173a');
  // 弯臂与灯罩
  const a = P([L.x, L.h, L.z]), b = P([L.x - 0.55, L.h + 0.12, L.z]);
  ctx.strokeStyle = '#12173a'; ctx.lineWidth = 0.07 * a[2]; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(a[0], b[1] - 0.12 * a[2], b[0], b[1]); ctx.stroke();
  ctx.fillStyle = '#12173a'; ctx.beginPath(); ctx.moveTo(b[0] - 0.24 * a[2], b[1] + 0.1 * a[2]); ctx.quadraticCurveTo(b[0], b[1] - 0.18 * a[2], b[0] + 0.24 * a[2], b[1] + 0.1 * a[2]); ctx.closePath(); ctx.fill();
  shadowOff(ctx);
  ctx.fillStyle = rgba('#fff0c8', lightK); ctx.beginPath(); ctx.ellipse(b[0], b[1] + 0.11 * a[2], 0.17 * a[2], 0.06 * a[2], 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#b9c6ea'; ctx.beginPath(); ctx.ellipse(b[0], b[1] - 0.03 * a[2], 0.2 * a[2], 0.05 * a[2], 0, Math.PI, TAU); ctx.fill();
  return [b[0], b[1] + 0.11 * a[2], a[2]];
}

function drawLampGlow(ctx, lp, t, lightK) {
  const [x, y, s] = lp; ctx.save(); ctx.globalCompositeOperation = 'screen';
  // 光锥
  const g = ctx.createLinearGradient(0, y, 0, y + 2.9 * s); g.addColorStop(0, rgba('#ffd9a0', 0.2 * lightK)); g.addColorStop(1, 'rgba(255,217,160,0)');
  ctx.filter = `blur(${0.12 * s}px)`; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x - 0.12 * s, y); ctx.lineTo(x + 0.12 * s, y); ctx.lineTo(x + 1.5 * s, y + 2.6 * s); ctx.lineTo(x - 1.9 * s, y + 2.6 * s); ctx.closePath(); ctx.fill(); ctx.filter = 'none';
  const h = ctx.createRadialGradient(x, y, 0, x, y, 1.5 * s); h.addColorStop(0, rgba('#ffe7bd', 0.75 * lightK)); h.addColorStop(0.18, rgba('#ffc98a', 0.32 * lightK)); h.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = h; ctx.beginPath(); ctx.arc(x, y, 1.5 * s, 0, TAU); ctx.fill();
  ctx.restore();
}

function drawSuitcase(ctx, P, x, z) {
  shadowOn(ctx, 0.7);
  const a = P([x - 0.17, 0, z]), b = P([x + 0.17, 0.46, z]);
  ctx.fillStyle = '#7b4a3a'; rr(ctx, a[0], b[1], b[0] - a[0], a[1] - b[1], 0.04 * a[2]); ctx.fill();
  shadowOff(ctx);
  ctx.fillStyle = '#5e372b'; ctx.fillRect(a[0], b[1] + 0.13 * a[2], b[0] - a[0], 0.03 * a[2]); ctx.fillRect(a[0], b[1] + 0.3 * a[2], b[0] - a[0], 0.03 * a[2]);
  ctx.strokeStyle = '#3a221b'; ctx.lineWidth = 0.025 * a[2]; ctx.beginPath(); ctx.moveTo(a[0] + 0.12 * a[2], b[1]); ctx.quadraticCurveTo((a[0] + b[0]) / 2, b[1] - 0.12 * a[2], b[0] - 0.12 * a[2], b[1]); ctx.stroke();
  ctx.fillStyle = '#d7b46a'; for (const k of [0.06, 0.34]) { ctx.fillRect(a[0] + k * a[2], b[1] + 0.06 * a[2], 0.03 * a[2], 0.05 * a[2]); }
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

// ---------- 雪 ----------
function drawSnow(ctx, P, t, zMin, zMax, n, seed, lp) {
  for (let i = 0; i < n; i++) {
    const h1 = hash(i * 3.17 + seed), h2 = hash(i * 7.31 + seed), h3 = hash(i * 1.73 + seed), h4 = hash(i * 9.9 + seed);
    const z = lerp(zMin, zMax, h2); const sp = 0.45 + h3 * 0.5; const top = 6;
    const y = top - ((t * sp + h4 * top) % top);
    const x = P.cam.x + (h1 - 0.5) * 16 + Math.sin(t * (0.4 + h3) + h4 * 9) * 0.25 + t * 0.12 % 16;
    const xx = ((x - P.cam.x + 8) % 16 + 16) % 16 - 8 + P.cam.x;
    const q = P([xx, y, z]); if (q[0] < -20 || q[0] > W + 20 || q[1] < -20 || q[1] > H + 20) continue;
    const r = (0.012 + h3 * 0.012) * q[2];
    // 靠近灯的雪片更亮更暖
    const d = Math.hypot(q[0] - lp[0], q[1] - lp[1] - 1.2 * lp[2]) / (2.2 * lp[2]); const lit = clamp(1 - d);
    const col = mixColor('#cfd8f5', '#ffe2b0', lit);
    if (r > 5) { const g = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r * 1.6); g.addColorStop(0, rgba(col, 0.32)); g.addColorStop(1, rgba(col, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q[0], q[1], r * 1.6, 0, TAU); ctx.fill(); }
    else { ctx.fillStyle = rgba(col, 0.45 + 0.5 * lit); ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(0.7, r), 0, TAU); ctx.fill(); }
  }
}

// ---------- 角色合成（受光、纸质、投影） ----------
const _layers = {};
export function setResolution(scale) { for (const k in _layers) delete _layers[k]; _scale = scale; }
let _scale = 1;
function layerS(name) { if (!_layers[name]) { const c = new OffscreenCanvas(Math.round(W * _scale), Math.round(H * _scale)); const x = c.getContext('2d'); _layers[name] = [c, x]; } const [c, x] = _layers[name]; x.setTransform(_scale, 0, 0, _scale, 0, 0); return [c, x]; }

function drawActorLit(P, A, st, t, lp, lightK, extra) {
  const [cc, cx] = layerS('char'); cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.clearRect(0, 0, cc.width, cc.height); cx.restore();
  cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 1;
  drawPuppet(cx, A.body, A.look, st.sk, P, st.face, extra);
  const feet = P([st.P.x, 0, st.P.z]); const head = P(st.sk.head);
  // 纸纹
  if (!_paper) _paper = noiseCanvas(256, 7, true, 0.9);
  cx.globalCompositeOperation = 'source-atop'; cx.globalAlpha = 0.05; cx.fillStyle = cx.createPattern(_paper, 'repeat'); cx.fillRect(0, 0, W, H); cx.globalAlpha = 1;
  // 夜色环境（冷）+ 灯光（暖）
  const L = SET.lamp; const dWorld = Math.hypot(st.P.x - (L.x - 0.5), st.P.z - (L.z + 0.6)); const lit = clamp(1.25 - dWorld / 3.4) * lightK;
  const mid = [(feet[0] + head[0]) / 2, (feet[1] + head[1]) / 2];
  let dx = lp[0] - mid[0], dy = lp[1] - mid[1]; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  const span = 0.75 * feet[2];
  const [lc, lx] = layerS('light');
  const tint = (fillFn, mode, alpha) => {
    lx.save(); lx.setTransform(1, 0, 0, 1, 0, 0); lx.globalCompositeOperation = 'source-over'; lx.clearRect(0, 0, lc.width, lc.height); lx.restore();
    lx.globalCompositeOperation = 'source-over'; fillFn(lx);
    lx.save(); lx.setTransform(1, 0, 0, 1, 0, 0); lx.globalCompositeOperation = 'destination-in'; lx.drawImage(cc, 0, 0); lx.restore();
    cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = mode; cx.globalAlpha = alpha; cx.drawImage(lc, 0, 0); cx.restore();
  };
  // 冷色压暗：背光一侧更重
  tint((x) => { const g = x.createLinearGradient(mid[0] + dx * span, mid[1] + dy * span, mid[0] - dx * span, mid[1] - dy * span); g.addColorStop(0, rgba('#a3aede', 1)); g.addColorStop(0.55, rgba('#727fc0', 1)); g.addColorStop(1, rgba('#4b579c', 1)); x.fillStyle = g; x.fillRect(0, 0, W, H); }, 'multiply', lerp(0.74, 0.5, lit));
  // 暖光：朝灯一侧
  tint((x) => { const g = x.createLinearGradient(mid[0] + dx * span, mid[1] + dy * span, mid[0] - dx * span * 0.6, mid[1] - dy * span * 0.6); g.addColorStop(0, rgba('#ffc58a', 1)); g.addColorStop(0.5, rgba('#f2a15e', 0.45)); g.addColorStop(1, rgba('#f2a15e', 0)); x.fillStyle = g; x.fillRect(0, 0, W, H); }, 'soft-light', 0.95 * lit);
  tint((x) => { const g = x.createLinearGradient(mid[0] + dx * span, mid[1] + dy * span, mid[0], mid[1]); g.addColorStop(0, rgba('#ffb877', 0.55)); g.addColorStop(1, rgba('#ffb877', 0)); x.fillStyle = g; x.fillRect(0, 0, W, H); }, 'screen', 0.3 * lit);
  // 轮廓光：剪影减去沿"背光方向"偏移的自己
  const [rc, rx] = layerS('rim');
  rx.save(); rx.setTransform(1, 0, 0, 1, 0, 0); rx.globalCompositeOperation = 'source-over'; rx.clearRect(0, 0, rc.width, rc.height); rx.drawImage(cc, 0, 0);
  rx.globalCompositeOperation = 'destination-out'; const off = 0.011 * feet[2] * _scale; rx.drawImage(cc, -dx * off, -dy * off);
  rx.globalCompositeOperation = 'source-in'; rx.fillStyle = '#ffe0b0'; rx.fillRect(0, 0, rc.width, rc.height); rx.restore();
  cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = 'source-atop'; cx.globalAlpha = 0.6 * lit; cx.drawImage(rc, 0, 0); cx.restore();
  // 月光冷轮廓（背灯一侧，弱）
  rx.save(); rx.setTransform(1, 0, 0, 1, 0, 0); rx.globalCompositeOperation = 'source-over'; rx.clearRect(0, 0, rc.width, rc.height); rx.drawImage(cc, 0, 0);
  rx.globalCompositeOperation = 'destination-out'; rx.drawImage(cc, off * 0.8, off * 0.5);
  rx.globalCompositeOperation = 'source-in'; rx.fillStyle = '#a9b8ee'; rx.fillRect(0, 0, rc.width, rc.height); rx.restore();
  cx.save(); cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalCompositeOperation = 'source-atop'; cx.globalAlpha = 0.35; cx.drawImage(rc, 0, 0); cx.restore();

  // 地面投影：把剪影压扁、朝背灯方向倒在地上
  const lampG = P([L.x - 0.5, 0, L.z]); let vx = (feet[0] - lampG[0]), vy = (feet[1] - lampG[1]); const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl;
  const [sc, sx] = layerS('shadow'); sx.save(); sx.setTransform(1, 0, 0, 1, 0, 0); sx.globalCompositeOperation = 'source-over'; sx.clearRect(0, 0, sc.width, sc.height); sx.drawImage(cc, 0, 0); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#0a0e2c'; sx.fillRect(0, 0, sc.width, sc.height); sx.restore();
  const k = 0.5 + 0.25 * clamp(dWorld / 3); const sxk = vx * k * 1.2, syk = Math.max(0.12, vy * k * 0.5 + 0.16);
  return { cc, feet, sxk, syk, lit, sc };
}

export function renderScene(ctx, t, S) {
  // S: {cam, actors:[{A, st, props}], props, lightK, subtitle, scale}
  const P = makeCamera(S.cam); const lightK = S.lightK ?? 1;
  const mainCtx = ctx; const dof = clamp((3.4 - S.cam.w) / 1.6) * 5.5; // 近景时背景虚化
  let bgC = null;
  if (dof > 0.3) { const [c, x] = layerS('bg'); bgC = c; ctx = x; }
  ctx.save();
  drawBack(ctx, P, t);
  drawStationHouse(ctx, P, t);
  drawFence(ctx, P);
  drawGround(ctx, P, t);
  drawLampPool(ctx, P, lightK);
  drawSnow(ctx, P, t, -9, -2.5, 60, 11, [-999, -999, 1]);
  if (bgC) { // 远景层到此为止：模糊后贴回主画布，之后的中景保持清晰
    ctx.restore(); ctx = mainCtx; ctx.save(); ctx.filter = `blur(${dof}px)`; ctx.drawImage(bgC, 0, 0, bgC.width, bgC.height, 0, 0, W, H); ctx.filter = 'none';
  }
  drawSign(ctx, P);
  const lp = drawLampPost(ctx, P, t, lightK);
  drawBench(ctx, P);
  if (S.suitcase) drawSuitcase(ctx, P, S.suitcase[0], S.suitcase[1]);
  // 角色（远的先画）
  const list = S.actors.filter((a) => a.st.on > 0.01).sort((a, b) => a.st.P.z - b.st.P.z);
  for (const a of list) drawActorLitPass(ctx, P, a, t, lp, lightK);
  drawSnow(ctx, P, t, -2.3, 2.5, 90, 23, lp);
  drawLampGlow(ctx, lp, t, lightK);
  drawSnow(ctx, P, t, 3, 9, 26, 37, lp);
  // 大气：上暗下雾
  const fog = ctx.createLinearGradient(0, 0, 0, H); fog.addColorStop(0, 'rgba(8,10,35,0.25)'); fog.addColorStop(0.5, 'rgba(8,10,35,0)'); fog.addColorStop(1, 'rgba(10,12,40,0.35)');
  ctx.fillStyle = fog; ctx.fillRect(0, 0, W, H);
  // 暗角
  const vg = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.35, W / 2, H * 0.52, H * 0.95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(3,4,18,0.62)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  // 颗粒
  if (!_noise) _noise = noiseCanvas(256, 3, true, 1);
  const fi = Math.floor(t * 12); ctx.globalAlpha = 0.055; ctx.globalCompositeOperation = 'overlay';
  ctx.save(); ctx.translate(-hash(fi) * 256, -hash(fi * 3.3) * 256); ctx.fillStyle = ctx.createPattern(_noise, 'repeat'); ctx.fillRect(0, 0, W + 256, H + 256); ctx.restore();
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  return P;
}

function drawActorLitPass(ctx, P, a, t, lp, lightK) {
  const { cc, feet, sxk, syk, lit, sc } = drawActorLit(P, a.A, a.st, t, lp, lightK, a.extra);
  // 投影
  ctx.save(); ctx.globalAlpha = 0.36 * lerp(0.45, 1, lit); ctx.filter = `blur(${2.4}px)`;
  ctx.transform(1, 0, -sxk, -syk, sxk * feet[1], feet[1] + syk * feet[1]);
  ctx.drawImage(sc, 0, 0, sc.width, sc.height, 0, 0, W, H); ctx.restore();
  // 脚下接触阴影
  ctx.save(); ctx.fillStyle = 'rgba(8,10,40,0.35)'; ctx.beginPath(); ctx.ellipse(feet[0], feet[1] + 2, 0.2 * feet[2], 0.045 * feet[2], 0, 0, TAU); ctx.fill(); ctx.restore();
  ctx.drawImage(cc, 0, 0, cc.width, cc.height, 0, 0, W, H);
}

// 字幕（画在画布上，导出视频时也在）
export function drawSubtitle(ctx, sub) {
  if (!sub || !sub.text) return; const a = sub.alpha ?? 1; ctx.save(); ctx.globalAlpha = a;
  ctx.font = '500 36px "LXGW WenKai","Noto Serif SC","Songti SC","WenQuanYi Zen Hei",serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const y = H - 70; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(6,8,28,0.75)'; ctx.lineJoin = 'round'; ctx.strokeText(sub.text, W / 2, y);
  ctx.fillStyle = '#f6efe0'; ctx.fillText(sub.text, W / 2, y); ctx.restore();
}
