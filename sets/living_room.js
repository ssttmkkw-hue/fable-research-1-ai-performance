// 布景：夜里的小客厅。全部程序化绘制。
// 两种灯光状态由 env.lightK 平滑过渡：0 = 关灯（窗外冷蓝月光 + 玄关门缝一线暖光），1 = 开灯（吊灯 + 落地灯的暖黄光）。
// 舞台提示：door_light（玄关灯亮，门口洒进一片暖光）、door_dark（玄关灯灭）、clock（挂钟整点报时）。
// 空间：后墙 z=-2.3；左墙是一面向外张开的斜墙（舞台"箱式布景"的侧墙），上面开着入户门洞，门外是玄关；
//       沙发面向观众，是一件有深度的物件：站在 behind_sofa 的人下半身被靠背挡住，duck 之后只露出头顶。
import { clamp, lerp, hash, fbm1, TAU, smooth, hexToRgb } from '../engine/math.js';

const ZB = -2.3, CEIL = 2.72, XC = -2.3, SLOPE = 0.46;
const XW = (z) => XC - SLOPE * (z - ZB);                 // 左斜墙在深度 z 处的 x
const DOOR = { z0: -1.0, z1: 0.2, h: 2.05 };             // 门洞（开在左斜墙上）
const HALL = 1.35;                                       // 玄关进深（门洞后面那面墙离左墙的距离）
const WIN = { x0: -1.45, x1: 0.0, y0: 0.95, y1: 2.2, mx: -0.725, my: 1.73 };
const SOFA = { x0: 0.2, x1: 2.05, zb: -1.05, zf: -0.35, seatH: 0.42, backH: 0.98, armH: 0.64, armW: 0.16 };
const TABLE = { x0: 0.62, x1: 1.58, z0: 0.1, z1: 0.56, h: 0.42 };
const CAB = { x0: 2.17, x1: 2.95, z0: -0.92, z1: -0.42, h: 0.76 };
const LAMP = { x: 3.13, z: -0.78, y0: 1.47, y1: 1.8 };    // 落地灯（灯罩底/顶）
const PEND = { x: 1.1, z: 0.2, y0: 2.1, y1: 2.33, r: 0.3 }; // 吊灯
const CLOCK = { x: 0.5, y: 2.0, r: 0.17 };
const RUG = { x0: -0.08, x1: 2.3, z0: -0.3, z1: 1.12 };
const PLANT = { x: -3.78, z: 1.62 };
const SKEW = 0.22, THROW = 0.9;                          // 月光落地：窗上高 h 的点落在 (x + SKEW·h, z = ZB + THROW·h)
const moonHit = (x, y) => [x + SKEW * y, 0, ZB + THROW * y];

// —— 颜色：每种材质一对 [关灯, 开灯]，按 lightK 混合 ——
const PAL = {
  void: ['#090c26', '#241a1c'],
  wall: ['#262d5e', '#b58543'], wallL: ['#1f2550', '#9c7040'], wallF: ['#12173c', '#6b4a2f'], wallFD: ['#080b24', '#3d2a20'], ceil: ['#181d44', '#8f6a42'],
  stripe: ['#303870', '#c4954f'], base: ['#131737', '#553628'], trim: ['#343e78', '#e6d6bb'], trimD: ['#1a2048', '#b9a68a'],
  hall: ['#0e1233', '#3b2a2c'], hallF: ['#10143a', '#4a3028'],
  floorA: ['#1b214d', '#5c382a'], floorB: ['#2b3368', '#8a563a'], plank: ['#141940', '#42281c'],
  rug: ['#2a2b62', '#9c493d'], rugB: ['#3c4683', '#dcc097'], rugD: ['#212352', '#7b372f'],
  skyT: ['#27367e', '#0d1235'], skyB: ['#6f86d2', '#2a3a78'], city: ['#18204f', '#0a0e2a'], cityLit: ['#ffd9a0', '#f2b76a'],
  frame: ['#161b40', '#e3d5bd'], sheer: ['#9db2f2', '#f3e6cd'], drape: ['#19214e', '#3d6b72'], drapeD: ['#11173e', '#2c5258'], rod: ['#0f1333', '#4a3226'],
  rad: ['#222a5a', '#c2a87c'], radD: ['#181e48', '#927854'],
  sofa: ['#1e2c5c', '#3f7b80'], sofaD: ['#162048', '#2d5f64'], sofaHi: ['#2d3f78', '#5c9b9b'], sofaSeat: ['#263668', '#4d8c8e'],
  pilA: ['#3a467f', '#dba743'], pilAD: ['#2b3568', '#b98427'], pilB: ['#33305f', '#b9563f'], pilBD: ['#28264f', '#963f2e'],
  wood: ['#131636', '#462d21'], woodM: ['#1d234f', '#7a4b30'], woodHi: ['#2c356c', '#a66f44'], woodTop: ['#343f7c', '#bd8552'],
  metal: ['#0e1230', '#2e2420'], shadeOff: ['#2a3366', '#eeb262'], shadeOn: ['#313b70', '#ffe2a6'],
  leaf: ['#10263e', '#3a7350'], leafD: ['#0b1b33', '#28573d'], leafHi: ['#1c3a58', '#5a9a62'], pot: ['#22254f', '#b8673c'], potD: ['#191b40', '#8d4a2b'],
  coat: ['#171c44', '#5b4664'], hat: ['#1d2350', '#8b6b49'], bag: ['#1a1f48', '#7e4a36'],
  clockF: ['#3a4682', '#f0e5cc'], clockR: ['#121638', '#4a3024'], hand: ['#0b0e28', '#2b1d18'], brass: ['#56609a', '#d8ab4e'],
  mat: ['#2c3568', '#efe3ca'], picA: ['#283062', '#6fa3a0'], picB: ['#343c72', '#d8a45a'], picC: ['#222a58', '#b9604a'],
  door: ['#1a2150', '#8e5d3c'], doorD: ['#141a42', '#734930'],
  shadow: ['#060920', '#2a1610'],
};
const _rgb = {}; const rgbOf = (h) => _rgb[h] || (_rgb[h] = hexToRgb(h));
function mix3(a, b, k) { const A = rgbOf(a), B = rgbOf(b); return [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k]; }
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const C = (name, k, a = 1) => { const p = PAL[name]; return css(mix3(p[0], p[1], k), a); };

// —— 状态 ——
function state(env) {
  const k = clamp(env.lightK ?? 1); const cue = env.cue || (() => -1);
  const on = cue('door_light'), off = cue('door_dark');
  let d = on < 0 ? 0 : smooth(clamp(on / 0.3)); if (on >= 0 && off >= 0 && off < on) d *= 1 - smooth(clamp(off / 0.4));
  return { k, d, clock: cue('clock'), hour: env.clockHour ?? 9 };
}

// —— 小工具 ——
function path(ctx, P, pts) { ctx.beginPath(); for (let i = 0; i < pts.length; i++) { const q = P(pts[i]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); } ctx.closePath(); }
function poly(ctx, P, pts, fill) { path(ctx, P, pts); ctx.fillStyle = fill; ctx.fill(); }
function box(ctx, P, x0, x1, y0, y1, z, fill) { const a = P([x0, y1, z]), b = P([x1, y0, z]); ctx.fillStyle = fill; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
function rr(ctx, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function rbox(ctx, P, x0, x1, y0, y1, z, r, fill) { const a = P([x0, y1, z]), b = P([x1, y0, z]); rr(ctx, a[0], a[1], b[0] - a[0], b[1] - a[1], r * a[2]); ctx.fillStyle = fill; ctx.fill(); }
function seg(ctx, P, a, b, w, col) { const p = P(a), q = P(b); ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.6, w * (p[2] + q[2]) / 2); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
function vgrad(ctx, P, y0, y1, z, c0, c1) { const a = P([0, y1, z]), b = P([0, y0, z]); const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, c1); g.addColorStop(1, c0); return g; }
function glow(ctx, x, y, r, rgb, a, sy = 1, mid = 0.4) {
  if (a <= 0.004 || r < 1) return; ctx.save(); ctx.translate(x, y); ctx.scale(1, sy);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, css(rgb, a)); g.addColorStop(mid, css(rgb, a * 0.38)); g.addColorStop(1, css(rgb, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
}
const WARM = [255, 205, 135], WARM2 = [255, 226, 170], COOL = [150, 178, 255];

// ============ 远景层（会被景深虚化）：玄关、地板、墙、窗、挂件、地面光 ============
function drawHall(ctx, P, S) {
  // 从门洞斜着望进去，看到的是玄关深处那面墙（z≈-3.5..-1.6 一段）：上面是入户门，门缝漏进一线楼道的暖光
  const { k, d } = S; const zA = -5.2, zB = 1.4; const hx = (z) => XW(z) - HALL;
  const lit = (rgb, to, a = 0.92) => css(rgb.map((v, i) => lerp(v, to[i], d * a)));
  const base = mix3(PAL.hall[0], PAL.hall[1], k);
  const a = P([hx(-2.6), 2.7, -2.6]), b = P([hx(-2.6), 0, -2.6]); const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, lit(base, [150, 100, 64])); g.addColorStop(0.5, lit(base, [224, 168, 102])); g.addColorStop(1, lit(base, [176, 120, 74]));
  poly(ctx, P, [[hx(zA), 0, zA], [hx(zB), 0, zB], [hx(zB), 2.7, zB], [hx(zA), 2.7, zA]], g);
  poly(ctx, P, [[XW(zA), 0, zA], [XW(0.5), 0, 0.5], [hx(0.5), 0, 0.5], [hx(zA), 0, zA]], lit(mix3(PAL.hallF[0], PAL.hallF[1], k), [170, 112, 70], 0.9));
  poly(ctx, P, [[hx(zA), 0, zA], [hx(zB), 0, zB], [hx(zB), 0.1, zB], [hx(zA), 0.1, zA]], lit(mix3(PAL.base[0], PAL.base[1], k), [110, 70, 46], 0.8));
  // 入户门（关着）
  const dz0 = -3.32, dz1 = -2.5; const leak = (1 - d * 0.8) * lerp(1, 0.75, k);
  poly(ctx, P, [[hx(dz0) + 0.01, 0.02, dz0], [hx(dz1) + 0.01, 0.02, dz1], [hx(dz1) + 0.01, 2.02, dz1], [hx(dz0) + 0.01, 2.02, dz0]], lit(mix3('#0a0d28', '#4a3024', k), [142, 90, 56], 0.85));
  for (const [ya, yb] of [[0.16, 0.92], [1.06, 1.88]]) poly(ctx, P, [[hx(dz0 + 0.12) + 0.012, ya, dz0 + 0.12], [hx(dz1 - 0.12) + 0.012, ya, dz1 - 0.12], [hx(dz1 - 0.12) + 0.012, yb, dz1 - 0.12], [hx(dz0 + 0.12) + 0.012, yb, dz0 + 0.12]], lit(mix3('#080a22', '#3e281e', k), [120, 74, 46], 0.85));
  const c = P([hx(dz1) + 0.014, 1.0, dz1]);
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  glow(ctx, c[0], c[1], 0.7 * c[2], WARM, 0.36 * leak, 2.2);
  const f = P([hx(-2.9) + 0.02, 0.02, -2.9]); glow(ctx, f[0], f[1], 0.8 * f[2], WARM, 0.3 * leak, 0.35);
  ctx.restore();
  seg(ctx, P, [hx(dz1) + 0.014, 0.03, dz1], [hx(dz1) + 0.014, 2.0, dz1], 0.03, css([255, 216, 152], 0.95 * leak));
  seg(ctx, P, [hx(dz0) + 0.014, 0.028, dz0], [hx(dz1) + 0.014, 0.028, dz1], 0.024, css([255, 200, 130], 0.85 * leak));
  // 玄关灯
  if (d > 0.01) { const m = P([XW(-0.4), 1.75, -0.4]); ctx.save(); ctx.globalCompositeOperation = 'screen'; glow(ctx, m[0], m[1], 1.5 * m[2], WARM2, 0.42 * d, 1.2, 0.35); ctx.restore(); }
}

function drawFloor(ctx, P, t, S, W, H) {
  const { k, d } = S; const a = P([0, 0, ZB]), b = P([0, 0, 3.6]);
  const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, C('floorA', k)); g.addColorStop(1, C('floorB', k));
  poly(ctx, P, [[XC, 0, ZB], [12, 0, ZB], [12, 0, 9], [XW(9), 0, 9]], g);
  // 木地板：沿 x 方向的长条 + 错开的接缝
  ctx.strokeStyle = C('plank', k, 0.4); ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 22; i++) { const z = ZB + 0.12 + i * 0.27; const p = P([Math.max(XW(z), P.cam.x - 9), 0, z]), q = P([P.cam.x + 9, 0, z]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]);
    for (let j = 0; j < 7; j++) { const x = -3.2 + j * 1.35 + hash(i * 7.1 + j * 3.3) * 1.1; if (x < XW(z) + 0.05) continue; const u = P([x, 0, z]), v = P([x, 0, z + 0.27]); ctx.moveTo(u[0], u[1]); ctx.lineTo(v[0], v[1]); } }
  ctx.stroke();
  // 几块颜色略有出入的木板
  for (let i = 0; i < 16; i++) { const zi = Math.floor(hash(i * 5.7) * 20); const z = ZB + 0.12 + zi * 0.27; const x = -2.2 + hash(i * 9.3) * 5.6; if (x < XW(z) + 0.1) continue;
    poly(ctx, P, [[x, 0, z], [x + 1.1, 0, z], [x + 1.1, 0, z + 0.27], [x, 0, z + 0.27]], hash(i * 2.1) > 0.5 ? C('floorB', k, 0.16) : C('plank', k, 0.14)); }
  // 地毯
  const R = RUG; poly(ctx, P, [[R.x0, 0, R.z0], [R.x1, 0, R.z0], [R.x1, 0, R.z1], [R.x0, 0, R.z1]], C('rugB', k));
  const m = 0.07; poly(ctx, P, [[R.x0 + m, 0, R.z0 + m], [R.x1 - m, 0, R.z0 + m], [R.x1 - m, 0, R.z1 - m], [R.x0 + m, 0, R.z1 - m]], C('rug', k));
  const m2 = 0.17; ctx.strokeStyle = C('rugB', k, 0.55); ctx.lineWidth = 1.4; path(ctx, P, [[R.x0 + m2, 0, R.z0 + m2], [R.x1 - m2, 0, R.z0 + m2], [R.x1 - m2, 0, R.z1 - m2], [R.x0 + m2, 0, R.z1 - m2]]); ctx.stroke();
  for (let i = 0; i < 7; i++) { const x = R.x0 + 0.36 + i * ((R.x1 - R.x0 - 0.72) / 6), z = (R.z0 + R.z1) / 2 + (i % 2 ? 0.26 : -0.26), s = 0.085;
    poly(ctx, P, [[x - s, 0, z], [x, 0, z - s * 1.5], [x + s, 0, z], [x, 0, z + s * 1.5]], i % 2 ? C('rugD', k) : C('rugB', k, 0.6)); }
  for (let i = 0; i < 31; i++) { const z = R.z0 + 0.02 + i * ((R.z1 - R.z0 - 0.04) / 30); seg(ctx, P, [R.x0, 0, z], [R.x0 - 0.05, 0, z], 0.008, C('rugB', k, 0.8)); seg(ctx, P, [R.x1, 0, z], [R.x1 + 0.05, 0, z], 0.008, C('rugB', k, 0.8)); }

  ctx.save(); ctx.globalCompositeOperation = 'screen';
  // 月光落在地板上：四块窗格
  const mk = lerp(0.55, 0.07, k);
  const cols = [[WIN.x0 + 0.04, WIN.mx - 0.025], [WIN.mx + 0.025, WIN.x1 - 0.04]], rows = [[WIN.y0 + 0.04, WIN.my - 0.03], [WIN.my + 0.03, WIN.y1 - 0.04]];
  for (const [x0, x1] of cols) for (const [y0, y1] of rows) {
    const p0 = P(moonHit(x0, y0)), p1 = P(moonHit(x0, y1)); const gg = ctx.createLinearGradient(0, p0[1], 0, p1[1]); gg.addColorStop(0, css([160, 186, 255], mk)); gg.addColorStop(1, css([150, 176, 255], mk * 0.62));
    poly(ctx, P, [moonHit(x0, y0), moonHit(x1, y0), moonHit(x1, y1), moonHit(x0, y1)], gg); }
  const mc = P(moonHit(WIN.mx, 1.6)); glow(ctx, mc[0], mc[1], 2.3 * mc[2], COOL, lerp(0.2, 0.03, k), 0.3);
  // 玄关的暖光从门洞漏进来 / 玄关灯亮时洒进一大片（先铺一层暖色再叠一层亮度，冷蓝地板上才显得出"暖"）
  const da = 0.2 * (1 - k) * (1 - d) + d * lerp(0.62, 0.3, k);
  if (da > 0.004) { const p0 = P([XW(-0.4), 0, -0.4]), p1 = P([XW(-0.4) + 2.6, 0, -0.15]);
    const wedge = (rgb, al) => { const gg = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]); gg.addColorStop(0, css(rgb, al)); gg.addColorStop(0.55, css(rgb, al * 0.4)); gg.addColorStop(1, css(rgb, 0));
      poly(ctx, P, [[XW(-0.96), 0, -0.96], [XW(0.16), 0, 0.16], [XW(0.16) + 2.5, 0, 0.75], [XW(-0.96) + 2.8, 0, -0.8]], gg); };
    ctx.globalCompositeOperation = 'source-over'; wedge([206, 138, 84], da * 0.6 * (1 - k)); ctx.globalCompositeOperation = 'screen'; wedge(WARM, da * 0.75); }
  // 开灯：吊灯 / 落地灯的地面光池
  if (k > 0.01) { const c1 = P([PEND.x, 0, PEND.z + 0.05]); glow(ctx, c1[0], c1[1], 3.3 * c1[2], WARM, 0.5 * k, 0.27, 0.45); const c2 = P([LAMP.x - 0.25, 0, LAMP.z + 0.35]); glow(ctx, c2[0], c2[1], 1.7 * c2[2], WARM, 0.36 * k, 0.27, 0.45); }
  ctx.restore();
}

function drawWindow(ctx, P, t, S) {
  const { k } = S; const w = WIN; const a = P([w.x0, w.y1, ZB]), b = P([w.x1, w.y0, ZB]); const s = a[2];
  // 窗外：夜空、月亮、对面的楼
  ctx.save(); ctx.beginPath(); ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.clip();
  const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, C('skyT', k)); g.addColorStop(1, C('skyB', k)); ctx.fillStyle = g; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  for (let i = 0; i < 14; i++) { const q = P([-3.4 + hash(i * 3.3) * 4.6, 1.5 + hash(i * 7.9) * 1.6, -9]); ctx.fillStyle = css([225, 232, 255], (0.35 + 0.4 * hash(i * 1.7)) * (0.7 + 0.3 * Math.sin(t * (0.7 + hash(i)) + i * 2))); ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(0.6, 0.006 * q[2] * (1 + hash(i * 2.9))), 0, TAU); ctx.fill(); }
  const m = P([-1.28, 1.96, -7]); const mr = 0.135 * m[2];
  ctx.globalCompositeOperation = 'screen'; glow(ctx, m[0], m[1], mr * 5.5, [200, 216, 255], lerp(0.5, 0.3, k), 1, 0.3); ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#f2f4ff'; ctx.beginPath(); ctx.arc(m[0], m[1], mr, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(186,198,236,0.55)'; ctx.beginPath(); ctx.arc(m[0] - mr * 0.3, m[1] - mr * 0.2, mr * 0.24, 0, TAU); ctx.arc(m[0] + mr * 0.34, m[1] + mr * 0.3, mr * 0.16, 0, TAU); ctx.fill();
  // 对面的楼（两层剪影，零星几扇亮着的窗）
  const blk = [[-4.4, 1.05, 0.9, -12], [-3.5, 1.5, 0.7, -12], [-2.75, 1.2, 1.0, -12], [-1.7, 1.72, 0.75, -12], [-0.9, 1.3, 1.1, -12], [0.3, 1.58, 0.8, -12], [1.2, 1.15, 1.2, -12]];
  ctx.fillStyle = C('city', k, 0.55); for (const [x, h, wd, z] of blk) box(ctx, P, x - 0.6, x - 0.6 + wd * 1.3, -1, h + 0.25, z - 6, ctx.fillStyle);
  for (const [x, h, wd, z] of blk) { box(ctx, P, x, x + wd, -1, h, z, C('city', k));
    for (let j = 0; j < 5; j++) { const hx = hash(x * 3.1 + j * 1.9), hy = hash(x * 5.3 + j * 4.1); if (hash(x + j * 7.7) > 0.42) continue; const wx = x + 0.1 + hx * (wd - 0.3), wy = h - 0.2 - hy * 0.7; box(ctx, P, wx, wx + 0.09, wy, wy + 0.11, z, C('cityLit', k, 0.85)); } }
  seg(ctx, P, [-1.4, 1.72, -12], [-1.4, 2.0, -12], 0.02, C('city', k)); seg(ctx, P, [0.75, 1.58, -12], [0.75, 1.8, -12], 0.02, C('city', k));
  // 街灯的冷光从楼下漫上来
  const sl = P([w.mx, w.y0, ZB]); ctx.globalCompositeOperation = 'screen'; glow(ctx, sl[0], sl[1] + 0.1 * s, 1.1 * s, [170, 200, 255], lerp(0.3, 0.14, k), 0.55);
  ctx.restore();
  // 纱帘（两幅，半透，轻轻摆）
  const sway = 0.012 * fbm1(t * 0.3, 5);
  for (const [x0, x1, dir] of [[w.x0, w.x0 + 0.38, 1], [w.x1 - 0.38, w.x1, -1]]) {
    const p0 = P([x0, w.y1, ZB]), p1 = P([x1, w.y0, ZB]); const gg = ctx.createLinearGradient(p0[0], 0, p1[0], 0); const al = lerp(0.3, 0.72, k);
    for (let i = 0; i <= 6; i++) gg.addColorStop(i / 6, C('sheer', k, al * (i % 2 ? 0.62 : 1)));
    const e = (dir > 0 ? x1 : x0) + sway * dir; const o = dir > 0 ? x0 : x1;
    path(ctx, P, [[o, w.y1, ZB], [e, w.y1, ZB], [e + 0.03 * dir, (w.y0 + w.y1) / 2, ZB], [e - 0.02 * dir + sway * 2, w.y0, ZB], [o, w.y0, ZB]]); ctx.fillStyle = gg; ctx.fill(); }
  // 窗框
  const fr = C('frame', k), fw = 0.045;
  box(ctx, P, w.x0 - fw, w.x1 + fw, w.y1, w.y1 + fw, ZB, fr); box(ctx, P, w.x0 - fw, w.x0, w.y0, w.y1, ZB, fr); box(ctx, P, w.x1, w.x1 + fw, w.y0, w.y1, ZB, fr);
  box(ctx, P, w.mx - 0.022, w.mx + 0.022, w.y0, w.y1, ZB, fr); box(ctx, P, w.x0, w.x1, w.my - 0.02, w.my + 0.02, ZB, fr);
  // 窗台 + 一小盆剪影似的花
  poly(ctx, P, [[w.x0 - 0.1, w.y0, ZB], [w.x1 + 0.1, w.y0, ZB], [w.x1 + 0.12, w.y0, ZB + 0.16], [w.x0 - 0.12, w.y0, ZB + 0.16]], C('trim', k));
  box(ctx, P, w.x0 - 0.12, w.x1 + 0.12, w.y0 - 0.05, w.y0, ZB + 0.16, C('trimD', k));
  { const px = w.x1 - 0.33, pz = ZB + 0.1; poly(ctx, P, [[px - 0.07, w.y0, pz], [px + 0.07, w.y0, pz], [px + 0.09, w.y0 + 0.13, pz], [px - 0.09, w.y0 + 0.13, pz]], C('pot', k));
    const q = P([px, w.y0 + 0.13, pz]); ctx.fillStyle = C('leafD', k); for (let i = 0; i < 5; i++) { const an = -Math.PI / 2 + (i - 2) * 0.42 + 0.03 * Math.sin(t * 0.6 + i); const L = (0.17 + 0.05 * hash(i * 3.1)) * q[2]; ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(an); ctx.beginPath(); ctx.ellipse(L * 0.55, 0, L * 0.55, L * 0.17, 0, 0, TAU); ctx.fill(); ctx.restore(); } }
  // 窗帘杆 + 两侧的布帘
  seg(ctx, P, [w.x0 - 0.36, w.y1 + 0.16, ZB + 0.06], [w.x1 + 0.36, w.y1 + 0.16, ZB + 0.06], 0.028, C('rod', k));
  for (const x of [w.x0 - 0.36, w.x1 + 0.36]) { const q = P([x, w.y1 + 0.16, ZB + 0.06]); ctx.fillStyle = C('rod', k); ctx.beginPath(); ctx.arc(q[0], q[1], 0.03 * q[2], 0, TAU); ctx.fill(); }
  for (const [x0, x1, sd] of [[w.x0 - 0.29, w.x0 + 0.05, 1], [w.x1 - 0.05, w.x1 + 0.29, -1]]) {
    const yT = w.y1 + 0.16, yB = 0.09, z = ZB + 0.06; const n = 4, fwid = (x1 - x0) / n;
    for (let i = 0; i < n; i++) { const xa = x0 + i * fwid, xb = xa + fwid + 0.004; const sw = sway * 1.5 * (0.5 + 0.5 * hash(i * 3.7 + x0)) + 0.012 * (i - 1.5) * sd;
      path(ctx, P, [[xa, yT, z], [xb, yT, z], [xb + sw, yB + 0.02 * (i % 2), z], [xa + sw, yB + 0.02 * ((i + 1) % 2), z]]); ctx.fillStyle = i % 2 ? C('drapeD', k) : C('drape', k); ctx.fill(); }
    // 月光给布帘靠窗那一侧镶一道边
    const xe = sd > 0 ? x1 : x0; seg(ctx, P, [xe, yT - 0.03, z], [xe + sway, w.y0 - 0.25, z], 0.014, css([170, 195, 255], lerp(0.5, 0.0, k)));
  }
  // 暖气片
  { const x0 = -1.22, x1 = -0.22, y0 = 0.14, y1 = 0.76, z = ZB + 0.1; box(ctx, P, x0, x1, y0, y1, z, C('radD', k)); for (let i = 0; i < 10; i++) { const x = x0 + 0.02 + i * 0.1; rbox(ctx, P, x, x + 0.075, y0 + 0.02, y1 + 0.02, z, 0.03, C('rad', k)); } box(ctx, P, x0, x1, y0 - 0.02, y0 + 0.02, z, C('radD', k)); }
}

function drawClock(ctx, P, t, S) {
  const { k, clock: tau } = S; let shake = 0; const strikes = [0, 1.5, 3.0];
  if (tau >= 0) for (const s0 of strikes) { const u = tau - s0; if (u > 0 && u < 1.4) shake += Math.exp(-4.5 * u) * Math.sin(40 * u) * 0.012; }
  const c = P([CLOCK.x + shake, CLOCK.y, ZB]); const s = c[2], r = CLOCK.r * s;
  // 钟摆
  const ang = 0.24 * Math.sin(t * TAU / 1.6) + shake * 6; const L = 0.34 * s; const bx = c[0] + Math.sin(ang) * L, by = c[1] + Math.cos(ang) * L;
  rr(ctx, c[0] - 0.075 * s, c[1], 0.15 * s, 0.44 * s, 0.03 * s); ctx.fillStyle = C('clockR', k); ctx.fill();
  rr(ctx, c[0] - 0.052 * s, c[1] + 0.1 * s, 0.104 * s, 0.31 * s, 0.02 * s); ctx.fillStyle = C('hand', k, 0.75); ctx.fill();
  ctx.strokeStyle = C('brass', k); ctx.lineWidth = Math.max(1, 0.012 * s); ctx.beginPath(); ctx.moveTo(c[0], c[1] + 0.1 * s); ctx.lineTo(bx, by); ctx.stroke();
  ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(bx, by, 0.034 * s, 0, TAU); ctx.fill();
  // 钟面
  ctx.fillStyle = C('clockR', k); ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, TAU); ctx.fill();
  ctx.fillStyle = C('clockF', k); ctx.beginPath(); ctx.arc(c[0], c[1], r * 0.82, 0, TAU); ctx.fill();
  ctx.fillStyle = C('hand', k, 0.8); for (let i = 0; i < 12; i++) { const a = i * TAU / 12; ctx.beginPath(); ctx.arc(c[0] + Math.sin(a) * r * 0.66, c[1] - Math.cos(a) * r * 0.66, (i % 3 ? 0.009 : 0.016) * s, 0, TAU); ctx.fill(); }
  // 指针：平时停在 11:59，报时那一下分针"咔"地跳到 12
  const j = tau < 0 ? 0 : smooth(clamp(tau / 0.22)); const hr = S.hour; const mAng = lerp(59 / 60, 1, j) * TAU, hAng = lerp(hr - 1 + 59 / 60, hr, j) / 12 * TAU;
  ctx.strokeStyle = C('hand', k); ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.2, 0.022 * s); ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(c[0] + Math.sin(hAng) * r * 0.42, c[1] - Math.cos(hAng) * r * 0.42); ctx.stroke();
  ctx.lineWidth = Math.max(1, 0.014 * s); ctx.beginPath(); ctx.moveTo(c[0], c[1]); ctx.lineTo(c[0] + Math.sin(mAng) * r * 0.66, c[1] - Math.cos(mAng) * r * 0.66); ctx.stroke(); ctx.lineCap = 'butt';
  ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(c[0], c[1], 0.014 * s, 0, TAU); ctx.fill();
  // 报时：三声，钟身轻颤，两侧荡出声波纹
  if (tau >= 0) { const rgb = mix3('#b9c8ff', '#fff0cc', k); ctx.lineCap = 'round';
    for (const s0 of strikes) for (let n = 0; n < 2; n++) { const u = (tau - s0 - n * 0.16) / 1.25; if (u <= 0 || u >= 1) continue; const rad = r * (1.35 + 1.5 * u); ctx.strokeStyle = css(rgb, 0.8 * Math.pow(1 - u, 1.4)); ctx.lineWidth = Math.max(1.2, 0.022 * s * (1 - u * 0.5));
      ctx.beginPath(); ctx.arc(c[0], c[1], rad, -0.55, 0.55); ctx.stroke(); ctx.beginPath(); ctx.arc(c[0], c[1], rad, Math.PI - 0.55, Math.PI + 0.55); ctx.stroke(); }
    ctx.lineCap = 'butt'; }
}

function drawFrames(ctx, P, t, S) {
  const { k } = S; const z = ZB;
  const fr = (x0, x1, y0, y1, pic, kind) => {
    box(ctx, P, x0 + 0.015, x1 + 0.02, y0 - 0.02, y1 - 0.015, z, C('shadow', k, 0.22));
    box(ctx, P, x0, x1, y0, y1, z, C('wood', k)); const m = 0.028; box(ctx, P, x0 + m, x1 - m, y0 + m, y1 - m, z, C('mat', k));
    const n = 0.075, a = x0 + n, b = x1 - n, c = y0 + n, d = y1 - n; box(ctx, P, a, b, c, d, z, C(pic, k));
    const p0 = P([a, d, z]), p1 = P([b, c, z]); ctx.save(); ctx.beginPath(); ctx.rect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]); ctx.clip();
    if (kind === 0) { const q = P([(a + b) / 2 + 0.03, lerp(c, d, 0.64), z]); ctx.fillStyle = C('mat', k, 0.85); ctx.beginPath(); ctx.arc(q[0], q[1], 0.05 * q[2], 0, TAU); ctx.fill(); poly(ctx, P, [[a, c, z], [a, lerp(c, d, 0.3), z], [lerp(a, b, 0.4), lerp(c, d, 0.42), z], [b, lerp(c, d, 0.22), z], [b, c, z]], C('picC', k)); }
    else if (kind === 1) { poly(ctx, P, [[a, c, z], [a, lerp(c, d, 0.42), z], [lerp(a, b, 0.28), lerp(c, d, 0.7), z], [lerp(a, b, 0.5), lerp(c, d, 0.4), z], [lerp(a, b, 0.72), lerp(c, d, 0.62), z], [b, lerp(c, d, 0.3), z], [b, c, z]], C('picA', k)); box(ctx, P, a, b, c, lerp(c, d, 0.16), z, C('picC', k, 0.7)); }
    else { const q = P([(a + b) / 2, (c + d) / 2, z]); ctx.fillStyle = C('picB', k); ctx.beginPath(); ctx.arc(q[0], q[1] + 0.02 * q[2], 0.035 * q[2], 0, TAU); ctx.fill(); }
    ctx.restore();
  };
  fr(2.14, 2.44, 1.8, 2.2, 'picB', 0); fr(2.54, 3.0, 1.92, 2.2, 'picB', 1); fr(2.54, 2.76, 1.7, 1.86, 'picA', 2);
  // 衣帽钩：一件外套、一顶帽子
  box(ctx, P, -2.2, -1.84, 1.76, 1.8, z, C('wood', k));
  for (const x of [-2.1, -1.94]) { const q = P([x, 1.76, z]); ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(q[0], q[1], 0.014 * q[2], 0, TAU); ctx.fill(); }
  poly(ctx, P, [[-2.12, 1.76, z], [-2.02, 1.72, z], [-1.96, 1.6, z], [-1.94, 1.0, z], [-2.24, 1.0, z], [-2.23, 1.6, z], [-2.18, 1.72, z]], C('coat', k));
  seg(ctx, P, [-2.09, 1.7, z], [-2.09, 1.02, z], 0.008, C('shadow', k, 0.35));
  { const q = P([-1.93, 1.71, z]); const s = q[2]; ctx.fillStyle = C('hat', k); ctx.beginPath(); ctx.ellipse(q[0], q[1], 0.11 * s, 0.03 * s, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.ellipse(q[0], q[1] - 0.01 * s, 0.07 * s, 0.065 * s, 0, Math.PI, TAU); ctx.fill(); }
  // 墙上的开关（在边柜上方）
  rbox(ctx, P, 2.86, 2.95, 1.22, 1.33, z, 0.012, C('trim', k)); box(ctx, P, 2.895, 2.915, 1.25, 1.3, z, C('trimD', k));
}

function drawBackWall(ctx, P, t, S, W, H) {
  const { k } = S; const a = P([XC, CEIL, ZB]), b = P([XC, 0, ZB]);
  // 天花板
  poly(ctx, P, [[-14, CEIL, ZB], [14, CEIL, ZB], [14, CEIL, 9], [-14, CEIL, 9]], C('ceil', k));
  const g = ctx.createLinearGradient(0, a[1], 0, b[1]); g.addColorStop(0, C('ceil', k)); g.addColorStop(0.16, C('wall', k)); g.addColorStop(0.8, C('wall', k)); g.addColorStop(1, C('wallL', k));
  box(ctx, P, XC, 14, 0, CEIL, ZB, g);
  // 细竖条墙纸
  ctx.strokeStyle = C('stripe', k, 0.5); ctx.lineWidth = 1; ctx.beginPath();
  for (let x = XC + 0.14; x < 8; x += 0.22) { const p = P([x, 0.12, ZB]); if (p[0] < -4 || p[0] > W + 4) continue; const q = P([x, CEIL - 0.1, ZB]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); } ctx.stroke();
  box(ctx, P, XC, 14, CEIL - 0.09, CEIL - 0.06, ZB, C('trimD', k, 0.55));
  // 右侧远处：通往里屋的门（暗着）
  box(ctx, P, 3.9, 4.9, 0, 2.1, ZB, C('trimD', k)); box(ctx, P, 3.98, 4.82, 0, 2.03, ZB, C('door', k)); box(ctx, P, 4.08, 4.72, 1.06, 1.9, ZB, C('doorD', k)); box(ctx, P, 4.08, 4.72, 0.14, 0.94, ZB, C('doorD', k)); { const q = P([4.06, 1.0, ZB]); ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(q[0], q[1], 0.026 * q[2], 0, TAU); ctx.fill(); }
  drawWindow(ctx, P, t, S); drawClock(ctx, P, t, S); drawFrames(ctx, P, t, S);
  box(ctx, P, XC, 3.9, 0, 0.11, ZB, C('base', k)); box(ctx, P, 4.9, 14, 0, 0.11, ZB, C('base', k));
  // —— 墙上的光 ——
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  // 关灯：窗子周围一圈冷雾光
  const wc = P([WIN.mx, 1.62, ZB]); glow(ctx, wc[0], wc[1], 2.5 * wc[2], COOL, lerp(0.26, 0.05, k), 0.9, 0.35);
  if (k > 0.01) {
    // 吊灯：整面墙的暖色主光，四角渐暗
    const pc = P([PEND.x, 1.7, ZB]); glow(ctx, pc[0], pc[1], 4.4 * pc[2], WARM, 0.24 * k, 0.72, 0.5);
    // 落地灯：灯罩上下各一片"V"形光
    const s = P([LAMP.x, LAMP.y1, ZB])[2]; const lx = P([LAMP.x, 0, LAMP.z])[0]; const yT = P([0, LAMP.y1 + 0.06, ZB])[1], yB = P([0, LAMP.y0 - 0.1, ZB])[1], yC = P([0, CEIL, ZB])[1], yF = P([0, 0.11, ZB])[1];
    let gg = ctx.createLinearGradient(0, yT, 0, yC); gg.addColorStop(0, css(WARM2, 0.34 * k)); gg.addColorStop(1, css(WARM2, 0.04 * k)); ctx.fillStyle = gg;
    ctx.beginPath(); ctx.moveTo(lx - 0.2 * s, yT); ctx.lineTo(lx + 0.2 * s, yT); ctx.lineTo(lx + 1.0 * s, yC); ctx.lineTo(lx - 1.0 * s, yC); ctx.closePath(); ctx.fill();
    gg = ctx.createLinearGradient(0, yB, 0, yF); gg.addColorStop(0, css(WARM2, 0.32 * k)); gg.addColorStop(1, css(WARM2, 0.04 * k)); ctx.fillStyle = gg;
    ctx.beginPath(); ctx.moveTo(lx - 0.28 * s, yB); ctx.lineTo(lx + 0.28 * s, yB); ctx.lineTo(lx + 1.25 * s, yF); ctx.lineTo(lx - 1.25 * s, yF); ctx.closePath(); ctx.fill();
    const lc = P([LAMP.x, 1.62, ZB]); glow(ctx, lx, lc[1], 1.9 * lc[2], WARM, 0.34 * k, 1, 0.4);
  }
  ctx.restore();
  // 墙角、天花板下的暗部
  const sh = ctx.createLinearGradient(0, a[1], 0, a[1] + (b[1] - a[1]) * 0.3); sh.addColorStop(0, C('shadow', k, lerp(0.34, 0.22, k))); sh.addColorStop(1, C('shadow', k, 0)); ctx.fillStyle = sh; ctx.fillRect(0, a[1] - 2, W, (b[1] - a[1]) * 0.3 + 2);
  const cx = a[0], cw = 0.9 * a[2]; const sc = ctx.createLinearGradient(cx, 0, cx + cw, 0); sc.addColorStop(0, C('shadow', k, 0.3)); sc.addColorStop(1, C('shadow', k, 0)); ctx.fillStyle = sc; ctx.fillRect(cx, a[1], cw, b[1] - a[1]);
}

function drawLeftWall(ctx, P, S) {
  const { k, d } = S; const z0 = DOOR.z0, z1 = DOOR.z1;
  // 转角到门洞之间的那段墙 + 门楣
  const wallG = (za, zb) => { const p = P([XW(za), 1.2, za]), q = P([XW(zb), 1.2, zb]); const g = ctx.createLinearGradient(p[0], 0, q[0], 0); g.addColorStop(0, C('wallL', k)); g.addColorStop(1, C('wall', k)); return g; };
  poly(ctx, P, [[XC, 0, ZB], [XW(z0), 0, z0], [XW(z0), CEIL, z0], [XC, CEIL, ZB]], wallG(z0, ZB));
  poly(ctx, P, [[XW(z0), DOOR.h, z0], [XW(z1), DOOR.h, z1], [XW(z1), CEIL, z1], [XW(z0), CEIL, z0]], C('wallL', k));
  poly(ctx, P, [[XC, 0, ZB], [XW(z0), 0, z0], [XW(z0), 0.11, z0], [XC, 0.11, ZB]], C('base', k));
  // 敞开的门扇：贴在这段墙上
  const dz0 = z0 - 0.06, dz1 = z0 - 0.92, off = 0.02; const dx = (z) => XW(z) + off;
  poly(ctx, P, [[dx(dz0), 0.02, dz0], [dx(dz1), 0.02, dz1], [dx(dz1), 2.0, dz1], [dx(dz0), 2.0, dz0]], C('door', k));
  for (const [ya, yb] of [[0.16, 0.92], [1.06, 1.86]]) poly(ctx, P, [[dx(dz0 - 0.12), ya, dz0 - 0.12], [dx(dz1 + 0.12), ya, dz1 + 0.12], [dx(dz1 + 0.12), yb, dz1 + 0.12], [dx(dz0 - 0.12), yb, dz0 - 0.12]], C('doorD', k));
  { const q = P([dx(dz1 + 0.07), 1.0, dz1 + 0.07]); ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(q[0], q[1], 0.028 * q[2], 0, TAU); ctx.fill(); }
  // 门套（靠里一侧的竖框 + 门楣下沿）；玄关亮灯时门套内沿被染暖
  const tr = css(mix3(PAL.trim[0], PAL.trim[1], k).map((v, i) => lerp(v, [255, 214, 150][i], d * 0.6)));
  poly(ctx, P, [[XW(z0), 0, z0], [XW(z0 - 0.09), 0, z0 - 0.09], [XW(z0 - 0.09), DOOR.h + 0.09, z0 - 0.09], [XW(z0), DOOR.h + 0.09, z0]], tr);
  poly(ctx, P, [[XW(z0 - 0.09), DOOR.h, z0 - 0.09], [XW(z1 + 0.09), DOOR.h, z1 + 0.09], [XW(z1 + 0.09), DOOR.h + 0.09, z1 + 0.09], [XW(z0 - 0.09), DOOR.h + 0.09, z0 - 0.09]], tr);
  // 墙厚
  poly(ctx, P, [[XW(z0), 0, z0], [XW(z0) - 0.14, 0, z0 + 0.02], [XW(z0) - 0.14, DOOR.h, z0 + 0.02], [XW(z0), DOOR.h, z0]], C('trimD', k));
}

// ============ 与演员按深度穿插的物件 ============
function drawSofa(ctx, P, S) {
  const { k } = S; const s = SOFA, aw = s.armW; const mid = (s.x0 + s.x1) / 2; const zArm = s.zf + 0.03;
  poly(ctx, P, [[s.x0 - 0.05, 0, s.zb + 0.1], [s.x1 + 0.12, 0, s.zb + 0.1], [s.x1 + 0.2, 0, s.zf + 0.2], [s.x0 + 0.0, 0, s.zf + 0.2]], C('shadow', k, 0.3));
  box(ctx, P, s.x0 + 0.04, s.x1 - 0.04, 0, 0.16, s.zf - 0.06, C('shadow', k, 0.88));
  for (const x of [s.x0 + 0.1, s.x1 - 0.1]) box(ctx, P, x - 0.035, x + 0.035, 0, 0.14, s.zf - 0.02, C('wood', k));
  // 侧面（镜头在哪一边就露出哪一边）
  if (P.pos[0] < s.x0) poly(ctx, P, [[s.x0, 0.1, s.zb + 0.08], [s.x0, 0.1, zArm], [s.x0, s.armH, zArm], [s.x0, s.armH, s.zb + 0.2], [s.x0, s.backH, s.zb + 0.08]], C('sofaD', k));
  if (P.pos[0] > s.x1) poly(ctx, P, [[s.x1, 0.1, s.zb + 0.08], [s.x1, 0.1, zArm], [s.x1, s.armH, zArm], [s.x1, s.armH, s.zb + 0.2], [s.x1, s.backH, s.zb + 0.08]], C('sofaD', k));
  // 靠背
  rbox(ctx, P, s.x0 + 0.02, s.x1 - 0.02, 0.12, s.backH, s.zb + 0.08, 0.1, C('sofaD', k));
  // 靠背垫
  for (const [a, b] of [[s.x0 + aw + 0.005, mid - 0.012], [mid + 0.012, s.x1 - aw - 0.005]]) rbox(ctx, P, a, b, s.seatH - 0.04, s.backH - 0.05, s.zb + 0.26, 0.075, vgrad(ctx, P, s.seatH, s.backH, s.zb + 0.26, C('sofa', k), C('sofaHi', k)));
  // 坐垫：顶面 + 正面
  poly(ctx, P, [[s.x0 + aw, s.seatH, s.zb + 0.3], [s.x1 - aw, s.seatH, s.zb + 0.3], [s.x1 - aw, s.seatH, s.zf], [s.x0 + aw, s.seatH, s.zf]], C('sofaHi', k));
  rbox(ctx, P, s.x0 + aw - 0.01, s.x1 - aw + 0.01, 0.13, s.seatH, s.zf, 0.035, vgrad(ctx, P, 0.13, s.seatH, s.zf, C('sofaD', k), C('sofaSeat', k)));
  seg(ctx, P, [mid, 0.16, s.zf], [mid, s.seatH, s.zf], 0.008, C('sofaD', k, 0.8)); seg(ctx, P, [mid, s.seatH, s.zf], [mid, s.seatH, s.zb + 0.3], 0.008, C('sofaD', k, 0.6));
  seg(ctx, P, [s.x0 + aw, s.seatH - 0.035, s.zf], [s.x1 - aw, s.seatH - 0.035, s.zf], 0.006, C('sofaD', k, 0.55));
  // 扶手：顶面 + 正面
  for (const [xa, xb] of [[s.x0, s.x0 + aw], [s.x1 - aw, s.x1]]) {
    poly(ctx, P, [[xa + 0.01, s.armH, s.zb + 0.12], [xb - 0.01, s.armH, s.zb + 0.12], [xb, s.armH, zArm], [xa, s.armH, zArm]], C('sofaHi', k));
    rbox(ctx, P, xa, xb, 0.1, s.armH, zArm, 0.055, vgrad(ctx, P, 0.1, s.armH, zArm, C('sofaD', k), C('sofa', k)));
  }
  // 抱枕
  const pil = (x, y, sz, rot, c0, c1) => { const q = P([x, y, s.zf - 0.16]); const u = sz * q[2]; ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(rot); rr(ctx, -u / 2, -u / 2, u, u, u * 0.22); ctx.fillStyle = C(c0, k); ctx.fill(); rr(ctx, -u * 0.3, -u * 0.3, u * 0.6, u * 0.6, u * 0.12); ctx.strokeStyle = C(c1, k); ctx.lineWidth = Math.max(1, u * 0.035); ctx.stroke(); ctx.restore(); };
  pil(s.x0 + aw + 0.17, s.seatH + 0.18, 0.36, -0.2, 'pilA', 'pilAD'); pil(s.x1 - aw - 0.15, s.seatH + 0.165, 0.33, 0.16, 'pilB', 'pilBD');
  // 轮廓光：关灯时月光从左后方勾出靠背和左扶手的上沿；开灯时顶光在靠背上沿留一道暖边
  const rim = css(mix3('#a9c0ff', '#ffe2b0', k), lerp(0.4, 0.3, k));
  seg(ctx, P, [s.x0 + 0.1, s.backH - 0.006, s.zb + 0.08], [s.x1 - 0.1, s.backH - 0.006, s.zb + 0.08], 0.013, rim);
  seg(ctx, P, [s.x0 + 0.03, s.armH - 0.006, zArm], [s.x0 + aw - 0.03, s.armH - 0.006, zArm], 0.012, rim); seg(ctx, P, [s.x1 - aw + 0.03, s.armH - 0.006, zArm], [s.x1 - 0.03, s.armH - 0.006, zArm], 0.012, css(mix3('#a9c0ff', '#ffe2b0', k), lerp(0.2, 0.42, k)));
}

function drawTable(ctx, P, S) {
  const { k } = S; const T = TABLE; const th = 0.045;
  poly(ctx, P, [[T.x0 + 0.02, 0, T.z0 + 0.04], [T.x1 + 0.1, 0, T.z0 + 0.04], [T.x1 + 0.16, 0, T.z1 + 0.14], [T.x0 + 0.06, 0, T.z1 + 0.14]], C('shadow', k, 0.3));
  const leg = (x, z, dx, c) => poly(ctx, P, [[x - 0.028, T.h - th, z], [x + 0.028, T.h - th, z], [x + dx + 0.018, 0, z], [x + dx - 0.018, 0, z]], c);
  leg(T.x0 + 0.12, T.z0 + 0.06, -0.05, C('wood', k)); leg(T.x1 - 0.12, T.z0 + 0.06, 0.05, C('wood', k));
  box(ctx, P, T.x0 + 0.1, T.x1 - 0.1, T.h - th - 0.05, T.h - th, T.z1 - 0.05, C('wood', k));
  leg(T.x0 + 0.12, T.z1 - 0.05, -0.05, C('woodM', k)); leg(T.x1 - 0.12, T.z1 - 0.05, 0.05, C('woodM', k));
  poly(ctx, P, [[T.x0, T.h, T.z0], [T.x1, T.h, T.z0], [T.x1, T.h, T.z1], [T.x0, T.h, T.z1]], C('woodTop', k));
  rbox(ctx, P, T.x0, T.x1, T.h - th, T.h, T.z1, 0.012, C('woodHi', k));
  seg(ctx, P, [T.x0 + 0.02, T.h - 0.004, T.z1], [T.x1 - 0.02, T.h - 0.004, T.z1], 0.007, css(mix3('#9fb6ff', '#ffe6b8', k), lerp(0.4, 0.55, k)));
}

function drawCabinet(ctx, P, S) {
  const { k } = S; const B = CAB;
  poly(ctx, P, [[B.x0 - 0.04, 0, B.z0 + 0.1], [B.x1 + 0.1, 0, B.z0 + 0.1], [B.x1 + 0.16, 0, B.z1 + 0.14], [B.x0, 0, B.z1 + 0.14]], C('shadow', k, 0.3));
  for (const x of [B.x0 + 0.07, B.x1 - 0.07]) poly(ctx, P, [[x - 0.025, 0.1, B.z1 - 0.03], [x + 0.025, 0.1, B.z1 - 0.03], [x + 0.015, 0, B.z1 - 0.03], [x - 0.015, 0, B.z1 - 0.03]], C('wood', k));
  if (P.pos[0] < B.x0) poly(ctx, P, [[B.x0, 0.1, B.z0], [B.x0, 0.1, B.z1], [B.x0, B.h, B.z1], [B.x0, B.h, B.z0]], C('wood', k));
  poly(ctx, P, [[B.x0, B.h, B.z0], [B.x1, B.h, B.z0], [B.x1, B.h, B.z1], [B.x0, B.h, B.z1]], C('woodTop', k));
  box(ctx, P, B.x0, B.x1, 0.1, B.h, B.z1, vgrad(ctx, P, 0.1, B.h, B.z1, C('woodM', k), C('woodHi', k)));
  box(ctx, P, B.x0, B.x1, B.h - 0.035, B.h, B.z1, C('woodHi', k));
  // 一只抽屉 + 两扇门
  const m = (B.x0 + B.x1) / 2; ctx.strokeStyle = C('wood', k, 0.75); ctx.lineWidth = 1.2;
  for (const [x0, x1, y0, y1] of [[B.x0 + 0.04, B.x1 - 0.04, B.h - 0.2, B.h - 0.06], [B.x0 + 0.04, m - 0.012, 0.14, B.h - 0.23], [m + 0.012, B.x1 - 0.04, 0.14, B.h - 0.23]]) { const a = P([x0, y1, B.z1]), b = P([x1, y0, B.z1]); ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); }
  for (const [x, y] of [[m, B.h - 0.13], [m - 0.06, 0.36], [m + 0.06, 0.36]]) { const q = P([x, y, B.z1]); ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(q[0], q[1], 0.014 * q[2], 0, TAU); ctx.fill(); }
  // 柜面靠里：一个小相框
  { const x = B.x1 - 0.17, z = B.z0 + 0.1; poly(ctx, P, [[x - 0.085, B.h, z], [x + 0.085, B.h, z], [x + 0.085, B.h + 0.22, z - 0.03], [x - 0.085, B.h + 0.22, z - 0.03]], C('wood', k)); poly(ctx, P, [[x - 0.06, B.h + 0.03, z], [x + 0.06, B.h + 0.03, z], [x + 0.06, B.h + 0.19, z - 0.03], [x - 0.06, B.h + 0.19, z - 0.03]], C('picA', k)); }
  seg(ctx, P, [B.x0 + 0.02, B.h - 0.004, B.z1], [B.x1 - 0.02, B.h - 0.004, B.z1], 0.007, css(mix3('#9fb6ff', '#ffe6b8', k), lerp(0.3, 0.5, k)));
}

function shadePath(ctx, c, s) { // 落地灯灯罩（屏幕坐标；c 是灯罩底边中心）
  const h = (LAMP.y1 - LAMP.y0) * s; ctx.beginPath(); ctx.moveTo(c[0] - 0.24 * s, c[1]); ctx.lineTo(c[0] + 0.24 * s, c[1]); ctx.lineTo(c[0] + 0.15 * s, c[1] - h); ctx.lineTo(c[0] - 0.15 * s, c[1] - h); ctx.closePath();
}
function drawLamp(ctx, P, S) {
  const { k } = S; const L = LAMP; const b = P([L.x, 0, L.z]), s = b[2];
  ctx.fillStyle = C('shadow', k, 0.3); ctx.beginPath(); ctx.ellipse(b[0] + 0.03 * s, b[1], 0.22 * s, 0.05 * s, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = C('metal', k); ctx.beginPath(); ctx.ellipse(b[0], b[1] - 0.012 * s, 0.15 * s, 0.035 * s, 0, 0, TAU); ctx.fill();
  box(ctx, P, L.x - 0.016, L.x + 0.016, 0.01, L.y0 + 0.06, L.z, C('metal', k));
  const c = P([L.x, L.y0, L.z]); const h = (L.y1 - L.y0) * s;
  shadePath(ctx, c, s); const g = ctx.createLinearGradient(c[0] - 0.24 * s, 0, c[0] + 0.24 * s, 0);
  const e = C('shadeOff', k), m = C('shadeOn', k); g.addColorStop(0, e); g.addColorStop(0.5, m); g.addColorStop(1, e); ctx.fillStyle = g; ctx.fill();
  if (k > 0.01) { ctx.save(); shadePath(ctx, c, s); ctx.clip(); ctx.globalCompositeOperation = 'screen'; glow(ctx, c[0], c[1] - h * 0.4, 0.26 * s, [255, 236, 180], 0.55 * k, 1, 0.5); ctx.restore(); }
  ctx.strokeStyle = C('metal', k, 0.6); ctx.lineWidth = Math.max(1, 0.012 * s); ctx.beginPath(); ctx.moveTo(c[0] - 0.24 * s, c[1]); ctx.lineTo(c[0] + 0.24 * s, c[1]); ctx.moveTo(c[0] - 0.15 * s, c[1] - h); ctx.lineTo(c[0] + 0.15 * s, c[1] - h); ctx.stroke();
  // 拉线开关
  ctx.strokeStyle = C('brass', k, 0.9); ctx.lineWidth = Math.max(0.8, 0.006 * s); ctx.beginPath(); ctx.moveTo(c[0] - 0.09 * s, c[1]); ctx.lineTo(c[0] - 0.09 * s, c[1] + 0.2 * s); ctx.stroke();
  ctx.fillStyle = C('brass', k); ctx.beginPath(); ctx.arc(c[0] - 0.09 * s, c[1] + 0.21 * s, 0.015 * s, 0, TAU); ctx.fill();
  // 关灯时月光给灯罩左沿镶一道边
  ctx.strokeStyle = css([170, 195, 255], 0.5 * (1 - k)); ctx.lineWidth = Math.max(1, 0.012 * s); ctx.beginPath(); ctx.moveTo(c[0] - 0.24 * s, c[1]); ctx.lineTo(c[0] - 0.15 * s, c[1] - h); ctx.stroke();
}
function drawPendant(ctx, P, S) {
  const { k } = S; const D = PEND; const c = P([D.x, D.y0, D.z]), s = c[2]; const top = P([D.x, CEIL + 0.4, D.z]); const r = D.r * s, h = (D.y1 - D.y0) * s;
  ctx.strokeStyle = C('metal', k); ctx.lineWidth = Math.max(1, 0.012 * s); ctx.beginPath(); ctx.moveTo(c[0], c[1] - h); ctx.lineTo(top[0], top[1]); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(c[0] - r, c[1]); ctx.bezierCurveTo(c[0] - r * 0.95, c[1] - h * 0.9, c[0] - r * 0.35, c[1] - h * 1.05, c[0] - r * 0.14, c[1] - h * 1.1); ctx.lineTo(c[0] + r * 0.14, c[1] - h * 1.1); ctx.bezierCurveTo(c[0] + r * 0.35, c[1] - h * 1.05, c[0] + r * 0.95, c[1] - h * 0.9, c[0] + r, c[1]); ctx.closePath();
  const g = ctx.createLinearGradient(0, c[1] - h * 1.1, 0, c[1]); g.addColorStop(0, css(mix3('#232b5c', '#c9914a', k))); g.addColorStop(1, css(mix3('#2c356a', '#ffdf9e', k))); ctx.fillStyle = g; ctx.fill();
  ctx.fillStyle = css(mix3('#1b2250', '#fff6da', k)); ctx.beginPath(); ctx.ellipse(c[0], c[1], r, r * 0.13, 0, 0, TAU); ctx.fill();
  ctx.strokeStyle = css([170, 195, 255], 0.45 * (1 - k)); ctx.lineWidth = Math.max(1, 0.01 * s); ctx.beginPath(); ctx.moveTo(c[0] - r, c[1]); ctx.bezierCurveTo(c[0] - r * 0.95, c[1] - h * 0.9, c[0] - r * 0.35, c[1] - h * 1.05, c[0] - r * 0.14, c[1] - h * 1.1); ctx.stroke();
}

// ============ 前景 ============
function drawPlant(ctx, P, t, S) {
  const { k } = S; const b = P([PLANT.x, 0, PLANT.z]), s = b[2];
  ctx.fillStyle = C('shadow', k, 0.32); ctx.beginPath(); ctx.ellipse(b[0] + 0.04 * s, b[1], 0.3 * s, 0.07 * s, 0, 0, TAU); ctx.fill();
  const ph = 0.34 * s; const top = b[1] - ph;
  // 茎和叶（宽大的叶片，琴叶榕 / 橡皮树那一类）
  const leaves = [[-1.25, 0.5, 0.2], [-0.82, 0.74, 0.25], [-0.42, 0.96, 0.27], [0.02, 1.08, 0.26], [0.42, 0.92, 0.27], [0.84, 0.72, 0.25], [1.22, 0.5, 0.21], [-0.62, 0.48, 0.2], [0.2, 0.6, 0.22], [0.66, 0.44, 0.19], [-0.2, 0.78, 0.22]];
  leaves.forEach(([an, len, sz], i) => {
    const a = an + 0.035 * Math.sin(t * 0.55 + i * 1.7) + 0.02 * fbm1(t * 0.25, i); const L = len * s * 0.82; const tx = b[0] + Math.sin(a) * L, ty = top - Math.cos(a) * L * 0.92;
    ctx.strokeStyle = C('leafD', k); ctx.lineWidth = Math.max(1, 0.018 * s); ctx.beginPath(); ctx.moveTo(b[0], top + 0.02 * s); ctx.quadraticCurveTo(b[0] + Math.sin(a) * L * 0.35, top - L * 0.6, tx, ty); ctx.stroke();
    const rot = a * 0.9 + (i % 2 ? 0.25 : -0.2); const u = sz * s; ctx.save(); ctx.translate(tx, ty); ctx.rotate(rot);
    ctx.beginPath(); ctx.moveTo(0, u * 0.3); ctx.bezierCurveTo(u * 0.62, u * 0.12, u * 0.52, -u * 0.72, 0, -u); ctx.bezierCurveTo(-u * 0.52, -u * 0.72, -u * 0.62, u * 0.12, 0, u * 0.3); ctx.closePath();
    ctx.fillStyle = i % 3 === 0 ? C('leafD', k) : i % 3 === 1 ? C('leaf', k) : C('leafHi', k); ctx.fill();
    ctx.strokeStyle = C('leafD', k, 0.7); ctx.lineWidth = Math.max(0.8, 0.008 * s); ctx.beginPath(); ctx.moveTo(0, u * 0.25); ctx.lineTo(0, -u * 0.9); ctx.stroke(); ctx.restore();
  });
  // 花盆
  ctx.beginPath(); ctx.moveTo(b[0] - 0.19 * s, top); ctx.lineTo(b[0] + 0.19 * s, top); ctx.lineTo(b[0] + 0.14 * s, b[1]); ctx.lineTo(b[0] - 0.14 * s, b[1]); ctx.closePath();
  const g = ctx.createLinearGradient(b[0] - 0.19 * s, 0, b[0] + 0.19 * s, 0); g.addColorStop(0, C('potD', k)); g.addColorStop(0.55, C('pot', k)); g.addColorStop(1, C('potD', k)); ctx.fillStyle = g; ctx.fill();
  rr(ctx, b[0] - 0.21 * s, top - 0.02 * s, 0.42 * s, 0.07 * s, 0.02 * s); ctx.fillStyle = C('pot', k); ctx.fill();
}

function drawFrontWall(ctx, P, S, W, H) { // 门洞靠观众一侧的那段墙：永远在最前面，从门外走进来的人会先被它挡住
  const { k, d } = S; const z1 = DOOR.z1, zE = 7.5;
  { const p = P([XW(z1), 1.2, z1]), q = P([XW(z1 + 2.2), 1.2, z1 + 2.2]); const g = ctx.createLinearGradient(p[0], 0, Math.min(q[0], p[0] - 1), 0); g.addColorStop(0, C('wallF', k)); g.addColorStop(1, C('wallFD', k));
    poly(ctx, P, [[XW(z1), -0.2, z1], [XW(zE), -0.2, zE], [XW(zE), CEIL + 1.5, zE], [XW(z1), CEIL + 1.5, z1]], g);
    ctx.strokeStyle = C('stripe', k, 0.16); ctx.lineWidth = 1; ctx.beginPath(); for (let z = z1 + 0.3; z < 3.2; z += 0.3) { const a = P([XW(z), 0.12, z]), b = P([XW(z), CEIL, z]); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); } ctx.stroke(); }
  poly(ctx, P, [[XW(z1), 0, z1], [XW(zE), 0, zE], [XW(zE), 0.11, zE], [XW(z1), 0.11, z1]], C('base', k, 0.7));
  const tr = css(mix3(PAL.trimD[0], PAL.trimD[1], k).map((v, i) => lerp(v, [255, 206, 140][i], d * 0.7)));
  poly(ctx, P, [[XW(z1), 0, z1], [XW(z1 + 0.09), 0, z1 + 0.09], [XW(z1 + 0.09), DOOR.h + 0.09, z1 + 0.09], [XW(z1), DOOR.h + 0.09, z1]], tr);
}

function drawAtmos(ctx, P, t, S, W, H) {
  const { k, d } = S;
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  // 月光里的浮尘
  const da = lerp(0.5, 0.0, k);
  if (da > 0.01) for (let i = 0; i < 34; i++) {
    const h1 = hash(i * 3.17), h2 = hash(i * 7.31), h3 = hash(i * 1.73), h4 = hash(i * 9.9);
    const wx = lerp(WIN.x0, WIN.x1, h1), wy = lerp(WIN.y0, WIN.y1, h2); const u = ((h3 + t * 0.012 * (0.5 + h4)) % 1 + 1) % 1; const e = moonHit(wx, wy);
    const x = lerp(wx, e[0], u) + 0.05 * Math.sin(t * (0.3 + h4 * 0.4) + i), y = lerp(wy, 0, u) + 0.04 * Math.sin(t * (0.25 + h3 * 0.3) + i * 2.1), z = lerp(ZB, e[2], u);
    const q = P([x, y, z]); if (q[0] < -5 || q[0] > W + 5 || q[1] < -5 || q[1] > H + 5) continue;
    ctx.fillStyle = css([200, 216, 255], da * (0.35 + 0.65 * h4) * Math.sin(u * Math.PI)); ctx.beginPath(); ctx.arc(q[0], q[1], Math.max(0.7, (0.006 + 0.006 * h3) * q[2]), 0, TAU); ctx.fill(); }
  // 灯的光晕
  if (k > 0.01) {
    const lc = P([LAMP.x, (LAMP.y0 + LAMP.y1) / 2, LAMP.z]); glow(ctx, lc[0], lc[1], 1.15 * lc[2], WARM2, 0.5 * k, 1, 0.22);
    const pc = P([PEND.x, PEND.y0, PEND.z]); glow(ctx, pc[0], pc[1] + 0.05 * pc[2], 1.5 * pc[2], WARM2, 0.46 * k, 0.8, 0.22);
    // 吊灯下的一锥光
    const fl = P([PEND.x, 0.45, PEND.z]); const g = ctx.createLinearGradient(0, pc[1], 0, fl[1]); g.addColorStop(0, css(WARM2, 0.13 * k)); g.addColorStop(1, css(WARM2, 0)); ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(pc[0] - 0.28 * pc[2], pc[1]); ctx.lineTo(pc[0] + 0.28 * pc[2], pc[1]); ctx.lineTo(fl[0] + 1.25 * fl[2], fl[1]); ctx.lineTo(fl[0] - 1.25 * fl[2], fl[1]); ctx.closePath(); ctx.fill();
  }
  // 玄关灯：门洞口的一团暖晕
  if (d > 0.01) { const dc = P([XW(-0.4) - 0.2, 1.25, -0.4]); glow(ctx, dc[0], dc[1], 1.7 * dc[2], WARM, 0.34 * d, 1.25, 0.35); }
  ctx.restore();
  // 整体调子：关灯时上暗下沉的冷调，开灯时只在四周压一点暖棕
  const g = ctx.createLinearGradient(0, 0, 0, H); const top = mix3('#060a2a', '#2a1408', k);
  g.addColorStop(0, css(top, lerp(0.32, 0.14, k))); g.addColorStop(0.45, css(top, 0)); g.addColorStop(1, css(top, lerp(0.38, 0.2, k))); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// 月光的光柱（很淡，画在远景层上：只落在墙和地面上，不盖住人）
function drawShaft(ctx, P, S) {
  const a = lerp(0.085, 0.012, S.k); const w = WIN;
  const p0 = P([w.mx, w.y1, ZB]), p1 = P(moonHit(w.mx, w.y0)); const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]); g.addColorStop(0, css(COOL, a * 1.5)); g.addColorStop(1, css(COOL, a * 0.4));
  ctx.save(); ctx.globalCompositeOperation = 'screen';
  poly(ctx, P, [[w.x0, w.y1, ZB], [w.x1, w.y1, ZB], [w.x1, w.y0, ZB], moonHit(w.x1, w.y0), moonHit(w.x1, w.y1), moonHit(w.x0, w.y1), moonHit(w.x0, w.y0), [w.x0, w.y0, ZB]], g);
  ctx.restore();
}

const mixHex = (a, b, k) => { const c = mix3(a, b, k); return '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join(''); };

export default {
  id: 'living_room', name: '夜里的小客厅',
  desc: '普通人家的小客厅，夜。左侧是入户门（从 off_left 经 door 进来），后墙一扇带窗帘的窗、挂钟和相框；中间偏右一张面向观众的两人沙发，前面是矮茶几，右边是边柜和落地灯。灯光：剧本顶层 "light": 0 表示关着灯开场（月光冷蓝 + 门缝一线暖光），{"light": 1, "dur": 0.15} 开灯。躲到沙发后面：走到 behind_sofa 再做 duck；台面有 table / cabinet / sofa。',
  lightDesc: 'env.lightK 即室内灯亮度：0 = 关灯（冷蓝月光从窗来，演员是带冷色轮廓的剪影但脸可读），1 = 开灯（吊灯 + 落地灯的暖黄光）。剧本顶层 "light": 0 设初值；用 {"light": 0|1, "dur": 0.15} 开关灯。',
  cold: false, ground: 'floor', groundColor: '#6f4a34',
  bounds: { x0: -2.75, x1: 3.15, z0: -1.7, z1: 1.0 },
  marks: {
    center: [-0.3, -0.05], left: [-1.35, -0.1], right: [1.95, 0.74], far_left: [-2.2, 0.2], far_right: [2.95, 0.45],
    off_left: [-4.0, -0.4], off_right: [5.0, 0.4], front: [0.2, 0.86], back: [-0.35, -1.5],
    door: [-2.1, -0.4], window: [-0.78, -1.4],
    sofa: [1.125, -0.27], sofa_left: [0.77, -0.27], sofa_right: [1.48, -0.27],
    behind_sofa: [1.0, -1.45], around_sofa: [-0.08, -1.12],
    table: [0.38, 0.34], table_right: [1.82, 0.34], table_front: [1.1, 0.95],
    cabinet: [2.14, -0.2], lamp: [2.74, -0.18],
  },
  // 注意：座位点里故意没有叫 "sofa" 的点——这样 {"act":"sit","on":"sofa"} 会自动挑离自己最近的空位（两个人不会叠坐在同一处）。
  seats: { sofa: { spots: { sofa_left: [0.77, -0.27], sofa_right: [1.48, -0.27] }, face: 0, h: 0.485, depth: 0.3 } },
  surfaces: {
    table: { y: TABLE.h, pos: [1.0, 0.32] }, cabinet: { y: CAB.h, pos: [2.56, -0.6] }, sofa: { y: SOFA.seatH, pos: [1.125, -0.58] }, ground: { y: 0 },
  },
  looks: {
    window: [WIN.mx, 1.6, ZB], door: [XW(-0.4), 1.5, -0.4], clock: [CLOCK.x, CLOCK.y, ZB], lamp: [LAMP.x, 1.6, LAMP.z], ceiling: [PEND.x, 2.5, PEND.z], table: [1.0, 0.46, 0.32],
    sofa: [1.125, 0.8, -0.7], behind_sofa: [1.0, 0.9, -1.4], cabinet: [2.56, 0.8, -0.6], moon: [-1.28, 1.96, -7], far_left: [-12, 1.0, 0.2], far_right: [12, 1.0, 0.2],
  },
  cues: {
    door_light: '玄关灯亮：左侧门洞里亮起来，一片暖光洒进客厅地板（约 0.3 秒亮起并保持）',
    door_dark: '玄关灯灭（约 0.4 秒；之后可再次 door_light）',
    clock: '挂钟整点报时（默认九点，剧本 env.clockHour 可改）：分针跳到 12，响三声，钟身轻颤、两侧荡出声波纹（约 4.5 秒）',
  },
  portals: { front_door: { pos: [-4.0, -0.4], fade: 0.5, desc: '入户门（出门去玄关）' } },
  dof: 1, vignette: 0.55, wide: { x: 0.25, y: 0.9, w: 6.3 },
  // 走位规划会自己给障碍物留 0.2 m 的身位，所以这里按家具的实际占地写
  obstacles: [
    { x0: SOFA.x0, x1: SOFA.x1, z0: SOFA.zb, z1: SOFA.zf + 0.02 },          // 沙发
    { x0: CAB.x0, x1: CAB.x1, z0: CAB.z0, z1: CAB.z1 },                     // 边柜
    { x0: LAMP.x - 0.15, x1: LAMP.x + 0.15, z0: LAMP.z - 0.15, z1: LAMP.z + 0.15 }, // 落地灯
    { x0: TABLE.x0, x1: TABLE.x1, z0: TABLE.z0, z1: TABLE.z1 },             // 茶几
    { x0: -3.8, x1: -2.4, z0: -1.95, z1: -1.12 },                           // 左后墙角 / 敞开的门扇
  ],
  lighting(t, env) {
    const { k, d } = state(env);
    const keys = [
      // 月光：从窗户方向来的冷色光。关灯时是主光，开灯后退成一点冷色轮廓
      { pos: [WIN.mx, 1.9, ZB + 0.15], color: '#9fb6ff', rim: '#d2deff', radius: 5.4, strength: lerp(0.66, 0.12, k) },
    ];
    if (k > 0.01) {
      keys.push({ pos: [PEND.x, 2.15, PEND.z], color: '#ffd8a0', rim: '#fff0d0', radius: 5.0, strength: k });
      keys.push({ pos: [LAMP.x - 0.1, 1.65, LAMP.z + 0.1], color: '#ffc27c', rim: '#ffe3b4', radius: 2.3, strength: 0.8 * k });
    }
    const dl = Math.max(d, 0.14 * (1 - k)); // 门缝漏进来的一点暖光 / 玄关灯
    keys.push({ pos: [XW(-0.4) - 0.25, 1.5, -0.4], color: '#ffbe78', rim: '#ffd9a8', radius: lerp(2.0, 3.3, d), strength: 0.95 * dl });
    return {
      amb: [mixHex('#96a5ea', '#fff3dc', k), mixHex('#5d6bb8', '#f0d3b0', k), mixHex('#384282', '#c0907e', k)],
      ambA: [lerp(0.86, 0.52, k), lerp(0.6, 0.32, k)],
      keys,
      fill: { color: mixHex('#5f76c8', '#a3b4ea', k), alpha: lerp(0.3, 0.3, k), dir: [lerp(-0.8, 0.8, k), 0.4] },
      shadow: { color: mixHex('#060920', '#2a1610', k), alpha: lerp(0.4, 0.3, k) },
    };
  },
  drawFar(ctx, P, t, env) {
    const { W, H } = env; const S = state(env);
    ctx.fillStyle = C('void', S.k); ctx.fillRect(0, 0, W, H);
    drawHall(ctx, P, S);
    drawFloor(ctx, P, t, S, W, H);
    drawBackWall(ctx, P, t, S, W, H);
    drawShaft(ctx, P, S);
    drawLeftWall(ctx, P, S);
  },
  pieces(P, t, env) {
    const S = state(env);
    return [
      { z: SOFA.zb + 0.1, draw: (ctx) => drawSofa(ctx, P, S) },
      { z: CAB.z0, draw: (ctx) => drawCabinet(ctx, P, S) },
      { z: LAMP.z, draw: (ctx) => drawLamp(ctx, P, S) },
      { z: TABLE.z0, draw: (ctx) => drawTable(ctx, P, S) },
      { z: PEND.z, draw: (ctx) => drawPendant(ctx, P, S) },
    ];
  },
  drawFront(ctx, P, t, env) {
    const { W, H } = env; const S = state(env);
    drawFrontWall(ctx, P, S, W, H);
    drawPlant(ctx, P, t, S);
    drawAtmos(ctx, P, t, S, W, H);
  },
};
