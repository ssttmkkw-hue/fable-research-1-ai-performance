// 布景：深夜的旧书房（父亲留下的）。全部程序化绘制。
// 唯一的室内光源是书桌上的绿罩黄铜台灯；窗外是雨夜，冷光把窗格投在地板上；右侧房门通向走廊。
// 舞台提示：lightning（一次闪电）、door_open（房门打开，走廊冷光洒进来）。env.lightK = 台灯亮度。
import { clamp, lerp, hash, fbm1, rgba, TAU, mixColor, ease } from '../engine/math.js';

// 演员是三头半身的纸偶（成人约 1.4 米高，髋高 0.53，肩高 0.92），家具按这个比例缩过。
const WALL_Z = -2.3, SHELF_Z = -2.06, HALL_Z = -3.75, ROOM_H = 2.75, WAINSCOT = 0.86;
const DESK = { x0: -1.9, x1: -0.4, zb: -0.78, zf: -0.22, h: 0.58 };
const LAMP = { x: -0.64, z: -0.5, y: 0.58, s: 0.82 };
const CHAIR = { x: -1.6, z: -1.24, w: 0.5, seat: 0.34, top: 1.02 };
const WIN = { x0: 0.68, x1: 1.88, y0: 0.72, y1: 2.3 };
const DOOR = { x0: 2.36, x1: 3.24, h: 1.86 };
const ARM = { x: 3.15, z: 1.05, yaw: -0.5, s: 0.84 };
const SHELF = { x0: -5.4, x1: -0.34 };
const NICHE = { x0: -2.04, x1: -0.96, y0: 0.84, y1: 2.34 };
const PORTRAIT = { x: -1.5, y: 1.84, w: 0.44, h: 0.56 };
const RUG = { x0: -2.5, x1: 2.0, z0: -1.3, z1: 0.9 };
const MOON = { dx: -0.4, dz: 1.0 };     // 窗外冷光的方向：窗上高 y 的一点落在地板 (x + dx·y, WALL_Z + dz·y)
const HALL_SRC = [3.3, -4.3];             // 走廊灯在地面上的投影点（决定门口那片光的走向）

const mix = (a, b, k) => rgba(mixColor(a, b, clamp(k)));
function path(ctx, P, pts) { ctx.beginPath(); for (let i = 0; i < pts.length; i++) { const q = P(pts[i]); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); } ctx.closePath(); }
function poly(ctx, P, pts, fill) { path(ctx, P, pts); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }
function vbox(ctx, P, x0, x1, y0, y1, z, fill) { poly(ctx, P, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], fill); }
function lgrad(ctx, a, b, stops) { const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]); for (const [o, c] of stops) g.addColorStop(o, c); return g; }
// 在一面正对观众的竖直平面上作画：坐标单位是米，x 向右，y 向上
function onPlane(ctx, P, z, fn) { const o = P([0, 0, z]), ex = P([1, 0, z]), ey = P([0, 1, z]); ctx.save(); ctx.transform(ex[0] - o[0], ex[1] - o[1], ey[0] - o[0], ey[1] - o[1], o[0], o[1]); fn(ctx); ctx.restore(); }
function ell(ctx, x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, TAU); if (fill) { ctx.fillStyle = fill; ctx.fill(); } }

// —— 时间与提示 → 灯光状态（纯函数）——
function state(t, env) {
  const cue = env.cue || (() => -1);
  const k = clamp(env.lightK ?? 1, 0, 1.4);
  const tl = cue('lightning'); let flash = 0;
  if (tl >= 0) flash = tl < 0.15 ? (tl > 0.05 && tl < 0.085 ? 0.4 : 1) : tl < 0.55 ? 0.5 * Math.pow(1 - (tl - 0.15) / 0.4, 1.5) : 0;
  const td = cue('door_open'); const door = td < 0 ? 0 : ease.out3(clamp(td / 0.4));
  return { k, lampK: k * (0.975 + 0.025 * fbm1(t * 2.1, 5)), flash, door };
}

// —— 书架上的书（模块加载时生成一次，位置颜色都是确定的）——
const ROWS = [0.84, 1.14, 1.44, 1.74, 2.04, 2.34, 2.62];
const UPRIGHTS = [-5.4, -4.2, -3.12, NICHE.x0, NICHE.x1, SHELF.x1];
const SPINE = ['#3a2320', '#27352f', '#1e2c3a', '#43351f', '#2b2622', '#352a35', '#4a3d27', '#22302e', '#402a22', '#2c3440'];
const BOOKS = (() => {
  const out = []; let n = 1;
  for (let b = 0; b < UPRIGHTS.length - 1; b++) for (let r = 0; r < ROWS.length - 1; r++) {
    const x0 = UPRIGHTS[b] + 0.045, x1 = UPRIGHTS[b + 1] - 0.045, y = ROWS[r], rh = ROWS[r + 1] - ROWS[r] - 0.05;
    if (UPRIGHTS[b] === NICHE.x0 && y < NICHE.y1 - 0.01) continue;         // 壁龛：只留最上一格
    let x = x0;
    while (x < x1 - 0.03) {
      if (r === 0 && x > -2.98 && x < -2.52) { x = -2.52; continue; }                  // 留一格空位：surfaces.shelf
      const h = hash(n * 1.37); n++;
      if (h < 0.06) { x += 0.05 + hash(n * 2.1) * 0.1; continue; }                   // 空隙
      if (h < 0.11 && x < x1 - 0.26) { const m = 2 + Math.floor(hash(n * 3.3) * 3); for (let j = 0; j < m; j++) out.push({ x: x + hash(n + j) * 0.02, y: y + j * 0.038, w: 0.2 + hash(n * 5 + j) * 0.04, h: 0.034, c: SPINE[Math.floor(hash(n * 7 + j) * SPINE.length)], flat: 1 }); x += 0.27; continue; } // 平放的一小摞
      const w = Math.min(0.022 + hash(n * 4.7) * 0.036, x1 - x); const bh = rh * (0.6 + 0.37 * hash(n * 9.1));
      out.push({ x, y, w: w - 0.004, h: bh, c: SPINE[Math.floor(hash(n * 6.3) * SPINE.length)], band: hash(n * 8.8) > 0.55 ? (hash(n * 2.9) > 0.5 ? 'rgba(190,150,80,0.38)' : 'rgba(200,205,200,0.16)') : null });
      x += w;
    }
  }
  return out;
})();
const PANES = (() => { const m = 0.05, cw = (WIN.x1 - WIN.x0 - m) / 2, rh = (WIN.y1 - WIN.y0 - 2 * m) / 3; const out = []; for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) out.push([WIN.x0 + i * (cw + m), WIN.y0 + j * (rh + m), cw, rh]); return out; })();

// 窗外的树枝（窗面坐标）：风里晃
function branchLines(t) {
  const out = []; const sway = (i) => 0.06 * fbm1(t * 0.5 + i * 3.7, 11 + i) + 0.022 * Math.sin(t * 1.5 + i * 2.1);
  const defs = [[1.96, 1.15, 0.95, 1.95, 0.28, 0.036], [1.96, 1.55, 1.15, 2.26, 0.15, 0.024], [1.96, 0.86, 1.22, 1.32, -0.13, 0.02]];
  defs.forEach(([ax, ay, bx, by, bend, w], i) => {
    const s = sway(i); const ex = bx + s * 0.5, ey = by + s; const mx = (ax + ex) / 2, my = (ay + ey) / 2 + bend + s * 0.4; const pts = [];
    for (let k = 0; k <= 6; k++) { const u = k / 6, v = 1 - u; pts.push([v * v * ax + 2 * u * v * mx + u * u * ex, v * v * ay + 2 * u * v * my + u * u * ey]); }
    out.push({ pts, w });
    for (let j = 2; j <= 6; j++) { const p = pts[j]; const a = 1.75 + (hash(i * 7 + j * 3.3) - 0.5) * 1.7; const l = 0.14 + 0.22 * hash(i * 5 + j); const s2 = 0.05 * fbm1(t * 0.8 + j, i + 20); out.push({ pts: [p, [p[0] + Math.cos(a) * l * 0.55 + s2 * 0.5, p[1] + Math.sin(a) * l * 0.55 + s2 * 0.5], [p[0] + Math.cos(a + 0.35) * l + s2, p[1] + Math.sin(a + 0.35) * l + s2]], w: w * 0.42 }); }
  });
  return out;
}
const floorPt = (x, y) => [x + MOON.dx * y, 0, WALL_Z + MOON.dz * y];

// —— 后墙：墙纸、护墙板（墙面坐标）——
function paintWall(c, xa, xb, f = 0) {
  const w = xb - xa;
  const g = c.createLinearGradient(0, 0, 0, ROOM_H); g.addColorStop(0, '#11211f'); g.addColorStop(0.4, '#152b2c'); g.addColorStop(0.8, '#102124'); g.addColorStop(1, '#091316');
  c.fillStyle = g; c.fillRect(xa, 0, w, ROOM_H);
  c.fillStyle = 'rgba(150,205,190,0.028)'; for (let x = Math.floor(xa / 0.24) * 0.24; x < xb; x += 0.24) c.fillRect(x, WAINSCOT, 0.12, ROOM_H - WAINSCOT);
  { const g2 = c.createRadialGradient(1.28, 1.5, 0.4, 1.28, 1.5, 2.1); g2.addColorStop(0, `rgba(110,150,205,${0.1 + 0.3 * f})`); g2.addColorStop(1, 'rgba(110,150,205,0)'); c.fillStyle = g2; c.fillRect(Math.max(xa, -0.9), WAINSCOT, Math.min(xb, 3.5) - Math.max(xa, -0.9), ROOM_H - WAINSCOT); } // 窗边墙上的一点冷光
  c.fillStyle = '#17110e'; c.fillRect(xa, 0, w, WAINSCOT);
  c.fillStyle = 'rgba(255,225,190,0.028)'; for (let x = Math.floor(xa / 0.58) * 0.58; x < xb; x += 0.58) c.fillRect(x + 0.07, 0.2, 0.44, 0.5);
  c.fillStyle = '#271c15'; c.fillRect(xa, WAINSCOT - 0.045, w, 0.045); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(xa, WAINSCOT - 0.08, w, 0.035);
  c.fillStyle = '#0d0908'; c.fillRect(xa, 0, w, 0.11);
  c.fillStyle = '#0b1215'; c.fillRect(xa, ROOM_H - 0.13, w, 0.13); c.fillStyle = '#1a1512'; c.fillRect(xa, ROOM_H - 0.14, w, 0.018); c.fillStyle = '#05080a'; c.fillRect(xa, ROOM_H, w, 2.5);
}
function drawWindow(c, t, s, br) {
  const { x0, x1, y0, y1 } = WIN; const w = x1 - x0, h = y1 - y0; const f = s.flash;
  // 窗套
  c.fillStyle = '#120d0b'; c.fillRect(x0 - 0.09, y0 - 0.09, w + 0.18, h + 0.18);
  c.save(); c.beginPath(); c.rect(x0, y0, w, h); c.clip();
  const g = c.createLinearGradient(0, y1, 0, y0); g.addColorStop(0, mix('#35507a', '#f2f6ff', f)); g.addColorStop(1, mix('#1b2b48', '#c2d4f8', f)); c.fillStyle = g; c.fillRect(x0, y0, w, h);
  const mg = c.createRadialGradient(x0 + 0.42, y1 - 0.42, 0, x0 + 0.42, y1 - 0.42, 1.0); mg.addColorStop(0, 'rgba(176,200,240,0.5)'); mg.addColorStop(0.35, 'rgba(150,180,230,0.2)'); mg.addColorStop(1, 'rgba(150,180,230,0)'); c.fillStyle = mg; c.fillRect(x0, y0, w, h);
  // 远处的屋脊
  c.fillStyle = mix('#131d30', '#39486a', f); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x0, y0 + 0.34); c.lineTo(x0 + 0.3, y0 + 0.5); c.lineTo(x0 + 0.55, y0 + 0.32); c.lineTo(x0 + 0.9, y0 + 0.32); c.lineTo(x0 + 0.9, y0 + 0.2); c.lineTo(x1, y0 + 0.2); c.lineTo(x1, y0); c.closePath(); c.fill();
  // 斜雨
  c.strokeStyle = `rgba(190,212,250,${0.2 + 0.4 * f})`; c.lineWidth = 0.006; c.beginPath();
  for (let i = 0; i < 46; i++) { const h1 = hash(i * 3.17 + 2), h2 = hash(i * 7.31 + 5), h3 = hash(i * 1.93 + 9); const u = (t * (1.5 + h2 * 1.1) + h3 * 3) % 1; const yy = y1 + 0.2 - u * (h + 0.4); const xx = x0 - 0.1 + h1 * (w + 0.4) - u * 0.34; const l = 0.12 + h2 * 0.14; c.moveTo(xx, yy); c.lineTo(xx - l * 0.19, yy - l); }
  c.stroke();
  // 树枝
  c.strokeStyle = mix('#0a111c', '#05080e', f); c.lineCap = 'round'; c.lineJoin = 'round';
  for (const b of br) { c.lineWidth = b.w; c.beginPath(); b.pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); }
  // 玻璃上的雨痕：水珠沿玻璃滑下，拖一道细线
  for (let i = 0; i < 22; i++) {
    const h1 = hash(i * 5.3 + 1), h2 = hash(i * 2.7 + 3), h3 = hash(i * 9.1 + 7); const per = 3.5 + h2 * 5; const u = ((t + h3 * per) % per) / per;
    const run = Math.min(1, u * (1.5 + h1)); const yy = y1 - 0.05 - run * (h * (0.5 + 0.5 * h2)); const xx = x0 + 0.04 + h1 * (w - 0.08) + 0.012 * Math.sin(yy * 23 + i);
    const a = (0.2 + 0.32 * h3) * clamp((1 - u) * 3) * (1 + f);
    c.strokeStyle = `rgba(200,222,255,${a * 0.45})`; c.lineWidth = 0.007; c.beginPath(); c.moveTo(xx + 0.01 * Math.sin((yy + 0.25) * 23 + i), Math.min(y1, yy + 0.25)); c.lineTo(xx, yy); c.stroke();
    c.fillStyle = `rgba(222,236,255,${a})`; c.beginPath(); c.ellipse(xx, yy, 0.011, 0.016, 0, 0, TAU); c.fill();
  }
  c.fillStyle = 'rgba(8,14,24,0.16)'; c.fillRect(x0, y0, w, h);
  c.restore();
  // 窗棂
  c.fillStyle = '#17100d'; const m = 0.05, cw = (w - m) / 2, rh = (h - 2 * m) / 3;
  c.fillRect(x0 + cw, y0, m, h); c.fillRect(x0, y0 + rh, w, m); c.fillRect(x0, y0 + 2 * rh + m, w, m);
  c.fillStyle = `rgba(150,180,225,${0.22 + 0.5 * f})`; c.fillRect(x0 + cw + m - 0.008, y0, 0.008, h); c.fillRect(x0, y0 + rh, w, 0.007); c.fillRect(x0, y0 + 2 * rh + m, w, 0.007);
  // 窗台
  c.fillStyle = '#1d1512'; c.fillRect(x0 - 0.14, y0 - 0.13, w + 0.28, 0.07); c.fillStyle = `rgba(140,170,215,${0.4 + 0.5 * f})`; c.fillRect(x0 - 0.14, y0 - 0.068, w + 0.28, 0.012);
}
function curtain(c, xa, xb, inner, f) {
  const g = c.createLinearGradient(xa, 0, xb, 0); const n = 5;
  for (let i = 0; i <= n; i++) { g.addColorStop(i / n, i % 2 ? '#1c3b3a' : '#0d2022'); }
  c.fillStyle = g; c.beginPath(); c.moveTo(xa, 2.46); c.lineTo(xb, 2.46); c.lineTo(xb + (inner > 0 ? -0.05 : 0.03), 0.05); c.lineTo(xa + (inner > 0 ? -0.03 : 0.05), 0.05); c.closePath(); c.fill();
  const g2 = c.createLinearGradient(0, 2.46, 0, 0.05); g2.addColorStop(0, 'rgba(4,8,10,0.55)'); g2.addColorStop(0.25, 'rgba(4,8,10,0)'); g2.addColorStop(0.7, 'rgba(4,8,10,0.1)'); g2.addColorStop(1, 'rgba(4,8,10,0.6)'); c.fillStyle = g2; c.fillRect(xa - 0.05, 0.05, xb - xa + 0.1, 2.41);
  const ex = inner > 0 ? xb - 0.03 : xa; c.fillStyle = `rgba(140,175,225,${0.3 + 0.55 * f})`; c.fillRect(ex, 0.7, 0.03, 1.64);
}
function drawPortrait(c) {
  const { x, y, w, h } = PORTRAIT; const u = w / 0.5;
  c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x - w / 2 - 0.04, y - h / 2 - 0.09, w + 0.12, h + 0.12);
  c.fillStyle = '#44351f'; c.fillRect(x - w / 2 - 0.055, y - h / 2 - 0.055, w + 0.11, h + 0.11);
  c.fillStyle = '#5f4c2b'; c.fillRect(x - w / 2 - 0.032, y - h / 2 - 0.032, w + 0.064, h + 0.064);
  c.fillStyle = '#2a2015'; c.fillRect(x - w / 2 - 0.011, y - h / 2 - 0.011, w + 0.022, h + 0.022);
  c.save(); c.beginPath(); c.rect(x - w / 2, y - h / 2, w, h); c.clip();
  const g = c.createRadialGradient(x - 0.06, y + 0.08, 0.02, x, y, 0.45); g.addColorStop(0, '#232d2c'); g.addColorStop(1, '#0e1516'); c.fillStyle = g; c.fillRect(x - w / 2, y - h / 2, w, h);
  ell(c, x + 0.01, y - h / 2 - 0.05 * u, 0.25 * u, 0.27 * u, '#0a0e0f');                                  // 肩
  c.fillStyle = '#333b39'; c.beginPath(); c.moveTo(x - 0.035 * u, y - 0.1 * u); c.lineTo(x + 0.045 * u, y - 0.1 * u); c.lineTo(x + 0.005, y - 0.2 * u); c.closePath(); c.fill(); // 领口
  ell(c, x, y + 0.045 * u, 0.092 * u, 0.118 * u, '#4f4136');                                               // 脸
  ell(c, x + 0.03 * u, y + 0.04 * u, 0.075 * u, 0.118 * u, 'rgba(12,16,16,0.55)');                          // 半边在暗处
  c.fillStyle = '#17191a'; c.beginPath(); c.ellipse(x, y + 0.11 * u, 0.097 * u, 0.07 * u, 0, Math.PI, TAU, true); c.fill(); // 头发
  c.strokeStyle = 'rgba(200,190,160,0.28)'; c.lineWidth = 0.006; c.beginPath(); c.arc(x - 0.036 * u, y + 0.05 * u, 0.025 * u, 0, TAU); c.moveTo(x + 0.059 * u, y + 0.05 * u); c.arc(x + 0.034 * u, y + 0.05 * u, 0.025 * u, 0, TAU); c.stroke(); // 眼镜
  c.restore();
}
function drawShelf(c, xMin, xMax) {
  const { x0, x1 } = SHELF; const top = ROWS[ROWS.length - 1];
  c.fillStyle = '#0b1214'; c.fillRect(x0, 0, x1 - x0, ROOM_H + 0.3);
  // 壁龛：一块素净的深色镶板，挂着父亲的像
  const ng = c.createLinearGradient(0, NICHE.y0, 0, NICHE.y1); ng.addColorStop(0, '#182a2d'); ng.addColorStop(1, '#0f1c20'); c.fillStyle = ng; c.fillRect(NICHE.x0, NICHE.y0, NICHE.x1 - NICHE.x0, NICHE.y1 - NICHE.y0);
  c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(NICHE.x0, NICHE.y1 - 0.12, NICHE.x1 - NICHE.x0, 0.12); c.fillRect(NICHE.x0, NICHE.y0, 0.07, NICHE.y1 - NICHE.y0);
  drawPortrait(c);
  for (const b of BOOKS) { if (b.x > xMax || b.x + b.w < xMin) continue; c.fillStyle = b.c; c.fillRect(b.x, b.y, b.w, b.h); if (b.band) { c.fillStyle = b.band; c.fillRect(b.x, b.y + b.h * 0.74, b.w, 0.012); c.fillRect(b.x, b.y + b.h * 0.16, b.w, 0.007); } else if (!b.flat) { c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(b.x, b.y, 0.005, b.h); } }
  // 每格顶上的阴影、层板、立柱
  for (let r = 0; r < ROWS.length - 1; r++) { c.fillStyle = 'rgba(0,0,0,0.42)'; c.fillRect(x0, ROWS[r + 1] - 0.1, NICHE.x0 - x0, 0.065); c.fillRect(NICHE.x1, ROWS[r + 1] - 0.1, x1 - NICHE.x1, 0.065); if (ROWS[r] >= NICHE.y1 - 0.01) c.fillRect(NICHE.x0, ROWS[r + 1] - 0.1, NICHE.x1 - NICHE.x0, 0.065); }
  c.fillStyle = '#241912';
  for (const y of ROWS) { if (y > NICHE.y0 + 0.01 && y < NICHE.y1 - 0.01) { c.fillRect(x0, y - 0.035, NICHE.x0 - x0, 0.035); c.fillRect(NICHE.x1, y - 0.035, x1 - NICHE.x1, 0.035); } else c.fillRect(x0, y - 0.035, x1 - x0, 0.035); }
  for (const x of UPRIGHTS) c.fillRect(x - 0.035, 0, 0.07, ROOM_H);
  c.fillStyle = 'rgba(255,220,180,0.05)'; for (const x of UPRIGHTS) c.fillRect(x - 0.035, 0, 0.012, ROOM_H);
  // 下柜
  c.fillStyle = '#1b130f'; c.fillRect(x0, 0, x1 - x0, 0.805); c.fillStyle = '#2a1d15'; c.fillRect(x0, 0.775, x1 - x0, 0.035);
  for (let b = 0; b < UPRIGHTS.length - 1; b++) { const a = UPRIGHTS[b] + 0.06, e = UPRIGHTS[b + 1] - 0.06; const n = e - a > 0.8 ? 2 : 1; const dw = (e - a) / n;
    for (let i = 0; i < n; i++) { c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(a + i * dw + 0.03, 0.15, dw - 0.06, 0.58); c.fillStyle = '#1f1611'; c.fillRect(a + i * dw + 0.065, 0.185, dw - 0.13, 0.51); ell(c, a + i * dw + (n === 2 && i === 0 ? dw - 0.07 : 0.07), 0.46, 0.012, 0.012, 'rgba(180,140,70,0.5)'); } }
  c.fillStyle = '#0c0908'; c.fillRect(x0, 0, x1 - x0, 0.1);
  c.fillStyle = '#17100c'; c.fillRect(x0, top, x1 - x0, ROOM_H - top + 0.3); c.fillStyle = '#241912'; c.fillRect(x0, top, x1 - x0, 0.05);
  // 书架右端的侧板在墙上投下的一道暗影
  const sg = c.createLinearGradient(x1, 0, x1 + 0.3, 0); sg.addColorStop(0, 'rgba(0,0,0,0.5)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = sg; c.fillRect(x1, 0, 0.3, ROOM_H);
}

// —— 走廊（门洞里看到的）——
function drawHall(ctx, P, s) {
  const d = s.door; const { x0, x1, h } = DOOR;
  ctx.save(); path(ctx, P, [[x0, 0, WALL_Z], [x1, 0, WALL_Z], [x1, h, WALL_Z], [x0, h, WALL_Z]]); ctx.clip();
  const top = P([0, 2.2, HALL_Z]), bot = P([0, 0, HALL_Z]);
  const g = lgrad(ctx, top, bot, [[0, mix('#0b1215', '#c3d6e4', d)], [0.3, mix('#0b1215', '#b2c9db', d)], [0.6, mix('#0b1215', '#88a4be', d)], [0.615, mix('#090e11', '#5f7c98', d)], [1, mix('#070b0d', '#456079', d)]]);
  vbox(ctx, P, x0 - 2, x1 + 2, 0, 3, HALL_Z, g);
  vbox(ctx, P, x0 + 0.05, x0 + 0.13, 0, 1.8, HALL_Z, mix('#080c0f', '#56708a', d)); vbox(ctx, P, x0 - 2, x1 + 2, 0, 0.1, HALL_Z, mix('#070a0c', '#3b5068', d));
  if (d > 0.01) { const q = P([x0 + 0.5, 1.75, HALL_Z]); const r = 1.3 * q[2]; const rg = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r); rg.addColorStop(0, rgba('#f4faff', 0.42 * d)); rg.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = rg; ctx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r); }
  poly(ctx, P, [[x0 - 2, 0, HALL_Z], [x1 + 2, 0, HALL_Z], [x1 + 2, 0, WALL_Z], [x0 - 2, 0, WALL_Z]], lgrad(ctx, bot, P([0, 0, WALL_Z]), [[0, mix('#06090b', '#6f8aa2', d)], [1, mix('#06090b', '#445668', d)]]));
  ctx.restore();
}
// 门所在的那段墙 + 门套 + 门扇。它既画在远景里，也作为一个"布景件"盖住走廊里（墙后面）的演员。
function drawDoorWall(ctx, P, s, piece) {
  const d = s.door; const { x0, x1, h } = DOOR; const xl = 2.16, xr = 7;
  onPlane(ctx, P, WALL_Z, (c) => {
    c.save(); c.beginPath(); c.rect(xl, -0.02, xr - xl, ROOM_H + 2.5); c.rect(x0, -0.02, x1 - x0, h + 0.02); c.clip('evenodd'); paintWall(c, xl, xr, s.flash);
    // 门打开时，门边的墙被走廊的光擦亮一点
    if (d > 0.01) { const g = c.createRadialGradient((x0 + x1) / 2, 1.2, 0.3, (x0 + x1) / 2, 1.2, 2.0); g.addColorStop(0, rgba('#a9c6e2', 0.16 * d)); g.addColorStop(1, 'rgba(169,198,226,0)'); c.globalCompositeOperation = 'screen'; c.fillStyle = g; c.fillRect(xl, 0, xr - xl, ROOM_H); c.globalCompositeOperation = 'source-over'; }
    c.restore();
    // 门套
    c.fillStyle = '#211710'; c.fillRect(x0 - 0.09, 0, 0.09, h + 0.09); c.fillRect(x1, 0, 0.09, h + 0.09); c.fillRect(x0 - 0.09, h, x1 - x0 + 0.18, 0.09);
    c.fillStyle = '#31231a'; c.fillRect(x0 - 0.11, h + 0.09, x1 - x0 + 0.22, 0.03);
    c.fillStyle = rgba('#d4e6f6', 0.75 * d); c.fillRect(x0 - 0.014, 0, 0.014, h); c.fillRect(x0, h, x1 - x0, 0.012);
  });
  // 门扇：铰链在右，向走廊里推开
  const w = x1 - x0, th = d * 80 * Math.PI / 180; const xf = x1 - w * Math.cos(th), zf = WALL_Z - w * Math.sin(th);
  const a = P([xf, 0, zf]), b = P([x1, 0, WALL_Z]), c2 = P([x1, h, WALL_Z]), e = P([xf, h, zf]);
  ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c2[0], c2[1]); ctx.lineTo(e[0], e[1]); ctx.closePath();
  ctx.fillStyle = lgrad(ctx, a, b, [[0, mix('#2a1d15', '#66809a', d * 0.9)], [1, mix('#231812', '#36424d', d * 0.9)]]); ctx.fill();
  const at = (u, y) => { const q = P([lerp(xf, x1, u), y, lerp(zf, WALL_Z, u)]); return q; };
  ctx.strokeStyle = `rgba(0,0,0,${0.4 * (1 - d * 0.6)})`; ctx.lineWidth = Math.max(1, 0.012 * b[2]);
  for (const [y0, y1] of [[0.16, 0.8], [0.93, 1.7]]) { const p0 = at(0.14, y0), p1 = at(0.86, y0), p2 = at(0.86, y1), p3 = at(0.14, y1); ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]); ctx.closePath(); ctx.stroke(); }
  const kn = at(0.09, 0.86); ell(ctx, kn[0], kn[1], 0.026 * kn[2] * Math.max(0.3, Math.cos(th)), 0.026 * kn[2], 'rgba(190,150,80,0.75)');
  // 作为布景件单独画时，闪电的那层冷光要自己补上（远景层里是整层一起罩的）
  if (piece && s.flash > 0.01) onPlane(ctx, P, WALL_Z, (c) => { c.globalCompositeOperation = 'screen'; c.fillStyle = `rgba(150,182,255,${0.22 * s.flash})`; c.beginPath(); c.rect(xl, 0, xr - xl, ROOM_H + 2.5); if (d > 0.3) c.rect(x0, 0, x1 - x0, h); c.fill('evenodd'); });
}

// —— 地板 ——
function drawFloor(ctx, P, t, s, br) {
  const k = s.lampK, f = s.flash, d = s.door;
  const a = P([0, 0, WALL_Z]), b = P([0, 0, 3.5]);
  poly(ctx, P, [[-14, 0, WALL_Z], [14, 0, WALL_Z], [14, 0, 9.5], [-14, 0, 9.5]], lgrad(ctx, a, b, [[0, '#211a16'], [0.5, '#1a1411'], [1, '#110d0b']]));
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let x = -9; x <= 9; x += 0.17) { const p = P([x, 0, WALL_Z]), q = P([x, 0, 6]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  for (let i = 0; i < 90; i++) { const x = -9 + Math.floor(hash(i * 3.3) * 106) * 0.17, z = WALL_Z + hash(i * 7.7) * 6; const p = P([x, 0, z]), q = P([x + 0.17, 0, z]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
  ctx.stroke();
  ctx.fillStyle = 'rgba(160,190,220,0.03)'; for (let i = 0; i < 26; i++) { const x = -9 + Math.floor(hash(i * 5.9 + 3) * 106) * 0.17; path(ctx, P, [[x, 0, WALL_Z], [x + 0.17, 0, WALL_Z], [x + 0.17, 0, 6], [x, 0, 6]]); ctx.fill(); }
  // 旧地毯：暗红底、墨绿边，花纹很淡
  const R = RUG; const rq = (i) => [[R.x0 + i, 0, R.z0 + i * 0.8], [R.x1 - i, 0, R.z0 + i * 0.8], [R.x1 - i, 0, R.z1 - i * 0.8], [R.x0 + i, 0, R.z1 - i * 0.8]];
  poly(ctx, P, rq(0), '#271618'); poly(ctx, P, rq(0.06), '#1a2426'); poly(ctx, P, rq(0.2), '#2b181a');
  ctx.strokeStyle = 'rgba(150,115,70,0.22)'; ctx.lineWidth = 1.2; path(ctx, P, rq(0.2)); ctx.stroke(); path(ctx, P, rq(0.3)); ctx.stroke();
  const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
  poly(ctx, P, [[cx - 0.95, 0, cz], [cx, 0, cz - 0.6], [cx + 0.95, 0, cz], [cx, 0, cz + 0.6]], '#32201c'); poly(ctx, P, [[cx - 0.6, 0, cz], [cx, 0, cz - 0.37], [cx + 0.6, 0, cz], [cx, 0, cz + 0.37]], '#222a2a'); poly(ctx, P, [[cx - 0.26, 0, cz], [cx, 0, cz - 0.16], [cx + 0.26, 0, cz], [cx, 0, cz + 0.16]], '#3a271d');
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const px = cx + sx * 1.4, pz = cz + sz * 0.6; poly(ctx, P, [[px - 0.18, 0, pz], [px, 0, pz - 0.11], [px + 0.18, 0, pz], [px, 0, pz + 0.11]], '#212a2b'); }
  // 台灯落在地板上的暖光（越过桌沿，落在桌子右侧和前方）
  if (k > 0.01) { const c0 = P([-0.15, 0, -0.05]); ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.translate(c0[0], c0[1]); ctx.scale(1, 0.3); const r = 2.6 * c0[2]; const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, rgba('#ffb878', 0.34 * k)); g.addColorStop(0.45, rgba('#e08a52', 0.14 * k)); g.addColorStop(1, 'rgba(224,138,82,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore(); }
  // 书桌自己的影子
  { const D = DESK; const p0 = P([0, 0, D.zb - 0.1]), p1 = P([0, 0, D.zf + 0.8]); poly(ctx, P, [[D.x0 - 0.12, 0, D.zb - 0.1], [D.x1 + 0.08, 0, D.zb - 0.1], [D.x1 + 0.4, 0, D.zf + 0.8], [D.x0 - 0.6, 0, D.zf + 0.8]], lgrad(ctx, p0, p1, [[0, 'rgba(5,7,9,0.62)'], [0.45, 'rgba(5,7,9,0.5)'], [1, 'rgba(5,7,9,0)']])); }
  // 窗格的冷光
  const paneQuads = (e) => { ctx.beginPath(); for (const [x, y, w, h] of PANES) { const q = [floorPt(x - e, y - e), floorPt(x + w + e, y - e), floorPt(x + w + e, y + h + e), floorPt(x - e, y + h + e)].map(P); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); } };
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = rgba(mixColor('#7fa6dc', '#e2ecff', f), 0.2 + 0.7 * f); paneQuads(0); ctx.fill();
  if (f < 0.3) { ctx.fillStyle = 'rgba(127,166,220,0.07)'; paneQuads(0.05); ctx.fill(); }   // 平时边缘是软的；闪电时只剩硬边
  ctx.restore();
  // 树影落在那片光里
  ctx.save(); paneQuads(0); ctx.clip();
  ctx.strokeStyle = `rgba(16,14,14,${0.32 + 0.45 * f})`; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; const sc = P([0.6, 0, -0.8])[2];
  for (const bl of br) { ctx.lineWidth = Math.max(1, bl.w * sc * 0.9); ctx.beginPath(); bl.pts.forEach((p, i) => { const q = P(floorPt(p[0], p[1])); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.stroke(); }
  ctx.restore();
  // 门口洒进来的走廊冷光
  if (d > 0.01) {
    const w = DOOR.x1 - DOOR.x0; const xf = DOOR.x1 - w * Math.cos(d * 80 * Math.PI / 180) * 0.999; const zE = 4.2; const u = (zE - WALL_Z) / (WALL_Z - HALL_SRC[1]); const ray = (x) => [x + (x - HALL_SRC[0]) * u, 0, zE];
    const A = [DOOR.x0, 0, WALL_Z], B = [xf, 0, WALL_Z];
    ctx.save(); ctx.globalCompositeOperation = 'screen';
    poly(ctx, P, [A, B, ray(xf), ray(DOOR.x0)], lgrad(ctx, P(A), P([1.5, 0, 3.4]), [[0, rgba('#bcd8f2', 0.6 * d)], [0.25, rgba('#a6c6e6', 0.36 * d)], [0.6, rgba('#a6c6e6', 0.14 * d)], [1, 'rgba(166,198,230,0)']]));
    ctx.restore();
  }
}

// —— 书桌与台灯 ——
function drawLamp(ctx, P, s) {
  const k = s.lampK; const b = P([LAMP.x, LAMP.y, LAMP.z]); const sc = b[2] * LAMP.s, x = b[0], y = b[1];
  const yb = y - 0.335 * sc, yt = y - 0.455 * sc, hw = 0.185 * sc;
  if (k > 0.01) { // 灯罩下面那团光：软的，不画成硬边的光锥
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.translate(x, yb + 0.02 * sc); ctx.scale(1, 0.62); const r = 0.62 * sc; const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, rgba('#fff0c8', 0.75 * k)); g.addColorStop(0.3, rgba('#ffd294', 0.3 * k)); g.addColorStop(1, 'rgba(255,200,130,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI); ctx.fill(); ctx.restore(); }
  ell(ctx, x, y - 0.012 * sc, 0.1 * sc, 0.024 * sc, '#6f5626'); ell(ctx, x, y - 0.028 * sc, 0.066 * sc, 0.022 * sc, mix('#8a6c30', '#d9b25c', k)); ell(ctx, x - 0.02 * sc, y - 0.034 * sc, 0.025 * sc, 0.008 * sc, `rgba(255,236,180,${0.2 + 0.5 * k})`);
  ctx.strokeStyle = mix('#7a5f2c', '#c9a24e', k); ctx.lineWidth = Math.max(1.2, 0.016 * sc); ctx.lineCap = 'round';
  for (const sg of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + sg * 0.04 * sc, y - 0.04 * sc); ctx.quadraticCurveTo(x + sg * 0.2 * sc, y - 0.16 * sc, x + sg * 0.16 * sc, yb - 0.02 * sc); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(x - hw, yb); ctx.lineTo(x + hw, yb); ctx.quadraticCurveTo(x + hw, yt, x + hw * 0.6, yt); ctx.lineTo(x - hw * 0.6, yt); ctx.quadraticCurveTo(x - hw, yt, x - hw, yb); ctx.closePath();
  const g = ctx.createLinearGradient(0, yt, 0, yb); g.addColorStop(0, mix('#0c2a20', '#1a6e4c', k)); g.addColorStop(0.55, mix('#0e3226', '#2a9a6c', k)); g.addColorStop(1, mix('#10382a', '#7fe6b4', k)); ctx.fillStyle = g; ctx.fill();
  if (k > 0.01) { ctx.fillStyle = rgba('#fff6d8', Math.min(1, 0.95 * k)); ctx.fillRect(x - hw * 0.93, yb - 0.012 * sc, hw * 1.86, 0.02 * sc); }
  ctx.fillStyle = mix('#7a5f2c', '#d9b25c', k); ctx.fillRect(x - hw - 0.006 * sc, yb - 0.05 * sc, 0.014 * sc, 0.06 * sc); ctx.fillRect(x + hw - 0.008 * sc, yb - 0.05 * sc, 0.014 * sc, 0.06 * sc); ctx.fillRect(x - hw * 0.6, yt - 0.006 * sc, hw * 1.2, 0.012 * sc);
  ell(ctx, x - 0.06 * sc, yt + 0.03 * sc, 0.06 * sc, 0.011 * sc, `rgba(255,255,255,${0.14 + 0.2 * k})`);
  ctx.strokeStyle = 'rgba(200,165,90,0.8)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 0.07 * sc, yb); ctx.lineTo(x + 0.07 * sc, yb + 0.1 * sc); ctx.stroke(); ell(ctx, x + 0.07 * sc, yb + 0.1 * sc, 0.008 * sc, 0.008 * sc, '#c9a24e');
}
function drawDesk(ctx, P, s) {
  const D = DESK, k = s.lampK, o = 0.04; const lp = P([LAMP.x, D.h, LAMP.z]);
  poly(ctx, P, [[D.x1, 0, D.zb], [D.x1, 0, D.zf], [D.x1, D.h, D.zf], [D.x1, D.h, D.zb]], '#120c09');
  const fl = P([D.x0, 0, D.zf]), fr = P([D.x1, 0, D.zf]);
  vbox(ctx, P, D.x0, D.x1, 0, D.h - 0.04, D.zf, lgrad(ctx, fl, fr, [[0, '#1b130f'], [0.7, '#261a14'], [1, '#2b1e17']]));
  // 嵌板：左右两个抽屉柜，中间一块挡板
  for (const [xa, xb] of [[D.x0 + 0.06, D.x0 + 0.5], [D.x0 + 0.56, D.x1 - 0.56], [D.x1 - 0.5, D.x1 - 0.06]]) { vbox(ctx, P, xa, xb, 0.1, D.h - 0.1, D.zf, 'rgba(0,0,0,0.32)'); vbox(ctx, P, xa + 0.03, xb - 0.03, 0.13, D.h - 0.13, D.zf, '#22170f'); const q = P([xa + 0.03, D.h - 0.13, D.zf]), q2 = P([xb - 0.03, D.h - 0.13, D.zf]); ctx.fillStyle = 'rgba(255,220,180,0.07)'; ctx.fillRect(q[0], q[1], q2[0] - q[0], 1.2); }
  vbox(ctx, P, D.x0, D.x1, 0, 0.06, D.zf, '#0f0a08');
  // 台面
  const top = [[D.x0 - o, D.h, D.zb], [D.x1 + o, D.h, D.zb], [D.x1 + o, D.h, D.zf + o], [D.x0 - o, D.h, D.zf + o]];
  poly(ctx, P, top, '#33231a');
  // 桌上的零碎（扁的）：墨绿的吸墨垫、几页纸
  poly(ctx, P, [[-1.52, D.h, -0.72], [-0.82, D.h, -0.72], [-0.8, D.h, -0.28], [-1.54, D.h, -0.28]], '#1a2e26');
  poly(ctx, P, [[-1.4, D.h + 0.004, -0.42], [-1.2, D.h + 0.004, -0.46], [-1.18, D.h + 0.004, -0.27], [-1.38, D.h + 0.004, -0.24]], mix('#5b5546', '#d9cdaa', 0.2 + 0.45 * k));
  poly(ctx, P, [[-1.34, D.h + 0.006, -0.36], [-1.12, D.h + 0.006, -0.33], [-1.14, D.h + 0.006, -0.25], [-1.35, D.h + 0.006, -0.27]], mix('#676050', '#efe4c2', 0.2 + 0.5 * k));
  if (k > 0.01) { ctx.save(); path(ctx, P, top); ctx.clip(); ctx.globalCompositeOperation = 'screen'; const r = 1.2 * lp[2]; const g = ctx.createRadialGradient(lp[0], lp[1], 0, lp[0], lp[1], r); g.addColorStop(0, rgba('#ffdca4', 0.9 * k)); g.addColorStop(0.3, rgba('#f0a868', 0.5 * k)); g.addColorStop(1, 'rgba(240,168,104,0)'); ctx.fillStyle = g; ctx.fillRect(lp[0] - r, lp[1] - r, 2 * r, 2 * r); ctx.restore(); }
  // 台面前沿
  const el = P([D.x0 - o, D.h, D.zf + o]), er = P([D.x1 + o, D.h, D.zf + o]); const u = clamp((lp[0] - el[0]) / (er[0] - el[0]), 0.05, 0.95);
  vbox(ctx, P, D.x0 - o, D.x1 + o, D.h - 0.04, D.h, D.zf + o, '#1f1510');
  ctx.fillStyle = lgrad(ctx, el, er, [[0, mix('#3a281c', '#4a3020', k)], [u, mix('#3a281c', '#c98a52', k)], [1, mix('#3a281c', '#8a5a36', k)]]); ctx.fillRect(el[0], el[1] - 0.6, er[0] - el[0], Math.max(1.5, 0.008 * el[2]));
  // 左端的一摞旧书
  const bz = -0.42; let by = D.h;
  for (const [xa, xb, hh, col] of [[-1.84, -1.54, 0.04, '#2c1b1a'], [-1.8, -1.56, 0.03, '#1f2f2b'], [-1.82, -1.6, 0.035, '#232b3a']]) { vbox(ctx, P, xa, xb, by, by + hh, bz, col); vbox(ctx, P, xa + 0.02, xb, by + 0.006, by + hh - 0.006, bz, 'rgba(210,195,160,0.16)'); poly(ctx, P, [[xa, by + hh, bz - 0.2], [xb, by + hh, bz - 0.2], [xb, by + hh, bz], [xa, by + hh, bz]], mix(col, '#a06a40', 0.18 * k)); by += hh; }
  // 笔筒
  { const q = P([-0.93, D.h, -0.34]); const sc = q[2] * 0.8; ctx.strokeStyle = mix('#3a3a36', '#8a7a5a', k); ctx.lineWidth = Math.max(1, 0.008 * sc); ctx.beginPath(); for (const [dx, hh] of [[-0.018, 0.2], [0.006, 0.17], [0.024, 0.19]]) { ctx.moveTo(q[0] + dx * sc, q[1] - 0.06 * sc); ctx.lineTo(q[0] + dx * 2.2 * sc, q[1] - hh * sc); } ctx.stroke();
    ctx.fillStyle = lgrad(ctx, [q[0] - 0.04 * sc, 0], [q[0] + 0.04 * sc, 0], [[0, mix('#2a2018', '#4a3420', k)], [1, mix('#2a2018', '#b88a4a', k)]]); ctx.fillRect(q[0] - 0.038 * sc, q[1] - 0.105 * sc, 0.076 * sc, 0.105 * sc); ell(ctx, q[0], q[1] - 0.105 * sc, 0.038 * sc, 0.01 * sc, '#140e0a'); }
  drawLamp(ctx, P, s);
}
function drawChair(ctx, P, s) {
  const C = CHAIR, k = s.lampK; const zb = C.z - 0.2, zf = C.z + 0.2, xa = C.x - C.w / 2, xb = C.x + C.w / 2;
  for (const x of [xa, xb - 0.045]) vbox(ctx, P, x, x + 0.045, 0, C.seat, zb, '#150e0b');
  // 高靠背：木框 + 旧皮面，拱顶
  const shape = (inset, lift) => { const a = P([xa + inset, C.seat - 0.02, zb]), b = P([xa + inset, C.top - 0.13 - lift, zb]), m = P([C.x, C.top + 0.07 - lift * 1.6, zb]), c = P([xb - inset, C.top - 0.13 - lift, zb]), d = P([xb - inset, C.seat - 0.02, zb]); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.quadraticCurveTo(m[0], m[1], c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath(); };
  const l = P([xa, 0, zb]), r = P([xb, 0, zb]);
  shape(0, 0); ctx.fillStyle = lgrad(ctx, l, r, [[0, '#1c120e'], [1, mix('#22160f', '#523621', 0.7 * k)]]); ctx.fill();
  shape(0.04, 0.04); ctx.fillStyle = lgrad(ctx, l, r, [[0, '#21110f'], [0.5, mix('#261412', '#3c1e19', k)], [1, mix('#281513', '#5a2e22', 0.85 * k)]]); ctx.fill();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const q = P([C.x + (j - 0.5) * 0.19, C.seat + 0.26 + i * 0.12, zb]); ell(ctx, q[0], q[1], 0.008 * q[2], 0.008 * q[2], 'rgba(0,0,0,0.4)'); }
  // 座面与前腿
  poly(ctx, P, [[xa, C.seat, zb], [xb, C.seat, zb], [xb, C.seat, zf], [xa, C.seat, zf]], '#2a1814'); vbox(ctx, P, xa, xb, C.seat - 0.06, C.seat, zf, '#170f0c');
  for (const x of [xa, xb - 0.045]) vbox(ctx, P, x, x + 0.045, 0, C.seat - 0.06, zf, '#150e0b');
}

// —— 右前角的扶手椅（斜着朝向屋里），兼作前景 ——
function armPt(u, y, v) { const c = Math.cos(ARM.yaw), s = Math.sin(ARM.yaw), k = ARM.s; return [ARM.x + (u * c + v * s) * k, y * k, ARM.z + (-u * s + v * c) * k]; }
function armQuad(ctx, P, pts, fill) { poly(ctx, P, pts.map((p) => armPt(p[0], p[1], p[2])), fill); }
// 圆顶的竖面（扶手正面、靠背）：a、b 是底边两端 [u,y,v]，top 是肩高，bulge 是顶部鼓起
function armRound(ctx, P, a, b, top, bulge, c0, c1) {
  const A = P(armPt(a[0], a[1], a[2])), B = P(armPt(b[0], b[1], b[2])), A2 = P(armPt(a[0], top, a[2])), B2 = P(armPt(b[0], top, b[2])), M = P(armPt((a[0] + b[0]) / 2, top + bulge * 2, (a[2] + b[2]) / 2));
  ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(A2[0], A2[1]); ctx.quadraticCurveTo(M[0], M[1], B2[0], B2[1]); ctx.lineTo(B[0], B[1]); ctx.closePath();
  ctx.fillStyle = lgrad(ctx, [0, Math.min(A2[1], M[1])], [0, A[1]], [[0, c0], [1, c1]]); ctx.fill(); return [A2, M, B2];
}
function armColors(s) { const d = s.door, f = s.flash, k = s.lampK; const cool = clamp(0.12 + 0.45 * d + 0.7 * f);
  return { hi: mix('#2c201a', '#4a3828', 0.35 * k + 0.2 * d), lo: '#120d0a', side: mix('#15100d', '#222a33', 0.5 * d), top: mix('#2a201a', '#7f98b4', cool), seat: mix('#261c17', '#5c6e82', cool * 0.6), edge: rgba('#b9d2ee', clamp(0.1 + 0.55 * d + 0.5 * f)) }; }
function drawArmBack(ctx, P, s) {
  const c = armColors(s);
  { const g0 = P(armPt(0, 0, 0)); ctx.fillStyle = 'rgba(4,6,8,0.4)'; ctx.beginPath(); ctx.ellipse(g0[0], g0[1], 0.62 * g0[2] * ARM.s, 0.14 * g0[2] * ARM.s, 0, 0, TAU); ctx.fill(); }
  for (const u of [-0.36, 0.36]) for (const v of [-0.34, 0.28]) { const q = P(armPt(u, 0, v)); ctx.fillStyle = '#0d0907'; ctx.fillRect(q[0] - 0.03 * q[2], q[1] - 0.08 * q[2], 0.06 * q[2], 0.08 * q[2]); }
  // 靠背（侧面 + 圆顶的正面）
  armQuad(ctx, P, [[0.43, 0.08, -0.42], [0.43, 0.08, -0.2], [0.43, 0.9, -0.2], [0.43, 0.9, -0.42]], c.side);
  const e = armRound(ctx, P, [-0.43, 0.3, -0.2], [0.43, 0.3, -0.2], 0.88, 0.09, c.hi, c.lo);
  ctx.strokeStyle = c.edge; ctx.lineWidth = Math.max(1.2, 0.012 * e[0][2]); ctx.beginPath(); ctx.moveTo(e[0][0], e[0][1]); ctx.quadraticCurveTo(e[1][0], e[1][1], e[2][0], e[2][1]); ctx.stroke();
  // 远侧扶手
  armQuad(ctx, P, [[-0.27, 0.08, -0.3], [-0.27, 0.08, 0.34], [-0.27, 0.56, 0.34], [-0.27, 0.56, -0.3]], c.lo);
  armQuad(ctx, P, [[-0.43, 0.56, -0.3], [-0.27, 0.56, -0.3], [-0.27, 0.56, 0.34], [-0.43, 0.56, 0.34]], c.top);
  armRound(ctx, P, [-0.43, 0.08, 0.34], [-0.27, 0.08, 0.34], 0.54, 0.035, c.hi, c.lo);
  // 座垫与前裙
  armQuad(ctx, P, [[-0.27, 0.42, -0.2], [0.28, 0.42, -0.2], [0.28, 0.42, 0.36], [-0.27, 0.42, 0.36]], c.seat);
  armRound(ctx, P, [-0.27, 0.09, 0.36], [0.28, 0.09, 0.36], 0.4, 0.012, c.hi, c.lo);
  armQuad(ctx, P, [[-0.27, 0.29, 0.362], [0.28, 0.29, 0.362], [0.28, 0.302, 0.362], [-0.27, 0.302, 0.362]], 'rgba(0,0,0,0.35)');
}
function drawArmFront(ctx, P, s) { // 近侧扶手：坐着的人的胯会被它挡住一点
  const c = armColors(s);
  armQuad(ctx, P, [[0.43, 0.08, -0.3], [0.43, 0.08, 0.34], [0.43, 0.55, 0.34], [0.43, 0.55, -0.3]], c.side);
  armQuad(ctx, P, [[0.28, 0.56, -0.3], [0.43, 0.55, -0.3], [0.43, 0.55, 0.34], [0.28, 0.56, 0.34]], c.top);
  armRound(ctx, P, [0.28, 0.08, 0.34], [0.43, 0.08, 0.34], 0.54, 0.035, c.hi, c.lo);
}
// —— 左前：一只矮纸箱和几本书（收拾到一半的遗物）——
function drawBoxes(ctx, P, s) {
  const k = s.lampK; const z = 1.3, x0 = -2.7, x1 = -2.2, h = 0.27;
  { const g0 = P([(x0 + x1) / 2 + 0.1, 0, z - 0.15]); ctx.fillStyle = 'rgba(4,6,8,0.4)'; ctx.beginPath(); ctx.ellipse(g0[0], g0[1], 0.5 * g0[2], 0.1 * g0[2], 0, 0, TAU); ctx.fill(); }
  poly(ctx, P, [[x0, h, z - 0.4], [x1, h, z - 0.4], [x1, h, z], [x0, h, z]], mix('#2c221a', '#6a4a30', 0.5 * k));
  vbox(ctx, P, x0, x1, 0, h, z, '#2b2119'); vbox(ctx, P, x0 + 0.2, x0 + 0.29, 0, h, z, 'rgba(190,170,130,0.13)');
  poly(ctx, P, [[x0 - 0.02, h, z - 0.4], [x0 + 0.24, h + 0.14, z - 0.48], [x0 + 0.26, h + 0.13, z - 0.44], [x0, h, z - 0.36]], '#241b15'); // 掀开的箱盖
  let y = h; for (const [xa, xb, hh, col] of [[-2.6, -2.3, 0.04, '#2a1c1b'], [-2.57, -2.28, 0.035, '#1c2a2a'], [-2.6, -2.34, 0.04, '#2a2a36']]) { vbox(ctx, P, xa, xb, y, y + hh, z - 0.1, col); y += hh; const a = P([xa, y, z - 0.1]), b = P([xb, y, z - 0.1]); ctx.fillStyle = rgba('#ffc890', 0.2 * k); ctx.fillRect(a[0], a[1] - 1, b[0] - a[0], 1.5); }
}

// 需要和远景一起虚化的布景件：先画到半幅离屏层，再带模糊贴回去
let _off = null;
function softPiece(ctx, P, env, draw) {
  const dof = clamp((3.4 - P.cam.w) / 1.6) * 5.5;
  if (dof <= 0.3 || typeof OffscreenCanvas === 'undefined') { draw(ctx); return; }
  const W = env.W, H = env.H; if (!_off) { const c = new OffscreenCanvas(W / 2, H / 2); _off = [c, c.getContext('2d')]; }
  const [c, x] = _off; x.setTransform(0.5, 0, 0, 0.5, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H); draw(x);
  ctx.save(); ctx.filter = `blur(${dof}px)`; ctx.drawImage(c, 0, 0, c.width, c.height, 0, 0, W, H); ctx.restore();
}

const SEAT_ARM = armPt(0, 0, 0.4);   // 扶手椅的落座点（脚的位置，在椅子前沿外）
const SEAT_CHAIR = [CHAIR.x, CHAIR.z + 0.25];

export default {
  id: 'study_night', name: '深夜的旧书房',
  desc: '父亲留下的旧书房，雨夜。后墙左半是顶天立地的书架（壁龛里挂着父亲的画像），右半是一扇高窗（雨痕、树影、冷光把窗格投在地板上），最右是通往走廊的房门。舞台中左是一张老书桌，桌上的绿罩黄铜台灯是唯一的室内光源，桌后一把高背椅（chair），右前角一把扶手椅（armchair）。房门平时关着：有人从门进来，先触发 cue door_open（走廊冷光洒进来），再让他从 off_right enter 到 door——站在 door 的人是逆光剪影；从门离开用 exit 到 door。cue lightning 是一次闪电。light 0..1 调台灯亮度（0 = 熄灯，只剩窗光）。翻书桌上的东西站在 desk（桌后、面向观众），和他对峙的人站 desk_side。',
  cold: false, ground: 'floor', groundColor: '#1a1411',
  bounds: { x0: -3.2, x1: 3.15, z0: -1.75, z1: 1.0 },
  marks: {
    center: [0.4, -0.2], left: [-1.5, 0.42], right: [1.3, -0.3], far_left: [-2.7, -0.25], far_right: [2.45, -0.45],
    off_left: [-5.4, 0.3], off_right: [3.0, -3.3], front: [0.2, 0.8], back: [0.35, -1.5],
    desk: [-1.1, -1.0], desk_front: [-0.95, 0.3], desk_side: [0.12, -0.62], chair: SEAT_CHAIR,
    door: [2.72, -1.72], window: [1.2, -1.55], shelf: [-2.75, -1.55], armchair: [SEAT_ARM[0], SEAT_ARM[2]], rug: [0.6, 0.35],
  },
  seats: {
    chair: { spots: { chair: SEAT_CHAIR }, face: 0, h: 0.4, depth: 0.25 },
    armchair: { spots: { armchair: [SEAT_ARM[0], SEAT_ARM[2]] }, face: ARM.yaw, h: 0.42 * ARM.s + 0.06, depth: 0.4 * ARM.s },
  },
  surfaces: { desk: { y: DESK.h, pos: [-1.06, -0.62] }, shelf: { y: ROWS[0], pos: [-2.75, -1.98] }, ground: { y: 0 } },
  looks: {
    window: [1.28, 1.6, WALL_Z], door: [2.8, 1.3, WALL_Z], lamp: [LAMP.x, LAMP.y + 0.28, LAMP.z], shelf: [-3.0, 1.45, SHELF_Z], desk: [-1.06, DESK.h + 0.05, -0.55],
    ceiling: [0.2, 4.4, -1.2], portrait: [PORTRAIT.x, PORTRAIT.y, SHELF_Z], chair: [CHAIR.x, 0.75, CHAIR.z], armchair: [ARM.x, 0.5, ARM.z], floor: [0.5, 0, 0.4], hall: [3.0, 1.2, -3.4],
  },
  cues: {
    lightning: '一次闪电：约 0.15 秒强冷光从窗外照亮全屋，随后 0.4 秒余辉；地板上的窗格影子瞬间变硬',
    door_open: '房门（右后）向走廊里打开：约 0.4 秒内走廊的冷光洒进来并一直保持，地板上多一道斜长的光；未触发时门关着、门口很暗',
  },
  portals: { door: { pos: [3.0, -3.2], fade: 0.5, needs: 'door_open', desc: '房门（走出书房，进走廊）' } },
  dof: 1, vignette: 0.66, vignetteColor: '#020507', wide: { x: 0.9, y: 0.9, w: 6.0 },
  // 高背椅、书桌、扶手椅（落座点都在障碍之外）
  obstacles: [{ x0: -1.88, x1: -1.32, z0: -1.48, z1: -1.04 }, { x0: -1.96, x1: -0.34, z0: -0.82, z1: -0.16 }, { x0: 2.72, x1: 3.5, z0: 0.65, z1: 1.19 }],
  lighting(t, env) {
    const s = state(t, env); const k = s.lampK, f = s.flash, d = s.door;
    const keys = [
      { pos: [LAMP.x, LAMP.y + 0.3, LAMP.z], color: '#ffbd76', rim: '#ffe4b6', radius: 1.75, strength: k },
      { pos: [1.3, 2.0, WALL_Z], color: '#86a9dc', rim: '#cfe0ff', radius: 2.3, strength: 0.42 },
    ];
    if (d > 0.01) keys.push({ pos: [3.4, 2.3, -3.1], color: '#7b98bc', rim: '#e6f1ff', radius: 6, reach: 1.15, strength: 0.62 * d }); // 走廊的光：门口最强，斜着扫过半个屋子
    if (f > 0.01) keys.push({ pos: [1.3, 2.3, WALL_Z], color: '#d2e2ff', rim: '#ffffff', radius: 9, strength: 1.7 * f });
    const dim = (1 - clamp(k)) * 0.5;
    const lift = clamp(dim + 0.3 * d);   // 熄灯后眼睛适应了暗处 / 门开后走廊的光抬高了屋里的底子
    const amb = [mix(mix('#a4b8c6', '#adc1dc', lift), '#eaf1ff', f * 0.9), mix(mix('#6d859c', '#748cb4', lift), '#b4c8ee', f * 0.9), mix(mix('#44586f', '#4a608a', lift), '#7890c0', f * 0.9)];
    return { amb, ambA: [0.82 - 0.06 * lift, 0.45], keys, fill: { color: '#82ace4', alpha: 0.42 + 0.1 * lift + 0.25 * f, dir: [-0.1, 1] }, shadow: { color: '#04070b', alpha: 0.42 } };
  },
  drawFar(ctx, P, t, env) {
    const { W, H } = env; const s = state(t, env); const br = branchLines(t);
    ctx.fillStyle = '#05080a'; ctx.fillRect(0, 0, W, H);
    onPlane(ctx, P, WALL_Z, (c) => {
      paintWall(c, SHELF.x1 - 0.3, 7, s.flash);
      drawWindow(c, t, s, br);
      c.fillStyle = '#5a4728'; c.fillRect(0.32, 2.46, 1.92, 0.026); ell(c, 0.31, 2.473, 0.032, 0.032, '#6a5530'); ell(c, 2.25, 2.473, 0.032, 0.032, '#6a5530');
      curtain(c, 0.38, 0.8, 1, s.flash); curtain(c, 1.76, 2.14, -1, s.flash);
    });
    drawHall(ctx, P, s);
    drawFloor(ctx, P, t, s, br);
    { const o = P([0, 0, SHELF_Z]), ex = P([1, 0, SHELF_Z]); const xMax = (W - o[0]) / (ex[0] - o[0]) + 0.1; if (xMax > SHELF.x0) onPlane(ctx, P, SHELF_Z, (c) => drawShelf(c, -o[0] / (ex[0] - o[0]) - 0.1, xMax)); } // 门那段墙由布景件来画（见 pieces）
    // 台灯映在书架和墙上的暖光
    if (s.lampK > 0.01) { const q = P([LAMP.x - 0.15, 1.0, SHELF_Z]); const r = 2.3 * q[2]; ctx.save(); ctx.globalCompositeOperation = 'screen'; const g = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r); g.addColorStop(0, rgba('#ffb46c', 0.32 * s.lampK)); g.addColorStop(0.4, rgba('#e88a4c', 0.13 * s.lampK)); g.addColorStop(1, 'rgba(232,138,76,0)'); ctx.fillStyle = g; ctx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r); ctx.restore(); }
    if (s.flash > 0.01) { ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgba(150,182,255,${0.22 * s.flash})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  },
  pieces(P, t, env) {
    const s = state(t, env);
    return [
      { z: WALL_Z + 0.005, draw: (ctx) => { if (P([2.16, 0, WALL_Z])[0] < env.W + 20) softPiece(ctx, P, env, (c) => drawDoorWall(c, P, s, true)); } },
      { z: CHAIR.z - 0.25, draw: (ctx) => drawChair(ctx, P, s) },
      { z: DESK.zb - 0.01, draw: (ctx) => drawDesk(ctx, P, s) },
      { z: ARM.z - 0.3, draw: (ctx) => drawArmBack(ctx, P, s) },
      { z: SEAT_ARM[2] + 0.02, draw: (ctx) => drawArmFront(ctx, P, s) },
      { z: 1.3, draw: (ctx) => drawBoxes(ctx, P, s) },
    ];
  },
  drawFront(ctx, P, t, env) {
    const { W, H } = env; const s = state(t, env); const k = s.lampK;
    if (k > 0.01) {
      // 灯光里浮着的灰尘
      const ly = LAMP.y + 0.3;
      for (let i = 0; i < 26; i++) {
        const h1 = hash(i * 3.17 + 1), h2 = hash(i * 7.31 + 2), h3 = hash(i * 1.73 + 3), h4 = hash(i * 9.9 + 4);
        const w = [LAMP.x + (h1 - 0.5) * 1.8 + 0.1 * Math.sin(t * (0.2 + h3 * 0.3) + h4 * 9), 0.62 + ((h2 * 1.0 + t * 0.012 * (0.5 + h3)) % 1.0), LAMP.z + (h4 - 0.5) * 1.0];
        const q = P(w); const dl = Math.hypot(w[0] - LAMP.x, w[1] - ly) / 1.0; const a = clamp(1 - dl) * (0.25 + 0.3 * (0.5 + 0.5 * Math.sin(t * (0.7 + h1) + i))) * k; if (a < 0.02) continue;
        ctx.fillStyle = rgba('#ffe2b0', a); ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(0.7, (0.004 + 0.004 * h3) * q[2]), 0, TAU); ctx.fill();
      }
      const q = P([LAMP.x, LAMP.y + 0.25, LAMP.z]); const r = 1.0 * q[2]; ctx.save(); ctx.globalCompositeOperation = 'screen';
      const g = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r); g.addColorStop(0, rgba('#ffe6b8', 0.42 * k)); g.addColorStop(0.14, rgba('#ffc98a', 0.2 * k)); g.addColorStop(0.5, rgba('#f0a060', 0.06 * k)); g.addColorStop(1, 'rgba(240,160,96,0)');
      ctx.fillStyle = g; ctx.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r); ctx.restore();
    }
    if (s.flash > 0.01) { ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = `rgba(165,195,255,${0.1 * s.flash})`; ctx.fillRect(0, 0, W, H); ctx.restore(); }
    const fog = ctx.createLinearGradient(0, 0, 0, H); fog.addColorStop(0, 'rgba(3,6,9,0.42)'); fog.addColorStop(0.4, 'rgba(3,6,9,0)'); fog.addColorStop(0.72, 'rgba(3,6,9,0)'); fog.addColorStop(1, 'rgba(3,5,8,0.5)');
    ctx.fillStyle = fog; ctx.fillRect(0, 0, W, H);
  },
};
