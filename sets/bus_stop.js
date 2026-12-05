// 布景：雨夜公交站（梧桐里站）。全部程序化绘制，画面是 (t, env) 的纯函数。
// 初夏傍晚转夜的小雨：蓝紫色的湿街道 + 马路对面小店的暖橙 / 粉色灯光。
// 舞台提示：bus（公交车自右进站、开门）、bus_leave（关门、向左驶离）、rain_stop（雨渐停）。
import { clamp, lerp, hash, fbm1, rgba, TAU, mixColor, smooth } from '../engine/math.js';

const Z0 = -2.2, ZF = 6;                 // 人行道后沿（路缘，马路在它后面）；前沿一直铺到画外
const ROAD_Y = -0.15, RZ1 = -7.6, FZ = -8.8; // 马路路面高度；对面路缘；对面店铺立面
const LAMP = { x: -0.42, z: -1.93, y: 2.3 };  // 灯笼式路灯，立在路缘边（灯头中心高度 y）
const SH = { x0: 0.15, x1: 2.5, zb: -1.42, zf: -0.1, yb: 2.2, yf: 2.38 }; // 候车亭顶棚：前沿略高，镜头看得见被灯带照亮的底面
const BENCH = { x0: 0.95, x1: 2.35, z: -1.0, h: 0.3, depth: 0.34 };
const SIGN = { x: -1.78, z: -1.96 };        // 站牌杆也贴着路缘，演员站在路缘边时不会被它挡住
const DOOR_X = -1.05;                    // 公交车停稳后前门正对的位置
const BUS = { z: -3.75, len: 9.4, top: 2.55, arrive: 6.0, from: 26, doorC: 1.0, accel: 1.7 };
const BUS_L = DOOR_X - BUS.doorC;        // 停稳时车头（左端）的 x
const BWIN = [[1.68, 2.74], [2.86, 3.92], [4.04, 4.86], [6.04, 7.1], [7.22, 8.28], [8.4, 9.12]];
const SLANT = 0.13;                      // 雨丝的倾斜（往下落时向左漂）
const FONT = '"LXGW WenKai","Noto Serif SC","Songti SC","WenQuanYi Zen Hei",serif';
const MOON = [36, 9.6, -200];                // 雨停后从花店屋顶上露出来的月亮（远处楼群在这个方向留了个缺口）
const PUDDLES = [
  { x: -2.5, z: 0.74, rx: 0.62, rz: 0.2 }, { x: 0.5, z: 1.95, rx: 1.05, rz: 0.3 }, { x: 2.95, z: 0.55, rx: 0.42, rz: 0.14 },
  { x: -0.95, z: -1.96, rx: 0.55, rz: 0.1 }, { x: -3.7, z: 2.5, rx: 0.9, rz: 0.3 }, { x: 3.7, z: 2.3, rx: 0.8, rz: 0.26 }, { x: 1.55, z: 0.72, rx: 0.3, rz: 0.1 },
];
// 对面的光源（用于路面 / 人行道 / 水洼里的倒影）
const FAR_LIGHTS = [
  { x: -4.92, w: 2.6, col: '#ffb060', a: 1.0 }, { x: -7.2, w: 0.45, col: '#ffc27a', a: 0.55 }, { x: -4.3, w: 0.8, col: '#ff7fb0', a: 0.45 },
  { x: 2.8, w: 2.8, col: '#ff9cc2', a: 0.95 }, { x: 5.3, w: 0.45, col: '#ffb6a8', a: 0.5 }, { x: 4.58, w: 0.4, col: '#9ff0d8', a: 0.3 },
  { x: -10.7, w: 0.3, col: '#ffd29a', a: 0.6 }, { x: 7.4, w: 0.3, col: '#ffd29a', a: 0.6 }, { x: -2.93, w: 0.25, col: '#ffcf90', a: 0.35 },
];

function poly(ctx, P, pts, fill) { ctx.beginPath(); pts.forEach((w, i) => { const q = P(w); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
function box(ctx, P, x0, x1, y0, y1, z, fill) { poly(ctx, P, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill); }
function rr(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function rrW(ctx, P, x0, x1, y0, y1, z, r, fill) { const a = P([x0, y1, z]), b = P([x1, y0, z]); rr(ctx, a[0], a[1], b[0] - a[0], b[1] - a[1], r * a[2]); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
function vgrad(ctx, P, y0, y1, z, c0, c1) { const g = ctx.createLinearGradient(0, P([0, y1, z])[1], 0, P([0, y0, z])[1]); g.addColorStop(0, c1); g.addColorStop(1, c0); return g; }
function shadowOn(ctx, k = 1) { ctx.shadowColor = 'rgba(6,5,26,0.45)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetX = 2 * k; ctx.shadowOffsetY = 4 * k; }
function shadowOff(ctx) { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
// 柔光晕（调用前自行设好 screen 混合）
function glow(ctx, x, y, r, col, a, kx = 1, ky = 1) {
  if (a <= 0.004 || r < 1) return; ctx.save(); ctx.translate(x, y); ctx.scale(kx, ky);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(0.35, rgba(col, a * 0.42)); g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
}

// —— 状态：雨势与公交车（都是 env.cue 的闭式函数；画面与灯光共用）——
export function rainState(env) { const tau = env.cue ? env.cue('rain_stop') : -1; const dry = tau < 0 ? 0 : smooth(clamp(tau / 6)); return { dry, rain: 1 - dry }; }
export function busState(env) {
  const tau = env.cue ? env.cue('bus') : -1; if (tau < 0) return null;
  const A = BUS.arrive, u = clamp(tau / A);
  let x = BUS.from * Math.pow(1 - u, 2.2), speed = tau < A ? -(BUS.from * 2.2 * Math.pow(1 - u, 1.2)) / A : 0; // 自右向左，速度为负；约 2.8 秒时车头进画
  let door = smooth(clamp((tau - A - 0.5) / 1.0)), leaving = false;
  const tl0 = env.cue('bus_leave');
  if (tl0 >= 0) { const tl = Math.min(tl0, tau - A - 0.3);           // 没停稳之前不会走
    if (tl > 0) { leaving = true; door = Math.min(door, 1 - smooth(clamp(tl / 0.9))); const s = Math.max(0, tl - 1.2); x = -0.5 * BUS.accel * s * s; speed = -BUS.accel * s; } }
  return { tau, x, speed, door, leaving, stopped: tau >= A && speed === 0, gone: x < -40, front: BUS_L + x };
}

// —— 天空与远处楼群 ——
function drawSky(ctx, P, t, W, H, dry) {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, mixc('#141138', '#1a1c4c', dry)); g.addColorStop(0.55, mixc('#2b2262', '#2c2f70', dry)); g.addColorStop(1, mixc('#62437f', '#55508f', dry));
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  if (dry > 0.02) { // 云开：月亮和几颗星
    const m = P(MOON);
    for (let i = 0; i < 40; i++) { const q = P([(hash(i * 3.1) - 0.5) * 300 + P.cam.x * 0.93, 6 + hash(i * 7.7) * 40, -200]); ctx.fillStyle = rgba('#e6e2ff', dry * (0.3 + 0.5 * hash(i * 1.9)) * (0.6 + 0.4 * Math.sin(t * (0.6 + hash(i)) + i))); ctx.beginPath(); ctx.arc(q[0], q[1], 0.6 + hash(i * 5.3), 0, TAU); ctx.fill(); }
    ctx.globalCompositeOperation = 'screen'; glow(ctx, m[0], m[1], 150, '#cfd4ff', 0.4 * dry); ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = rgba('#f3f0ff', dry); ctx.beginPath(); ctx.arc(m[0], m[1], 17, 0, TAU); ctx.fill();
  }
  // 雨云：缓慢漂移的暗团
  for (let i = 0; i < 9; i++) {
    const x = ((i * 47 + t * 0.9 + hash(i) * 30) % 300) - 150 + P.cam.x * 0.93; const q = P([x, 16 + hash(i * 4.3) * 34, -200]); const r = 90 + hash(i * 2.9) * 90;
    ctx.save(); ctx.translate(q[0], q[1]); ctx.scale(1.9, 0.5); const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, r); const a = 0.55 * (1 - 0.8 * dry);
    cg.addColorStop(0, rgba('#1a1540', a)); cg.addColorStop(1, 'rgba(26,21,64,0)'); ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
  }
}
function mixc(a, b, k) { return rgba(mixColor(a, b, k)); }
function drawSkyline(ctx, P, t, W, H) {
  for (let i = 0; i < 18; i++) {
    const zz = -38 - hash(i * 5.7) * 52, x = -85 + i * 10 + hash(i * 3.3) * 5, w = 6 + hash(i * 2.1) * 6, h = 9 + hash(i * 8.3) * 17;
    if ((13 * (x + w)) / (13 - zz) > 1.7 && (13 * x) / (13 - zz) < 2.7) continue;                      // 给月亮留的缺口
    const a = P([x, 0, zz]), b = P([x + w, h, zz]); if (b[0] < 0 || a[0] > W) continue;
    ctx.fillStyle = mixc('#2a2360', '#3d3074', hash(i * 1.3)); ctx.fillRect(a[0], b[1], b[0] - a[0], a[1] - b[1]);
    const cols = Math.floor(w / 1.3), rows = Math.floor(h / 1.5); const ww = 0.55 * a[2] + 0.6, wh = 0.7 * a[2] + 0.6;
    for (let c = 0; c < cols; c++) for (let r = 1; r < rows; r++) { const hh = hash(i * 31.7 + c * 7.1 + r * 3.3); if (hh > 0.3) continue; const q = P([x + 0.5 + c * 1.3, 1.0 + r * 1.5, zz]); if (q[0] < -4 || q[0] > W) continue;
      ctx.fillStyle = rgba(hh < 0.05 ? '#ff9fc0' : hh < 0.2 ? '#ffc88a' : '#ffe2b0', 0.45 + 0.35 * hash(hh * 91)); ctx.fillRect(q[0], q[1], ww, wh); }
  }
  // 楼群底部的水汽
  const hz = P([0, 2, -60]); const fg = ctx.createLinearGradient(0, hz[1] - 90, 0, hz[1] + 40); fg.addColorStop(0, 'rgba(98,67,127,0)'); fg.addColorStop(1, 'rgba(98,67,127,0.5)'); ctx.fillStyle = fg; ctx.fillRect(0, hz[1] - 90, W, 130);
}

// —— 马路对面：一排小楼，咖啡馆（暖橙）与花店（粉），中间一条暗巷 ——
function litWin(ctx, P, x0, x1, y0, y1, z, cTop, cBot, a = 1) { box(ctx, P, x0, x1, y0, y1, z, vgrad(ctx, P, y0, y1, z, rgba(cBot, a), rgba(cTop, a))); }
function aptWindows(ctx, P, x0, x1, h, seed, t) {
  for (let fl = 0; fl * 1.35 + 3.0 < h - 0.5; fl++) for (let x = x0 + 0.55; x < x1 - 1.0; x += 1.45) {
    const hh = hash(seed * 17.3 + fl * 5.1 + x * 3.7); const y = 3.0 + fl * 1.35;
    box(ctx, P, x, x + 0.66, y, y + 0.92, FZ, '#1c193f');
    if (hh < 0.34 && seed !== 2) { litWin(ctx, P, x + 0.05, x + 0.61, y + 0.05, y + 0.87, FZ, hh < 0.07 ? '#e79ab8' : '#f2c78c', hh < 0.07 ? '#c97896' : '#d9925a', 0.5 + 0.2 * hash(hh * 7));
      box(ctx, P, x + 0.05, x + 0.05 + 0.2 + 0.2 * hash(hh * 3), y + 0.05, y + 0.87, FZ, 'rgba(90,50,70,0.35)'); box(ctx, P, x + 0.315, x + 0.345, y + 0.05, y + 0.87, FZ, '#1c193f'); }
  }
}
function awning(ctx, P, x0, x1, yTop, yBot, cA, cB) {
  const n = Math.round((x1 - x0) / 0.42), w = (x1 - x0) / n, zf = FZ + 0.55;
  for (let i = 0; i < n; i++) { const xa = x0 + i * w, xb = xa + w; poly(ctx, P, [[xa, yTop, FZ], [xb, yTop, FZ], [xb, yBot, zf], [xa, yBot, zf]], i % 2 ? cA : cB);
    const q = P([xa + w / 2, yBot, zf]); ctx.beginPath(); ctx.arc(q[0], q[1], w / 2 * q[2], 0, Math.PI); ctx.fill(); }
}
function neonText(ctx, P, x, y, size, text, col, a) {
  const q = P([x, y, FZ]); ctx.save(); ctx.font = `700 ${size * q[2]}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = rgba(col, 0.95 * a); ctx.shadowBlur = size * q[2] * 0.55; ctx.fillStyle = rgba(mixColor(col, '#ffffff', 0.6), a); ctx.fillText(text, q[0], q[1]); ctx.restore();
}
function tree(ctx, P, t, x, z) { // 对面人行道上的一棵梧桐
  const sway = Math.sin(t * 0.8) * 0.02 + Math.sin(t * 2.1 + 1) * 0.008;
  box(ctx, P, x - 0.08, x + 0.08, 0, 2.5, z, '#18163a'); poly(ctx, P, [[x - 0.06, 2.0, z], [x + 0.02, 2.0, z], [x + 0.6, 2.8, z], [x + 0.48, 2.85, z]], '#18163a'); poly(ctx, P, [[x - 0.02, 2.2, z], [x + 0.06, 2.2, z], [x - 0.45, 2.9, z], [x - 0.57, 2.85, z]], '#18163a');
  const blobs = [[-0.6, 2.8, 0.48], [0.1, 2.7, 0.42], [0.7, 2.9, 0.46], [-0.3, 3.3, 0.6], [0.4, 3.4, 0.58], [-0.85, 3.3, 0.4], [0.95, 3.35, 0.4], [0.05, 3.85, 0.55]];
  blobs.forEach(([dx, y, r], i) => { const q = P([x + dx + sway * (y - 1.5), y, z]); ctx.fillStyle = i % 3 === 0 ? '#1c3a4a' : i % 3 === 1 ? '#183042' : '#214250'; ctx.beginPath(); ctx.arc(q[0], q[1], r * q[2], 0, TAU); ctx.fill(); });
  // 最外侧的叶丛被两边店铺的光勾了一点亮
  ctx.lineWidth = 1.5; for (const [i, a0, a1, c] of [[0, 0.6, 1.05, 'rgba(255,180,110,0.3)'], [5, 0.7, 1.2, 'rgba(255,180,110,0.22)'], [2, -0.05, 0.4, 'rgba(255,150,195,0.26)'], [6, -0.2, 0.3, 'rgba(255,150,195,0.2)']]) { const [dx, y, r] = blobs[i]; const q = P([x + dx + sway * (y - 1.5), y, z]); ctx.strokeStyle = c; ctx.beginPath(); ctx.arc(q[0], q[1], r * q[2] - 1, Math.PI * a0, Math.PI * a1); ctx.stroke(); }
}
function drawFarSide(ctx, P, t, env, rs) {
  const { W, H } = env; const z = FZ; const cx = P.cam.x;
  // 巷子深处
  poly(ctx, P, [[-6, 0, -30], [1, 0, -30], [1, 0, FZ], [-6, 0, FZ]], '#272252');
  box(ctx, P, -5.2, 0.2, 0, 3.3, -17, '#2b2559'); poly(ctx, P, [[-5.4, 3.3, -17], [0.4, 3.3, -17], [-0.4, 4.1, -17], [-4.6, 4.1, -17]], '#221d4a');
  litWin(ctx, P, -2.5, -2.1, 1.9, 2.45, -17, '#f2c78c', '#d9925a', 0.6);
  // 一排小楼
  const B = [[-18, -9.6, 5.4, '#2a2556', 1], [-9.6, -3.05, 2.9, '#3b2e63', 0], [-1.75, 0.55, 4.3, '#272352', 2], [0.55, 6.5, 2.75, '#2c3068', 0], [6.5, 12.6, 5.0, '#292455', 3], [12.6, 21, 3.5, '#30295c', 4]];
  for (const [x0, x1, h, col, seed] of B) {
    const a = P([x0, 0, z]), b = P([x1, h, z]); if (b[0] < -20 || a[0] > W + 20) continue;
    const g = ctx.createLinearGradient(0, b[1], 0, a[1]); g.addColorStop(0, rgba(mixColor(col, '#141034', 0.35))); g.addColorStop(1, col); ctx.fillStyle = g; ctx.fillRect(a[0], b[1], b[0] - a[0], a[1] - b[1]);
    box(ctx, P, x0 - 0.06, x1 + 0.06, h, h + 0.14, z, rgba(mixColor(col, '#8f86c8', 0.25)));        // 女儿墙压顶
    box(ctx, P, x0, x1, 0, 0.32, z, rgba(mixColor(col, '#0f0c2c', 0.4)));                          // 墙脚
    if (seed) { aptWindows(ctx, P, x0, x1, h, seed, t);
      // 底层：卷帘门
      const sx0 = x0 + 0.35, sx1 = Math.min(x1 - 0.35, x0 + 2.6); box(ctx, P, sx0, sx1, 0, 2.05, z, rgba(mixColor(col, '#0f0c2c', 0.3)));
      ctx.strokeStyle = 'rgba(120,112,180,0.12)'; ctx.lineWidth = 1; for (let y = 0.2; y < 2.0; y += 0.18) { const p0 = P([sx0, y, z]), p1 = P([sx1, y, z]); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); } }
  }
  // 咖啡馆（暖橙）
  { const fl = 0.93 + 0.07 * fbm1(t * 1.1, 3); const w0 = -6.3, w1 = -3.55;
    box(ctx, P, w0 - 0.1, w1 + 0.1, 1.08, 2.32, z, '#241c44');
    litWin(ctx, P, w0, w1, 1.16, 2.24, z, '#ffd692', '#ee9550', fl);
    box(ctx, P, w0, w1, 1.16, 1.46, z, 'rgba(120,60,50,0.42)');                                     // 半截窗帘：压暗窗子下沿
    for (const [hx, hr] of [[-5.75, 0.13], [-5.2, 0.12]]) { const q = P([hx, 1.3, z]); ctx.fillStyle = 'rgba(58,30,48,0.7)'; ctx.beginPath(); ctx.arc(q[0], q[1] - 0.2 * q[2], hr * q[2], 0, TAU); ctx.fill(); ctx.fillRect(q[0] - 0.17 * q[2], q[1] - 0.1 * q[2], 0.34 * q[2], 0.24 * q[2]); }
    for (const px of [-5.85, -5.0]) { const q = P([px, 2.02, z]); ctx.fillStyle = 'rgba(70,36,40,0.8)'; ctx.fillRect(q[0] - 0.5, q[1] - 0.22 * q[2], 1, 0.22 * q[2]); ctx.fillStyle = rgba('#fff3c8', 0.95 * fl); ctx.beginPath(); ctx.arc(q[0], q[1], 0.05 * q[2], 0, TAU); ctx.fill(); }
    ctx.strokeStyle = '#241c44'; ctx.lineWidth = 2; for (const mx of [-5.38, -4.47]) { const p0 = P([mx, 1.16, z]), p1 = P([mx, 2.24, z]); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); }
    box(ctx, P, w0 - 0.2, w1 + 0.2, 1.0, 1.1, z, '#4a3a70');                                        // 窗台
    box(ctx, P, -7.65, -6.75, 0, 1.98, z, '#2a1f44'); litWin(ctx, P, -7.48, -6.92, 1.3, 1.8, z, '#ffd692', '#f0a35c', 0.85 * fl); // 门：只有上部一小块玻璃
    awning(ctx, P, w0 - 0.35, w1 + 0.3, 2.72, 2.4, '#8a4458', '#b9a2b4');
    const nf = (0.86 + 0.14 * fbm1(t * 2.3, 5)) * (fbm1(t * 0.9, 9) > 0.62 ? 0.55 : 1);             // 窗里的霓虹字，偶尔暗一下
    rrW(ctx, P, -4.5, -3.62, 1.7, 2.16, z, 0.05, 'rgba(52,22,58,0.82)'); neonText(ctx, P, -4.06, 1.93, 0.32, '咖啡', '#ff5f9e', nf);
  }
  // 巷口：墙上的小壁灯，路边一棵梧桐
  { const q = P([-2.93, 2.05, z]); ctx.fillStyle = '#1c183c'; ctx.fillRect(q[0] - 0.1 * q[2], q[1] - 0.1 * q[2], 0.2 * q[2], 0.06 * q[2]); ctx.fillStyle = '#ffe2b0'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.055 * q[2], 0, TAU); ctx.fill(); }
  tree(ctx, P, t, -2.4, z + 0.75);
  // 花店（粉）
  { box(ctx, P, 1.2, 4.4, 1.08, 2.35, z, '#221f4c');
    litWin(ctx, P, 1.3, 4.3, 1.16, 2.27, z, '#ffa9cc', '#f7b48c', 0.95);
    // 窗内的花：深色剪影 + 零星花色
    for (let i = 0; i < 11; i++) { const fx = 1.5 + i * 0.26 + hash(i * 3.1) * 0.08, fh = 0.2 + hash(i * 5.3) * 0.26; const q = P([fx, 1.16, z]); const s = q[2];
      ctx.strokeStyle = 'rgba(52,30,70,0.85)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] + (hash(i) - 0.5) * 0.06 * s, q[1] - fh * s); ctx.stroke();
      ctx.fillStyle = 'rgba(58,34,78,0.88)'; ctx.beginPath(); ctx.arc(q[0] + (hash(i) - 0.5) * 0.06 * s, q[1] - fh * s, (0.09 + hash(i * 7.7) * 0.06) * s, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(48,28,66,0.9)'; ctx.fillRect(q[0] - 0.08 * s, q[1] - 0.1 * s, 0.16 * s, 0.1 * s);
      if (hash(i * 9.1) > 0.4) { ctx.fillStyle = rgba(hash(i * 2.3) > 0.5 ? '#fff0f4' : '#ffd1dd', 0.8); ctx.beginPath(); ctx.arc(q[0] + (hash(i) - 0.5) * 0.06 * s + 0.03 * s, q[1] - fh * s - 0.03 * s, 0.028 * s, 0, TAU); ctx.fill(); } }
    for (const hx of [1.75, 2.8, 3.85]) { const q = P([hx, 2.27, z]); const s = q[2]; ctx.fillStyle = 'rgba(52,36,80,0.85)'; ctx.fillRect(q[0] - 0.5, q[1], 1, 0.16 * s); ctx.beginPath(); ctx.ellipse(q[0], q[1] + 0.24 * s, 0.17 * s, 0.12 * s, 0, 0, TAU); ctx.fill(); }
    ctx.strokeStyle = '#221f4c'; ctx.lineWidth = 2; for (const mx of [2.3, 3.3]) { const p0 = P([mx, 1.16, z]), p1 = P([mx, 2.27, z]); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); }
    box(ctx, P, 1.1, 4.5, 1.0, 1.1, z, '#444a86');
    box(ctx, P, 4.85, 5.75, 0, 1.98, z, '#22224c'); litWin(ctx, P, 5.02, 5.58, 1.3, 1.8, z, '#ffb3cf', '#f5a58e', 0.8);
    awning(ctx, P, 0.95, 4.65, 2.7, 2.44, '#3c5878', '#42607f');                                     // 素色雨棚：别和近处的候车亭顶棚搅在一起
    // 霓虹小花（薄荷色，安静地亮着）
    const q = P([4.58, 1.92, z]); const s = q[2]; ctx.save(); ctx.strokeStyle = 'rgba(190,255,236,0.9)'; ctx.shadowColor = 'rgba(120,240,205,0.9)'; ctx.shadowBlur = 0.16 * s; ctx.lineWidth = Math.max(1.2, 0.028 * s); ctx.beginPath();
    for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU - Math.PI / 2; ctx.moveTo(q[0] + Math.cos(a) * 0.105 * s + 0.07 * s, q[1] + Math.sin(a) * 0.105 * s); ctx.arc(q[0] + Math.cos(a) * 0.105 * s, q[1] + Math.sin(a) * 0.105 * s, 0.07 * s, 0, TAU); }
    ctx.stroke(); ctx.restore();
    // 门口的花桶
    for (let i = 0; i < 6; i++) { const bx = 1.0 + i * 0.52 + hash(i * 4.1) * 0.1, bz = z + 0.35 + hash(i * 2.2) * 0.2; const q2 = P([bx, 0, bz]); const s2 = q2[2];
      ctx.fillStyle = '#1e1c44'; ctx.fillRect(q2[0] - 0.13 * s2, q2[1] - 0.3 * s2, 0.26 * s2, 0.3 * s2);
      for (let k = 0; k < 5; k++) { ctx.fillStyle = rgba(['#c96a96', '#e8a1b8', '#d9c2e8', '#b85a7c', '#f1d0b8'][(i + k) % 5], 0.7); ctx.beginPath(); ctx.arc(q2[0] + (hash(i * 7 + k) - 0.5) * 0.3 * s2, q2[1] - (0.36 + hash(i + k * 3.3) * 0.2) * s2, 0.07 * s2, 0, TAU); ctx.fill(); } }
  }
  // 对面的路灯
  for (const lx of [-10.7, 7.4]) { box(ctx, P, lx - 0.04, lx + 0.04, 0, 2.6, z + 0.9, '#15122f'); const q = P([lx, 2.66, z + 0.9]); ctx.fillStyle = '#ffe9c0'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.09 * q[2], 0, TAU); ctx.fill(); }
  // 对面人行道、路缘、马路
  poly(ctx, P, [[-70, 0, FZ], [70, 0, FZ], [70, 0, RZ1], [-70, 0, RZ1]], '#37316c');
  poly(ctx, P, [[-70, 0, RZ1], [70, 0, RZ1], [70, ROAD_Y, RZ1], [-70, ROAD_Y, RZ1]], '#443f86');
  const ra = P([0, ROAD_Y, RZ1]), rb = P([0, ROAD_Y, Z0]); const rg = ctx.createLinearGradient(0, ra[1], 0, rb[1]); rg.addColorStop(0, '#2a2560'); rg.addColorStop(1, '#201c4c');
  poly(ctx, P, [[-70, ROAD_Y, RZ1], [70, ROAD_Y, RZ1], [70, ROAD_Y, Z0], [-70, ROAD_Y, Z0]], rg);
  for (let x = Math.floor((cx - 14) / 3) * 3; x < cx + 14; x += 3) poly(ctx, P, [[x, ROAD_Y, -5.5], [x + 1.4, ROAD_Y, -5.5], [x + 1.4, ROAD_Y, -5.38], [x, ROAD_Y, -5.38]], 'rgba(196,190,240,0.2)');
  // 光晕 + 湿路面上的倒影
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  const gq = (x, y, r, col, a, kx = 1, ky = 1) => { const q = P([x, y, z]); if (q[0] < -r * q[2] * kx || q[0] > W + r * q[2] * kx) return; glow(ctx, q[0], q[1], r * q[2], col, a, kx, ky); };
  gq(-4.92, 1.75, 2.6, '#ffae62', 0.4, 1.3, 0.85); gq(2.8, 1.75, 2.7, '#ff8fbd', 0.36, 1.35, 0.85);
  gq(-4.02, 1.93, 0.9, '#ff5fa0', 0.3, 1.3, 0.8); gq(4.58, 1.92, 0.7, '#7df0cd', 0.22);
  gq(-7.2, 1.55, 0.9, '#ffb870', 0.3); gq(5.3, 1.55, 0.9, '#ff9cb8', 0.26); gq(-2.93, 2.05, 0.9, '#ffcf90', 0.34);
  for (const lx of [-10.7, 7.4]) { const q = P([lx, 2.66, z + 0.9]); glow(ctx, q[0], q[1], 1.2 * q[2], '#ffd49a', 0.6); }
  const yTop = P([0, 0, FZ])[1], yBot = P([0, 0, Z0])[1];
  for (let i = 0; i < FAR_LIGHTS.length; i++) { const L = FAR_LIGHTS[i]; const q = P([L.x, 0, FZ]); const w = L.w * q[2]; if (q[0] < -w || q[0] > W + w) continue; streak(ctx, t, q[0], yTop, yBot + 4, w, L.col, 0.5 * L.a, i * 3.7 + 1, 0.08, rs.rain, 0.9, 0.7); }
  ctx.restore();
  // 夜雨的水汽：把对面压远一点
  const hz = ctx.createLinearGradient(0, P([0, 3.4, z])[1], 0, yBot); hz.addColorStop(0, 'rgba(44,34,98,0.34)'); hz.addColorStop(0.7, 'rgba(60,46,118,0.2)'); hz.addColorStop(1, 'rgba(70,56,130,0.1)');
  ctx.fillStyle = hz; ctx.fillRect(0, 0, W, yBot);
}
// 湿地上的倒影：一串被雨打碎的横向水光（圆头短线，分两档亮度批量描）。dens: 每一行出现水光的概率
function streak(ctx, t, sx, y0, y1, w, col, a, seed, fadeIn = 0.15, rain = 1, pow = 0.9, dens = 0.6) {
  if (a < 0.015 || y1 - y0 < 3) return; const n = Math.max(3, Math.ceil((y1 - y0) / 4.6)); const hgt = (y1 - y0) / n; const B = [[], []];
  for (let i = 0; i < n; i++) { if (hash(i * 11.3 + seed * 1.7) > dens) continue; const u = (i + 0.5) / n; const e = Math.min(1, u / fadeIn) * Math.pow(1 - u, pow) * (0.45 + 0.55 * hash(i * 7.7 + seed * 3)); if (e < 0.1) continue;
    const wob = (Math.sin(t * 1.9 + i * 1.7 + seed * 5) + Math.sin(t * 3.1 + i * 0.9 + seed)) * 0.5 * (0.35 + 0.65 * rain);
    const ww = Math.max(2, w * (0.3 + 0.7 * hash(i * 3.1 + seed)) * (1 + u * 0.5)); const x = sx + wob * w * 0.1 + (hash(i * 5.3 + seed) - 0.5) * w * 0.25;
    B[e > 0.42 ? 1 : 0].push(x - ww / 2, y0 + (i + 0.2 + 0.6 * hash(i * 2.9 + seed)) * hgt, x + ww / 2); }
  ctx.lineCap = 'round'; ctx.lineWidth = clamp(hgt * 0.5, 1.3, 2.6);
  B.forEach((b, k) => { if (!b.length) return; ctx.strokeStyle = rgba(col, (k ? 0.85 : 0.38) * a); ctx.beginPath(); for (let j = 0; j < b.length; j += 3) { ctx.moveTo(b[j], b[j + 1]); ctx.lineTo(b[j + 2], b[j + 1]); } ctx.stroke(); });
}

// —— 公交车（背景马路，自右向左进站，减速停稳，开前门）——
function drawBeams(ctx, P, t, bs, rain, W) {
  const hx = bs.front + 0.04, hy = 0.42; const q = P([hx, hy, BUS.z]); if (q[0] < -60) return;
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  const bk = 0.6 + 0.4 * clamp(-bs.speed / 4);                                                      // 停站时近光
  // 车还在画外：右边先亮起来
  { const ap = clamp(1 - (q[0] - W) / (16 * q[2])) * clamp(-bs.speed / 5); const gy = P([0, 0.3, BUS.z])[1]; glow(ctx, Math.min(q[0], W + 5 * q[2]), gy, 7.5 * q[2], '#ffe9c0', 0.36 * ap, 1, 0.42); }
  if (q[0] > W + 9 * q[2]) { ctx.restore(); return; }
  // 路面上的光斑
  { const p0 = P([hx, ROAD_Y, BUS.z + 0.3]), p1 = P([hx, ROAD_Y, BUS.z - 2.3]), p2 = P([hx - 9, ROAD_Y, BUS.z - 3.2]), p3 = P([hx - 9, ROAD_Y, BUS.z + 1.2]);
    const g = ctx.createLinearGradient(p0[0], 0, p2[0], 0); g.addColorStop(0, 'rgba(255,236,196,0.34)'); g.addColorStop(0.4, 'rgba(255,226,176,0.13)'); g.addColorStop(1, 'rgba(255,226,176,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath(); ctx.fill(); }
  for (const [dz, a] of [[-2.05, 0.3 * bk], [0, 0.46 * bk]]) { // 远侧灯、近侧灯
    const z = BUS.z + dz; const p0 = P([hx, hy + 0.08, z]), p1 = P([hx, hy - 0.08, z]), p2 = P([hx - 8.5, ROAD_Y + 0.02, z]), p3 = P([hx - 8.5, hy + 1.25, z]);
    const g = ctx.createLinearGradient(p0[0], 0, p2[0], 0); g.addColorStop(0, rgba('#fff4da', a)); g.addColorStop(0.3, rgba('#ffe8bc', a * 0.42)); g.addColorStop(1, 'rgba(255,228,180,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath(); ctx.fill();
    const lq = P([hx, hy, z]); glow(ctx, lq[0], lq[1], 1.15 * lq[2], '#fff1d0', 0.85 * (dz ? 0.6 : 1));
  }
  // 光柱里的雨丝：位置固定在世界里，被灯扫到才亮
  if (rain > 0.02) { const B = [[], [], []];
    for (let i = 0; i < 90; i++) { const h1 = hash(i * 3.17 + 71), h2 = hash(i * 7.31 + 71), h3 = hash(i * 1.73 + 71), h4 = hash(i * 9.9 + 71);
      const d = (((hx - h1 * 8.5) % 8.5) + 8.5) % 8.5; const x = hx - d, z = BUS.z + lerp(-2.4, 0.7, h2); const yT = hy + 0.1 + d * 0.15, span = yT - ROAD_Y; const v = 7 + h3 * 3;
      const y = yT - ((t * v + h4 * 7) % span); const al = Math.pow(1 - d / 8.5, 1.4) * rain * (0.5 + 0.5 * bk); if (al < 0.05) continue; const L = 0.2 + 0.1 * h3;
      const a0 = P([x + L * SLANT, y + L, z]), a1 = P([x, y, z]); if (a1[0] < -10 || a1[0] > W + 10) continue; B[al > 0.55 ? 2 : al > 0.25 ? 1 : 0].push(a0[0], a0[1], a1[0], a1[1]); }
    B.forEach((b, k) => { if (!b.length) return; ctx.strokeStyle = rgba('#fff2d2', [0.22, 0.45, 0.8][k]); ctx.lineWidth = 1 + k * 0.25; ctx.beginPath(); for (let j = 0; j < b.length; j += 4) { ctx.moveTo(b[j], b[j + 1]); ctx.lineTo(b[j + 2], b[j + 3]); } ctx.stroke(); }); }
  ctx.restore();
}
function drawBus(ctx, P, t, bs, env, rain) {
  const { W } = env; const z = BUS.z; const x0 = bs.front, x1 = x0 + BUS.len;
  const a = P([x0, 0, z]), b = P([x1, 0, z]); if (b[0] < -80) { return; }
  drawBeams(ctx, P, t, bs, rain, W); if (a[0] > W + 80) return;
  const bob = bs.speed === 0 ? Math.sin(t * 33) * 0.002 : Math.sin(t * 8.5) * 0.007 * clamp(-bs.speed / 6);
  const Y = (y) => y + bob; const s = a[2];
  // 车底的暗影、车轮
  poly(ctx, P, [[x0 - 0.1, ROAD_Y, z + 0.35], [x1 + 0.1, ROAD_Y, z + 0.35], [x1 + 0.1, ROAD_Y, z - 2.3], [x0 - 0.1, ROAD_Y, z - 2.3]], 'rgba(8,6,28,0.5)');
  for (const wx of [2.25, 7.35]) { const q = P([x0 + wx, ROAD_Y + 0.36, z]); ctx.fillStyle = '#0d0b22'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.36 * q[2], 0, TAU); ctx.fill(); ctx.fillStyle = '#3a3766'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.15 * q[2], 0, TAU); ctx.fill();
    const ang = -(bs.x / 0.36); ctx.strokeStyle = '#0d0b22'; ctx.lineWidth = 1.5; ctx.beginPath(); for (let k = 0; k < 3; k++) { const aa = ang + k * TAU / 3; ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] + Math.cos(aa) * 0.15 * q[2], q[1] + Math.sin(aa) * 0.15 * q[2]); } ctx.stroke(); }
  // 车身
  rrW(ctx, P, x0, x1, Y(0.1), Y(BUS.top), z, 0.2, vgrad(ctx, P, 0.1, BUS.top, z, '#22386a', '#2c4a82'));
  rrW(ctx, P, x0 + 0.5, x1 - 0.3, Y(BUS.top - 0.03), Y(BUS.top + 0.1), z, 0.05, '#18264c'); rrW(ctx, P, x0 + 3.2, x0 + 5.6, Y(BUS.top + 0.08), Y(BUS.top + 0.26), z, 0.06, '#1c2c56');
  box(ctx, P, x0 + 0.02, x1 - 0.02, Y(0.4), Y(0.58), z, '#d9705e'); box(ctx, P, x0 + 0.02, x1 - 0.02, Y(0.6), Y(0.63), z, '#e9dcc4'); // 腰线放低，避开演员头部的高度
  box(ctx, P, x0 + 0.02, x1 - 0.02, Y(0.1), Y(0.2), z, '#16234a');
  for (const wx of [2.25, 7.35]) { const q = P([x0 + wx, Y(ROAD_Y + 0.4), z]); ctx.fillStyle = '#131c3e'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.46 * q[2], Math.PI, TAU); ctx.fill(); }
  rrW(ctx, P, x0 + 0.08, x1 - 0.12, Y(1.2), Y(2.03), z, 0.08, '#121838');                            // 车窗带
  // 侧窗：起雾的暖光 + 乘客剪影
  const win = (wx0, wx1, y0, y1, k) => litWin(ctx, P, x0 + wx0, x0 + wx1, Y(y0), Y(y1), z, '#ffe2a8', '#f0a862', k);
  box(ctx, P, x0 + 0.14, x0 + 0.46, Y(1.28), Y(1.95), z, '#2a3a6c'); { const q = P([x0 + 0.34, Y(1.5), z]); ctx.fillStyle = 'rgba(14,16,40,0.8)'; ctx.beginPath(); ctx.arc(q[0], q[1], 0.1 * s, 0, TAU); ctx.fill(); } // 驾驶位
  BWIN.forEach(([w0, w1], i) => { win(w0, w1, 1.28, 1.95, 0.9);
    for (let k = 0; k < 2; k++) { if (hash(i * 3.3 + k * 1.7 + 0.5) < 0.45) continue; const q = P([x0 + w0 + 0.25 + k * 0.5 + hash(i * 7 + k) * 0.12, Y(1.28), z]); ctx.fillStyle = 'rgba(72,40,44,0.5)'; ctx.beginPath(); ctx.arc(q[0], q[1] - 0.2 * s, 0.115 * s, 0, TAU); ctx.fill(); ctx.fillRect(q[0] - 0.15 * s, q[1] - 0.11 * s, 0.3 * s, 0.11 * s); }
    box(ctx, P, x0 + w0, x0 + w1, Y(1.28), Y(1.48), z, 'rgba(255,244,226,0.13)'); });
  box(ctx, P, x0 + 1.6, x0 + 9.15, Y(1.88), Y(1.91), z, 'rgba(255,248,224,0.75)');                    // 车厢顶灯
  // 车门：前门会开
  [[0.55, 1.45, bs.door], [4.98, 5.9, 0]].forEach(([d0, d1, o]) => { const c = (d0 + d1) / 2, hw = (d1 - d0) / 2;
    box(ctx, P, x0 + d0, x0 + d1, Y(0.14), Y(1.98), z, '#141d40');
    if (o > 0.02) { litWin(ctx, P, x0 + c - hw * 0.92 * o, x0 + c + hw * 0.92 * o, Y(0.16), Y(1.94), z, '#ffdc9c', '#e99a56', 1);
      box(ctx, P, x0 + c - hw * 0.92 * o, x0 + c + hw * 0.92 * o, Y(0.16), Y(0.34), z, 'rgba(120,64,40,0.55)'); box(ctx, P, x0 + c - 0.012, x0 + c + 0.012, Y(0.5), Y(1.6), z, 'rgba(90,50,40,0.6)'); }
    const lw = hw * 0.92 * (1 - o) / 1; if (lw > 0.02) for (const sg of [-1, 1]) { const e = x0 + c + sg * hw * 0.94; const i0 = e - sg * lw * 0.94; win(Math.min(e, i0) - x0 + (sg > 0 ? 0.02 : 0), Math.max(e, i0) - x0 - (sg < 0 ? 0.02 : 0), 0.62, 1.86, 0.85); } });
  // 线路牌
  rrW(ctx, P, x0 + 1.75, x0 + 2.75, Y(2.08), Y(2.33), z, 0.04, '#0f1228'); { const q = P([x0 + 2.25, Y(2.2), z]); ctx.fillStyle = '#ffbe5a'; ctx.font = `700 ${0.2 * s}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('7 路', q[0], q[1]); }
  // 车灯与光晕
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  for (const [w0, w1] of BWIN) { const q = P([x0 + (w0 + w1) / 2, Y(1.6), z]); if (q[0] < -300 || q[0] > W + 300) continue; glow(ctx, q[0], q[1], 1.5 * s, '#ffc078', 0.2, 1.3, 0.8); }
  if (bs.door > 0.02) { const q = P([x0 + 1.0, Y(1.0), z]); glow(ctx, q[0], q[1], 2.2 * s, '#ffcf8e', 0.42 * bs.door, 0.8, 1.1); }
  { const q = P([x1 - 0.02, Y(0.75), z]); glow(ctx, q[0], q[1], (bs.speed === 0 ? 0.9 : 0.6) * s, '#ff4a4a', bs.speed === 0 && !bs.leaving ? 0.9 : 0.6); }
  ctx.restore();
  { const q = P([x0 + 0.03, Y(0.42), z]); ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.ellipse(q[0], q[1], 0.05 * s, 0.09 * s, 0, 0, TAU); ctx.fill(); const r = P([x1 - 0.03, Y(0.75), z]); ctx.fillStyle = '#ff6a5a'; ctx.fillRect(r[0] - 0.05 * s, r[1] - 0.12 * s, 0.05 * s, 0.24 * s); }
  // 车轮带起的水雾
  const sp = clamp(-bs.speed / 8); if (sp > 0.03) for (const wx of [2.25, 7.35]) for (let k = 0; k < 6; k++) { const q = P([x0 + wx + 0.3 + k * 0.32, ROAD_Y + 0.12 + k * 0.05 + 0.05 * Math.sin(t * 9 + k), z + 0.1]); ctx.fillStyle = rgba('#c9c4f0', 0.16 * sp * (1 - k / 6)); ctx.beginPath(); ctx.ellipse(q[0], q[1], (0.22 + k * 0.06) * q[2], (0.12 + k * 0.03) * q[2], 0, 0, TAU); ctx.fill(); }
}

// —— 近处人行道：湿地砖、路缘、盲道、灯光倒影、水洼 ——
function puddlePath(ctx, P, p) {
  const q = P([p.x, 0, p.z]); const ry = Math.abs(P([p.x, 0, p.z + p.rz])[1] - q[1]); const rx = p.rx * q[2];
  ctx.beginPath(); ctx.ellipse(q[0], q[1], rx, ry, 0, 0, TAU); ctx.moveTo(q[0] + rx * 1.05, q[1] + ry * 0.2); ctx.ellipse(q[0] + rx * 0.5, q[1] + ry * 0.25, rx * 0.55, ry * 0.8, 0, 0, TAU);
  return [q, rx, ry];
}
function drawSidewalk(ctx, P, t, env, bs, rs) {
  const { W, H } = env; const k = env.lightK ?? 1; const cx = P.cam.x;
  const a = P([0, 0, Z0]); const g = ctx.createLinearGradient(0, a[1], 0, Math.max(a[1] + 10, H)); g.addColorStop(0, '#39346f'); g.addColorStop(0.45, '#433d80'); g.addColorStop(1, '#342f6a');
  poly(ctx, P, [[-70, 0, Z0], [70, 0, Z0], [70, 0, ZF], [-70, 0, ZF]], g);
  // 地砖缝
  ctx.strokeStyle = 'rgba(20,16,56,0.3)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let z = Z0 + 0.62; z < 3.6; z += 0.62) { const p0 = P([cx - 12, 0, z]), p1 = P([cx + 12, 0, z]); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); }
  for (let x = Math.floor((cx - 9) / 0.62) * 0.62; x < cx + 9; x += 0.62) { const p0 = P([x, 0, Z0 + 0.62]), p1 = P([x, 0, 3.6]); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); }
  ctx.stroke();
  // 斑驳的湿痕
  for (let i = 0; i < 40; i++) { const x = -9 + hash(i * 3.3) * 18, z = Z0 + 0.5 + hash(i * 5.1) * 5; const q = P([x, 0, z]); if (q[0] < -80 || q[0] > W + 80) continue; ctx.fillStyle = rgba(hash(i) > 0.5 ? '#7a74c4' : '#1c1848', 0.13); ctx.beginPath(); ctx.ellipse(q[0], q[1], (0.25 + hash(i * 2) * 0.6) * q[2], 0.04 * q[2], 0, 0, TAU); ctx.fill(); }
  // 路缘石 + 盲道
  poly(ctx, P, [[-70, 0, Z0], [70, 0, Z0], [70, 0, Z0 + 0.17], [-70, 0, Z0 + 0.17]], '#5b5798');
  poly(ctx, P, [[-70, 0, Z0], [70, 0, Z0], [70, 0, Z0 + 0.04], [-70, 0, Z0 + 0.04]], '#9690d2');
  poly(ctx, P, [[-70, 0, Z0 + 0.3], [70, 0, Z0 + 0.3], [70, 0, Z0 + 0.52], [-70, 0, Z0 + 0.52]], 'rgba(226,172,88,0.3)');
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  // 公交车窗光、门光洒在人行道上
  if (bs && !bs.gone) { const x0 = bs.front; const spots = BWIN.map(([w0, w1]) => [x0 + (w0 + w1) / 2, w1 - w0, 0.42]); spots.push([x0 + 1.0, 0.86, 0.32 + 1.0 * bs.door], [x0 + 5.44, 0.86, 0.3]);
    for (const [sx, w, kk] of spots) { const p0 = P([sx - w / 2, 0, Z0]), p1 = P([sx + w / 2, 0, Z0]), p2 = P([sx + w / 2 + 0.3, 0, Z0 + 2.1]), p3 = P([sx - w / 2 - 0.3, 0, Z0 + 2.1]); if (p1[0] < -60 || p0[0] > W + 60) continue;
      const gg = ctx.createLinearGradient(0, p0[1], 0, p2[1]); gg.addColorStop(0, rgba('#ffc98a', 0.36 * kk)); gg.addColorStop(1, 'rgba(255,200,140,0)');
      ctx.fillStyle = gg; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath(); ctx.fill(); } }
  // 路灯、候车亭灯的光池
  { const c = P([LAMP.x, 0, LAMP.z + 1.0]); glow(ctx, c[0], c[1], 3.3 * c[2], '#ffc98a', 0.6 * k, 1, 0.25); const c2 = P([1.3, 0, -0.75]); glow(ctx, c2[0], c2[1], 1.7 * c2[2], '#ffd9c4', 0.3 * k, 1, 0.22); }
  // 倒影：竖直拖长、被雨点打碎
  const refl = reflList(P, env, bs, k);
  for (const r of refl) streak(ctx, t, r.sx, a[1] + 2, H + 6, r.w, r.col, r.a * 0.4, r.seed, 0.06, rs.rain, 0.6, r.d ?? 0.3);
  if (rs.dry > 0.02) { const mg = ctx.createLinearGradient(0, a[1], 0, H); mg.addColorStop(0, rgba('#8f9ae8', 0.16 * rs.dry)); mg.addColorStop(1, rgba('#8f9ae8', 0.04 * rs.dry)); ctx.fillStyle = mg; ctx.fillRect(0, a[1], W, H - a[1]); } // 云开后的月色
  ctx.restore();
  // 水洼：更暗、更亮、更像镜子
  for (let i = 0; i < PUDDLES.length; i++) { const p = PUDDLES[i]; const [q, rx, ry] = puddlePath(ctx, P, p); if (q[0] + rx * 1.2 < 0 || q[0] - rx > W || q[1] - ry > H) continue;
    ctx.fillStyle = 'rgba(14,11,44,0.62)'; ctx.fill(); ctx.save(); ctx.clip(); ctx.globalCompositeOperation = 'screen';
    const sg = ctx.createLinearGradient(0, q[1] - ry, 0, q[1] + ry); sg.addColorStop(0, rgba(mixColor('#6a5aa8', '#8f9ae0', rs.dry), 0.34)); sg.addColorStop(1, 'rgba(106,90,168,0.05)'); ctx.fillStyle = sg; ctx.fillRect(q[0] - rx * 1.2, q[1] - ry, rx * 2.4, ry * 2);
    for (const r of refl) { if (r.sx + r.w < q[0] - rx * 1.2 || r.sx - r.w > q[0] + rx * 1.2) continue; streak(ctx, t, r.sx, q[1] - ry, q[1] + ry * 1.1, r.w * 1.1, r.col, Math.min(0.85, r.a * 1.15), r.seed + 9, 0.02, rs.rain, 0.3, 0.95); }
    if (i === 1 && rs.dry > 0.02) { const mx = q[0] + rx * 0.42 + Math.sin(t * 1.3) * 1.5, my = q[1] + ry * 0.05; glow(ctx, mx, my, rx * 0.5, '#cfd4ff', 0.3 * rs.dry, 1, ry / rx * 1.6); ctx.fillStyle = rgba('#f3f0ff', 0.9 * rs.dry); ctx.beginPath(); ctx.ellipse(mx, my, rx * 0.085, Math.max(2, ry * 0.3), 0, 0, TAU); ctx.fill(); } // 水洼里的月亮
    ctx.restore();
    ctx.strokeStyle = 'rgba(190,182,250,0.4)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(q[0], q[1], rx, ry, 0, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
  }
}
// 近处地面要映出的光源（屏幕 x、宽度、颜色、强度）
function reflList(P, env, bs, k) {
  const out = []; const W = env.W; let bx0 = 1e9, bx1 = -1e9;
  if (bs && !bs.gone) { bx0 = P([bs.front, 0, BUS.z])[0]; bx1 = P([bs.front + BUS.len, 0, BUS.z])[0]; }
  FAR_LIGHTS.forEach((L, i) => { const q = P([L.x, 0, FZ]); if (q[0] < -200 || q[0] > W + 200) return; const hid = q[0] > bx0 && q[0] < bx1; if (!hid && L.a >= 0.45) out.push({ sx: q[0], w: L.w * q[2] * 1.15, col: L.col, a: 0.6 * L.a, seed: i * 3.7 + 1 }); });
  if (bs && !bs.gone) { BWIN.forEach(([w0, w1], i) => { const q = P([bs.front + (w0 + w1) / 2, 0, BUS.z]); if (q[0] > -200 && q[0] < W + 200) out.push({ sx: q[0], w: (w1 - w0) * q[2], col: '#ffc078', a: 0.5, seed: 40 + i }); });
    if (bs.door > 0.02) { const q = P([bs.front + 1.0, 0, BUS.z]); out.push({ sx: q[0], w: 0.9 * q[2], col: '#ffd08e', a: 0.8 * bs.door, seed: 50, d: 0.6 }); } }
  const l = P([LAMP.x, 0, LAMP.z]); out.push({ sx: l[0], w: 0.5 * l[2], col: '#ffc98a', a: 1.0 * k, seed: 60, d: 0.6 });
  const s = P([1.3, 0, SH.zb]); out.push({ sx: s[0], w: 1.3 * s[2], col: '#ffd9c4', a: 0.3 * k, seed: 61 });
  return out;
}
// 雨点落地的涟漪
function drawRipples(ctx, P, t, env, rain) {
  const { W, H } = env; const n = Math.round(60 * rain); ctx.lineWidth = 1;
  for (let i = 0; i < n; i++) { const T = 0.7 + hash(i * 2.3) * 0.6; const ph = (t + hash(i * 5.1) * T) / T; const c = Math.floor(ph), u = ph - c;
    let x, z; if (i % 3 === 0) { const p = PUDDLES[(i / 3 | 0) % PUDDLES.length]; x = p.x + (hash(i * 13.1 + c * 7.3) - 0.5) * p.rx * 1.5; z = p.z + (hash(i * 3.7 + c * 11.9) - 0.5) * p.rz * 1.2; }
    else { x = (hash(i * 13.1 + c * 7.3) - 0.5) * 16 + Math.round(P.cam.x / 4) * 4; z = lerp(Z0 + 0.15, 3.3, hash(i * 3.7 + c * 11.9)); if (x > SH.x0 && x < SH.x1 && z > SH.zb && z < SH.zf) continue; }
    const q = P([x, 0, z]); if (q[0] < -20 || q[0] > W + 20 || q[1] > H + 10) continue; const ky = clamp(P.pos[1] / q[3], 0.08, 0.4); const r = (0.025 + 0.14 * u) * q[2];
    ctx.strokeStyle = rgba('#d6d0ff', (i % 3 === 0 ? 0.6 : 0.36) * (1 - u) * (1 - u)); ctx.beginPath(); ctx.ellipse(q[0], q[1], r, r * ky, 0, 0, TAU); ctx.stroke();
    if (u < 0.2) { ctx.fillStyle = rgba('#e8e4ff', 0.55 * (1 - u / 0.2)); ctx.fillRect(q[0] - 0.6, q[1] - (0.02 + 0.25 * u) * q[2], 1.2, 0.03 * q[2] + 1); }
  }
}

// —— 雨丝：按亮度分桶后批量描线 ——
// o: { n, z0, z1, seed, a, lw, len, top, lights:[[sx,sy,r]], skipRoof, mask:[x0,y0,x1,y1] }
function drawRain(ctx, P, t, env, o) {
  const { W, H } = env; const n = Math.round(o.n * o.rain); if (n < 1) return; const B = [[], [], [], []]; const top = o.top ?? 5.2;
  for (let i = 0; i < n; i++) {
    const h1 = hash(i * 3.17 + o.seed), h2 = hash(i * 7.31 + o.seed), h3 = hash(i * 1.73 + o.seed), h4 = hash(i * 9.9 + o.seed);
    const z = lerp(o.z0, o.z1, h2), v = 7.5 + h3 * 3.5; const fall = (t * v + h4 * top * 3.3) % top; const y = top - fall - 0.4;
    let x = h1 * 16 - fall * SLANT; x = (((x - P.cam.x + 8) % 16) + 16) % 16 - 8 + P.cam.x;
    if (o.skipRoof && x > SH.x0 && x < SH.x1 && z > SH.zb && z < SH.zf && y < SH.yf) continue;
    const L = (o.len ?? 0.3) * (0.7 + 0.6 * h3); const q0 = P([x + L * SLANT, y + L, z]), q1 = P([x, y, z]);
    if (q1[0] < -20 || q1[0] > W + 20 || q0[1] > H + 10 || q1[1] < -10) continue;
    if (o.mask && q1[0] > o.mask[0] && q1[0] < o.mask[2] && q1[1] > o.mask[1] && q1[1] < o.mask[3]) continue;
    let lit = 0; if (o.lights) for (const l of o.lights) { const d = Math.hypot(q1[0] - l[0], q1[1] - l[1]) / l[2]; if (d < 1) lit = Math.max(lit, 1 - d); }
    B[lit > 0.6 ? 3 : lit > 0.25 ? 2 : h3 > 0.5 ? 1 : 0].push(q0[0], q0[1], q1[0], q1[1]);
  }
  const styles = [rgba('#bcbcf4', o.a * 0.6), rgba('#cfd0ff', o.a), rgba('#ffdcb0', Math.min(1, o.a * 1.8)), rgba('#ffe9c8', Math.min(1, o.a * 2.8))];
  ctx.lineCap = 'round';
  B.forEach((b, k) => { if (!b.length) return; ctx.strokeStyle = styles[k]; ctx.lineWidth = (o.lw ?? 1) * (k === 3 ? 1.25 : 1); ctx.beginPath(); for (let j = 0; j < b.length; j += 4) { ctx.moveTo(b[j], b[j + 1]); ctx.lineTo(b[j + 2], b[j + 3]); } ctx.stroke(); });
}

// —— 站台上的东西（要和演员按深度互相遮挡）——
function drawSignPost(ctx, P, name) {
  const S = SIGN; shadowOn(ctx, 0.8);
  box(ctx, P, S.x - 0.03, S.x + 0.03, 0, 2.02, S.z, '#15143a'); box(ctx, P, S.x - 0.08, S.x + 0.08, 0, 0.1, S.z, '#15143a');
  const c = P([S.x, 2.02, S.z]); const s = c[2];
  ctx.fillStyle = '#c9584c'; ctx.beginPath(); ctx.arc(c[0], c[1], 0.27 * s, 0, TAU); ctx.fill(); shadowOff(ctx);
  ctx.fillStyle = '#ece3d0'; ctx.beginPath(); ctx.arc(c[0], c[1], 0.21 * s, 0, TAU); ctx.fill();
  // 公交车图形
  ctx.fillStyle = '#2b3a78'; rr(ctx, c[0] - 0.13 * s, c[1] - 0.1 * s, 0.26 * s, 0.17 * s, 0.03 * s); ctx.fill(); ctx.fillStyle = '#ece3d0'; ctx.fillRect(c[0] - 0.1 * s, c[1] - 0.07 * s, 0.2 * s, 0.06 * s);
  ctx.fillStyle = '#2b3a78'; ctx.beginPath(); ctx.arc(c[0] - 0.07 * s, c[1] + 0.085 * s, 0.028 * s, 0, TAU); ctx.arc(c[0] + 0.07 * s, c[1] + 0.085 * s, 0.028 * s, 0, TAU); ctx.fill();
  // 站名牌
  shadowOn(ctx, 0.6); box(ctx, P, S.x - 0.3, S.x + 0.3, 1.36, 1.68, S.z + 0.01, '#ddd5c4'); shadowOff(ctx);
  box(ctx, P, S.x - 0.3, S.x + 0.3, 1.36, 1.45, S.z + 0.01, '#2b3a78');
  const c1 = P([S.x, 1.565, S.z]); ctx.fillStyle = '#1e1c44'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${0.15 * s}px ${FONT}`; ctx.fillText(name, c1[0], c1[1]);
  const c2 = P([S.x, 1.405, S.z]); ctx.font = `${0.06 * s}px sans-serif`; ctx.fillStyle = '#ddd5c4'; ctx.fillText('7 路 · 往河滨', c2[0], c2[1]);
  // 时刻表
  box(ctx, P, S.x - 0.17, S.x + 0.17, 0.62, 0.98, S.z + 0.01, '#242a62'); for (let i = 0; i < 4; i++) box(ctx, P, S.x - 0.12, S.x + (i % 2 ? 0.04 : 0.12), 0.9 - i * 0.07, 0.915 - i * 0.07, S.z + 0.01, 'rgba(190,194,240,0.3)');
  // 湿亮的高光
  box(ctx, P, S.x + 0.012, S.x + 0.026, 0.1, 2.0, S.z, 'rgba(255,200,150,0.35)');
}
function lampHead(P) { return P([LAMP.x, LAMP.y, LAMP.z]); }
function drawLampPost(ctx, P, t, env, rs) {
  const L = LAMP; const k = (env.lightK ?? 1) * (0.97 + 0.03 * fbm1(t * 1.3, 2)); const q = lampHead(P); const s = q[2];
  shadowOn(ctx, 0.8);
  box(ctx, P, L.x - 0.04, L.x + 0.04, 0, L.y - 0.2, L.z, '#14133a'); box(ctx, P, L.x - 0.085, L.x + 0.085, 0, 0.34, L.z, '#14133a'); box(ctx, P, L.x - 0.065, L.x + 0.065, 0.34, 0.4, L.z, '#14133a');
  box(ctx, P, L.x - 0.11, L.x + 0.11, L.y - 0.24, L.y - 0.18, L.z, '#14133a');
  poly(ctx, P, [[L.x - 0.2, L.y + 0.17, L.z], [L.x + 0.2, L.y + 0.17, L.z], [L.x + 0.06, L.y + 0.32, L.z], [L.x - 0.06, L.y + 0.32, L.z]], '#14133a'); shadowOff(ctx);
  box(ctx, P, L.x - 0.015, L.x + 0.015, L.y + 0.32, L.y + 0.4, L.z, '#14133a');
  // 灯罩：上宽下窄的玻璃
  const g = ctx.createLinearGradient(0, q[1] - 0.17 * s, 0, q[1] + 0.18 * s); g.addColorStop(0, rgba(mixColor('#4a4470', '#ffe4b0', k))); g.addColorStop(1, rgba(mixColor('#4a4470', '#fff6dc', k)));
  poly(ctx, P, [[L.x - 0.16, L.y + 0.17, L.z], [L.x + 0.16, L.y + 0.17, L.z], [L.x + 0.09, L.y - 0.18, L.z], [L.x - 0.09, L.y - 0.18, L.z]], g);
  ctx.strokeStyle = '#14133a'; ctx.lineWidth = Math.max(1, 0.018 * s); ctx.beginPath(); for (const [xa, xb] of [[-0.16, -0.09], [0.16, 0.09], [0, 0]]) { const p0 = P([L.x + xa, L.y + 0.17, L.z]), p1 = P([L.x + xb, L.y - 0.18, L.z]); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); } ctx.stroke();
  box(ctx, P, L.x + 0.014, L.x + 0.03, 0.4, L.y - 0.25, L.z, 'rgba(255,196,150,0.3)');
  // 光：灯头的晕、向下的光锥、光锥里的雨
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  const gnd = P([L.x, 0, L.z]);
  for (const [wd, al] of [[1.7, 0.045], [1.45, 0.045], [1.2, 0.05], [0.95, 0.05], [0.7, 0.05], [0.45, 0.05]]) { const cg = ctx.createLinearGradient(0, q[1], 0, gnd[1]); cg.addColorStop(0, rgba('#ffd9a0', al * 1.6 * k)); cg.addColorStop(0.5, rgba('#ffd09a', al * 0.7 * k)); cg.addColorStop(1, 'rgba(255,208,150,0)');
    ctx.fillStyle = cg; ctx.beginPath(); ctx.moveTo(q[0] - 0.1 * s, q[1]); ctx.lineTo(q[0] + 0.1 * s, q[1]); ctx.lineTo(q[0] + wd * s, gnd[1]); ctx.lineTo(q[0] - wd * s, gnd[1]); ctx.closePath(); ctx.fill(); }
  glow(ctx, q[0], q[1], 1.5 * s, '#ffcf90', 0.62 * k); glow(ctx, q[0], q[1], 0.42 * s, '#fff0cc', 0.8 * k);
  if (rs.rain > 0.02) { const B = [[], []];
    for (let i = 0; i < 64; i++) { const h1 = hash(i * 3.17 + 5), h2 = hash(i * 7.31 + 5), h3 = hash(i * 1.73 + 5), h4 = hash(i * 9.9 + 5); const top = L.y - 0.1; const v = 6.5 + h3 * 3; const fall = (t * v + h4 * 9) % top; const y = top - fall;
      const x = L.x + (h1 - 0.5) * 2.7 - fall * SLANT * 0.6, z = L.z + (h2 - 0.5) * 1.0; const half = 0.14 + fall * 0.6; const e = 1 - Math.abs(x - L.x) / half; if (e <= 0) continue; const al = e * (1 - 0.6 * fall / top) * rs.rain;
      const Lh = 0.16 + 0.1 * h3; const a0 = P([x + Lh * SLANT, y + Lh, z]), a1 = P([x, y, z]); B[al > 0.45 ? 1 : 0].push(a0[0], a0[1], a1[0], a1[1]); }
    B.forEach((b, j) => { if (!b.length) return; ctx.strokeStyle = rgba('#ffe6c0', (j ? 0.75 : 0.36) * k); ctx.lineWidth = 1.1; ctx.beginPath(); for (let m = 0; m < b.length; m += 4) { ctx.moveTo(b[m], b[m + 1]); ctx.lineTo(b[m + 2], b[m + 3]); } ctx.stroke(); }); }
  ctx.restore();
}
function drawShelterBack(ctx, P, t, env, rs) {
  const k = env.lightK ?? 1; const z = SH.zb; const col = '#191a46';
  // 深色的背板玻璃：给顶棚下的表演区一块安静的底
  const gx0 = SH.x0 + 0.14, gx1 = SH.x1 - 0.14;
  const g = vgrad(ctx, P, 0.2, 2.06, z, 'rgba(20,19,58,0.74)', rgba(mixColor('#1c1a48', '#5a4a70', 0.5 * k), 0.7));
  box(ctx, P, gx0, gx1, 0.2, 2.06, z, g);
  // 玻璃上的反光与滑落的水珠
  ctx.save(); poly(ctx, P, [[gx0, 0.2, z], [gx1, 0.2, z], [gx1, 2.06, z], [gx0, 2.06, z]]); ctx.clip();
  poly(ctx, P, [[gx0 + 0.25, 2.06, z], [gx0 + 0.55, 2.06, z], [gx0 + 0.05, 0.2, z], [gx0 - 0.25, 0.2, z]], 'rgba(190,180,255,0.05)'); poly(ctx, P, [[gx0 + 1.5, 2.06, z], [gx0 + 1.62, 2.06, z], [gx0 + 1.12, 0.2, z], [gx0 + 1.0, 0.2, z]], 'rgba(190,180,255,0.04)');
  // 挂在玻璃上的水珠：靠路灯一侧泛暖，靠花店一侧泛粉（近景里是一层安静的小光点）
  for (let i = 0; i < 90; i++) { const x = lerp(gx0 + 0.03, gx1 - 0.03, hash(i * 4.7 + 1)), y = lerp(0.3, 2.0, hash(i * 9.3 + 4)); const q = P([x, y, z]); const r = Math.max(0.7, (0.004 + 0.009 * hash(i * 2.1)) * q[2]);
    ctx.fillStyle = rgba(x < gx0 + 0.75 ? '#ffd3a0' : hash(i * 1.3) > 0.55 ? '#ffb4d2' : '#d2ccff', 0.14 + 0.3 * hash(i * 3.3)); ctx.beginPath(); ctx.ellipse(q[0], q[1], r, r * 1.25, 0, 0, TAU); ctx.fill(); }
  { const q = P([gx0, 1.75, z]); ctx.globalCompositeOperation = 'screen'; glow(ctx, q[0], q[1], 1.3 * q[2], '#ffc48a', 0.13 * k); ctx.globalCompositeOperation = 'source-over'; }
  ctx.strokeStyle = 'rgba(206,200,255,0.3)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let i = 0; i < 20; i++) { const x = lerp(gx0 + 0.05, gx1 - 0.05, hash(i * 3.3 + 2)); const sp = 0.04 + hash(i * 5.7) * 0.22 * (0.3 + 0.7 * rs.rain); const y = 2.06 - ((t * sp + hash(i * 7.1) * 1.86) % 1.86); const len = 0.03 + hash(i * 2.9) * 0.08; const p0 = P([x, y + len, z]), p1 = P([x, y, z]); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); }
  ctx.stroke(); ctx.restore();
  // 框架
  shadowOn(ctx, 0.6);
  for (const x of [SH.x0 + 0.1, SH.x1 - 0.1]) box(ctx, P, x - 0.04, x + 0.04, 0, SH.yb, z, col);
  box(ctx, P, SH.x0 + 0.1, SH.x1 - 0.1, 2.06, 2.13, z, col); box(ctx, P, SH.x0 + 0.1, SH.x1 - 0.1, 0.14, 0.2, z, col); shadowOff(ctx);
  box(ctx, P, (gx0 + gx1) / 2 - 0.015, (gx0 + gx1) / 2 + 0.015, 0.2, 2.06, z, col);
  for (const x of [SH.x0 + 0.1, SH.x1 - 0.1]) box(ctx, P, x + 0.015, x + 0.03, 0.05, 2.0, z, 'rgba(255,200,160,0.22)');
}
function drawBench(ctx, P) {
  const B = BENCH; const zf = B.z + B.depth / 2, zb = B.z - B.depth / 2; const wood = '#6a4a48', woodD = '#46303a', metal = '#1a1a44';
  shadowOn(ctx, 0.8);
  for (const x of [B.x0 + 0.14, B.x1 - 0.14]) { box(ctx, P, x - 0.03, x + 0.03, 0, B.h, zb, metal); box(ctx, P, x - 0.03, x + 0.03, 0, B.h, zf, '#131336'); box(ctx, P, x - 0.03, x + 0.03, B.h, 0.68, zb - 0.03, metal); }
  for (const [y0, y1] of [[0.42, 0.52], [0.56, 0.66]]) box(ctx, P, B.x0, B.x1, y0, y1, zb - 0.02, wood);
  poly(ctx, P, [[B.x0, B.h, zb], [B.x1, B.h, zb], [B.x1, B.h, zf], [B.x0, B.h, zf]], '#7a5852');
  box(ctx, P, B.x0, B.x1, B.h - 0.045, B.h, zf, woodD); shadowOff(ctx);
  box(ctx, P, B.x0, B.x1, B.h - 0.008, B.h, zf, 'rgba(255,214,190,0.35)'); box(ctx, P, B.x0, B.x1, 0.648, 0.66, zb - 0.02, 'rgba(255,214,190,0.3)');
}
function drawRoof(ctx, P, t, env, rs) {
  const k = env.lightK ?? 1; const S = SH; const col = '#151640';
  // 顶棚底面（镜头在下方，看得到一条）+ 灯带
  const ug = ctx.createLinearGradient(0, P([0, S.yb, S.zb])[1], 0, P([0, S.yf, S.zf])[1]); ug.addColorStop(0, rgba(mixColor('#22214f', '#8a6f84', 0.55 * k))); ug.addColorStop(1, '#22214f');
  poly(ctx, P, [[S.x0, S.yb, S.zb], [S.x1, S.yb, S.zb], [S.x1, S.yf, S.zf], [S.x0, S.yf, S.zf]], ug);
  box(ctx, P, S.x0 + 0.5, S.x1 - 0.5, S.yb - 0.02, S.yb + 0.02, S.zb + 0.2, rgba(mixColor('#4a4470', '#fff1e2', k)));
  ctx.save(); ctx.globalCompositeOperation = 'screen'; { const q = P([(S.x0 + S.x1) / 2, S.yb, S.zb + 0.2]); glow(ctx, q[0], q[1], 1.25 * q[2], '#ffd9c4', 0.42 * k, 1.15, 0.5); } ctx.restore();
  // 前沿的封檐板
  shadowOn(ctx, 0.7); box(ctx, P, S.x0 - 0.04, S.x1 + 0.04, S.yf, S.yf + 0.085, S.zf, col); shadowOff(ctx);
  box(ctx, P, S.x0 - 0.04, S.x1 + 0.04, S.yf + 0.07, S.yf + 0.085, S.zf, 'rgba(170,160,235,0.5)');
  // 棚顶溅起的雨点
  if (rs.rain > 0.02) { ctx.fillStyle = rgba('#dcd8ff', 0.6 * rs.rain); for (let i = 0; i < 14; i++) { const T = 0.3 + hash(i * 2.1) * 0.3; const ph = (t + hash(i * 4.3) * T) / T; const c = Math.floor(ph), u = ph - c; const q = P([lerp(S.x0, S.x1, hash(i * 9.1 + c * 3.7)), S.yf + 0.085 + 0.1 * u * (1 - u) * 4 * 0.5, S.zf]); ctx.globalAlpha = 1 - u; ctx.fillRect(q[0], q[1], 1.5, 1.5); } ctx.globalAlpha = 1; }
  // 檐口滴水：一颗颗落下，落地有小涟漪；两个檐角是连成线的细流
  const tf = Math.sqrt((2 * S.yf) / 9.8); const dk = 0.45 + 0.55 * rs.rain; ctx.lineCap = 'round';
  const drop = (x, tau, a) => { const y = S.yf - 4.9 * tau * tau; const len = Math.min(0.2, 0.03 + tau * 0.26); const p0 = P([x, y + len, S.zf]), p1 = P([x, y, S.zf]); ctx.strokeStyle = rgba('#ece8ff', a); ctx.lineWidth = 1.7; ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke(); };
  const ring = (x, u, a) => { const q = P([x, 0, S.zf]); const r = (0.03 + 0.15 * u) * q[2]; ctx.strokeStyle = rgba('#e0dcff', a * (1 - u)); ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(q[0], q[1], r, r * 0.18, 0, 0, TAU); ctx.stroke(); };
  for (let j = 0; j < 14; j++) { const x = S.x0 + 0.1 + (j + hash(j * 1.9) * 0.5) * (S.x1 - S.x0 - 0.15) / 14; const T = 0.85 + hash(j * 3.1) * 0.75; const ph = (t + hash(j * 7.7) * T) / T; const c = Math.floor(ph), tau = (ph - c) * T;
    if (hash(c * 5.3 + j * 2.7) > dk) continue;
    if (tau < tf) drop(x, tau, 0.85); else if (tau - tf < 0.5) ring(x, (tau - tf) / 0.5, 0.65);
    if (T - tau < 0.22) { const q = P([x, S.yf - 0.012, S.zf]); ctx.fillStyle = 'rgba(236,232,255,0.85)'; ctx.beginPath(); ctx.arc(q[0], q[1], 1.7, 0, TAU); ctx.fill(); } }
  for (const x of [S.x0 + 0.02, S.x1 - 0.02]) { const n = 5; for (let m = 0; m < n; m++) { const tau = ((t * 1.25 + m / n + (x > 1 ? 0.37 : 0)) % 1) * tf * 1.02; if (hash(m * 3.3 + Math.floor(t * 1.25 + m / n) * 1.7 + x) > 0.35 + 0.65 * rs.rain) continue; drop(x, tau, 0.7); }
    ring(x, (t * 2.1 + (x > 1 ? 0.5 : 0)) % 1, 0.6); ring(x, (t * 2.1 + 0.5 + (x > 1 ? 0.5 : 0)) % 1, 0.45); }
}
export default {
  id: 'bus_stop_rain', name: '雨夜公交站',
  desc: '初夏夜的小雨，城市小街的人行道公交站：站牌、一盏路灯、窄窄的候车亭顶棚和一张短长椅；地面湿亮有水洼。马路在背景一侧，对面是暖橙色的咖啡馆和粉色的花店。公交车从右边来（cue: bus），停稳后前门正对 door 标记；bus_leave 让它关门向左开走；rain_stop 让雨渐停。',
  cold: false, ground: 'wet', groundColor: '#3a3572',
  bounds: { x0: -3.4, x1: 3.2, z0: -1.8, z1: 1.0 },
  marks: {
    center: [-0.3, -0.1], left: [-1.6, -0.15], right: [1.75, 0.2], far_left: [-2.8, -0.2], far_right: [2.9, -0.1],
    off_left: [-4.7, -0.2], off_right: [4.9, -0.1], front: [0.0, 0.75], back: [-0.95, -1.45],
    shelter: [1.0, -0.52], shelter_left: [0.45, -0.6], shelter_right: [1.62, -0.5],
    bench: [1.55, -0.74], bench_left: [1.2, -0.74], bench_right: [1.9, -0.74],
    sign: [-1.3, -0.6], lamp: [-0.1, -1.0], curb: [-0.72, -1.72], door: [DOOR_X, -1.75], puddle: [-2.3, 0.4],
  },
  seats: { bench: { spots: { bench: [1.55, -0.74], bench_left: [1.2, -0.74], bench_right: [1.9, -0.74] }, face: 0, h: 0.365, depth: 0.25 } },
  surfaces: { bench: { y: 0.3, pos: [2.2, -0.94] }, ground: { y: 0 } },
  looks: {
    sky: [0.5, 6, -6], road_left: [-12, 0.8, -4.6], road_right: [12, 0.8, -4.6], shop: [2.8, 1.6, FZ], cafe: [-4.9, 1.6, FZ],
    sign: [SIGN.x, 1.75, SIGN.z], bus: [DOOR_X, 1.25, BUS.z], lamp: [LAMP.x, LAMP.y, LAMP.z], puddle: [-2.5, 0, 0.74], far_left: [-12, 1.0, 0.2], far_right: [12, 1.0, 0.2],
  },
  portals: { bus_door: { pos: [-1.05, -2.95], fade: 0.6, needs: 'bus', desc: '停稳的公交车前门（上车）' } },
  cues: {
    bus: '一辆公交车从右侧沿背景马路驶来，车头灯扫过雨丝，约 6 秒停稳，随后前门正对 door 标记打开，车内暖光洒到人行道上',
    bus_leave: '公交车关门，向左驶离，约 5 秒出画（需先触发 bus，否则无效）',
    rain_stop: '雨在约 6 秒内渐停，云开见月；地面仍然湿亮，檐口还在滴水',
  },
  dof: 1, vignette: 0.6, vignetteColor: '#05031a', wide: { x: 0.1, y: 1.12, w: 6.0 },
  obstacles: [{ x0: 0.85, x1: 2.45, z0: -1.5, z1: -0.78 }, { x0: 0.1, x1: 2.55, z0: -2.2, z1: -1.3 }], // 长椅；候车亭背板及其后方
  lighting(t, env) {
    const k = env.lightK ?? 1; const bs = busState(env); const rs = rainState(env);
    const keys = [
      { pos: [LAMP.x, 2.2, LAMP.z + 0.9], color: '#ffc48a', rim: '#ffe2b4', radius: 3.3, strength: k },           // 路灯
      { pos: [1.3, 2.15, -0.8], color: '#ffd8c4', rim: '#ffeadc', radius: 1.7, strength: 0.7 * k },                 // 候车亭顶棚下的灯带
    ];
    if (bs && !bs.gone) {
      const pres = clamp(1 - Math.abs(bs.x) / 12);
      keys.push({ pos: [DOOR_X + bs.x * 0.25, 1.3, -2.6], color: '#ffd29a', rim: '#ffe6bd', radius: 4.2, strength: pres * (0.4 + 0.45 * bs.door) }); // 车窗 / 车门的暖光
      const hl = clamp(1 - Math.abs(bs.front - 1.0) / 11) * clamp(-bs.speed / 3);                                    // 车头灯扫过
      if (hl > 0.01) keys.push({ pos: [bs.front, 0.9, -3.0], color: '#fff0d0', rim: '#fff6e0', radius: 5, strength: 0.6 * hl });
    }
    const d = rs.dry * 0.45;
    return {
      amb: [rgba(mixColor('#b3a8e4', '#b9c2f0', d)), rgba(mixColor('#857ac6', '#8088cc', d)), rgba(mixColor('#5b4c9e', '#525aa4', d))], ambA: [0.74, 0.5], keys,
      fill: { color: '#f2a6d2', alpha: 0.3, dir: [0.8, 0.5] }, shadow: { color: '#0c0a2e', alpha: 0.34 },
    };
  },
  drawFar(ctx, P, t, env) {
    const { W, H } = env; const bs = busState(env); const rs = rainState(env); const k = env.lightK ?? 1;
    drawSky(ctx, P, t, W, H, rs.dry);
    drawSkyline(ctx, P, t, W, H);
    drawFarSide(ctx, P, t, env, rs);
    const lh = lampHead(P); const far = [[P([-4.92, 1.7, FZ])[0], P([-4.92, 1.7, FZ])[1], 1.6 * P([0, 0, FZ])[2]], [P([2.8, 1.7, FZ])[0], P([2.8, 1.7, FZ])[1], 1.6 * P([0, 0, FZ])[2]]];
    drawRain(ctx, P, t, env, { n: 170, z0: -8.6, z1: -4.4, seed: 11, a: 0.2, lw: 1, len: 0.34, rain: rs.rain, lights: far });
    if (bs && !bs.gone) drawBus(ctx, P, t, bs, env, rs.rain);
    drawSidewalk(ctx, P, t, env, bs, rs);
    drawRipples(ctx, P, t, env, rs.rain);
    // 演员所在深度的雨画在这里（演员身后），顶棚下面不下雨
    drawRain(ctx, P, t, env, { n: 150, z0: -2.6, z1: 1.2, seed: 23, a: 0.24, lw: 1.1, len: 0.3, rain: rs.rain, skipRoof: true, lights: [[lh[0], lh[1] + 0.9 * lh[2], Math.max(1, 1.7 * lh[2] * k)]] });
  },
  pieces(P, t, env) {
    const rs = rainState(env);
    return [
      { z: SIGN.z, draw: (ctx) => drawSignPost(ctx, P, env.signName || '梧桐里') },
      { z: LAMP.z, draw: (ctx) => drawLampPost(ctx, P, t, env, rs) },
      { z: SH.zb, draw: (ctx) => drawShelterBack(ctx, P, t, env, rs) },
      { z: BENCH.z, draw: (ctx) => drawBench(ctx, P) },
      { z: SH.zf, draw: (ctx) => drawRoof(ctx, P, t, env, rs) },
    ];
  },
  drawFront(ctx, P, t, env) {
    const { W, H } = env; const rs = rainState(env); const k = env.lightK ?? 1;
    // 前景雨：稀、细、半透明；顶棚下方那一块不画，免得糊住躲雨的人
    const m0 = P([SH.x0, SH.yf, SH.zf]), m1 = P([SH.x1, 0, SH.zf]);
    drawRain(ctx, P, t, env, { n: 46, z0: 1.6, z1: 4.2, seed: 37, a: 0.15, lw: 1.2, len: 0.42, rain: rs.rain, mask: [m0[0], m0[1], m1[0], m1[1]] });
    drawRain(ctx, P, t, env, { n: 12, z0: 6, z1: 9.5, seed: 53, a: 0.07, lw: 2.6, len: 0.5, rain: rs.rain, mask: [m0[0], m0[1], m1[0], m1[1]] });
    const lh = lampHead(P); ctx.save(); ctx.globalCompositeOperation = 'screen'; glow(ctx, lh[0], lh[1], 0.9 * lh[2], '#ffcf90', 0.22 * k); ctx.restore();
    if (rs.dry > 0.02) { const mg = ctx.createLinearGradient(0, 0, W * 0.7, H * 0.8); mg.addColorStop(0, rgba('#9aa8ff', 0.13 * rs.dry)); mg.addColorStop(1, 'rgba(154,168,255,0)'); ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = mg; ctx.fillRect(0, 0, W, H); ctx.restore(); }
    const fog = ctx.createLinearGradient(0, 0, 0, H); fog.addColorStop(0, 'rgba(12,8,40,0.28)'); fog.addColorStop(0.45, 'rgba(12,8,40,0)'); fog.addColorStop(1, 'rgba(10,7,36,0.34)');
    ctx.fillStyle = fog; ctx.fillRect(0, 0, W, H);
  },
};
