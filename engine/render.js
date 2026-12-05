// 通用舞台合成器：相机 → 布景远景(可虚化) → 中景 → 按深度穿插的布景件/道具/演员(受光、纸纹、投影) → 前景与后期。
// 画面是 (演出数据, t) 的纯函数；布景通过 set 对象注入，本文件不认识任何具体布景。
import { clamp, lerp, hash, rgba, TAU, DEG } from './math.js';
import { drawPuppet } from './draw.js';

export const W = 1280, H = 720;

// 带俯角的透视相机。cam: {x,y,z 注视点, w 注视点处可见宽度(米), dist, pitch}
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

// ---------- 离屏层 ----------
let _scale = 1; const _layers = {};
export function setResolution(scale) { for (const k in _layers) delete _layers[k]; _scale = scale; }
function layer(name, k = 1) {
  const key = name + '@' + k;
  if (!_layers[key]) { const c = new OffscreenCanvas(Math.ceil(W * _scale * k), Math.ceil(H * _scale * k)); _layers[key] = [c, c.getContext('2d')]; }
  const [c, x] = _layers[key]; x.setTransform(_scale * k, 0, 0, _scale * k, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none';
  return [c, x];
}
let _noise = null, _paper = null;
function noiseCanvas(size = 256, seed = 1, alphaK = 1) {
  const c = new OffscreenCanvas(size, size); const x = c.getContext('2d'); const im = x.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const v = hash(i * 1.37 + seed * 91.7); const b = v > 0.5 ? 255 : 0; im.data[i * 4] = b; im.data[i * 4 + 1] = b; im.data[i * 4 + 2] = b; im.data[i * 4 + 3] = Math.abs(v - 0.5) * 2 * 255 * alphaK; }
  x.putImageData(im, 0, 0); return c;
}

// ---------- 受光 ----------
// 布景给出 lighting：{ amb:[迎光,中间,背光] 乘色, ambA:[暗处,亮处] 乘色强度, keys:[{pos,color,rim,radius,strength}], fill:{color,alpha}, shadow:{color,alpha} }
function lightAt(L, P, world, mid) {
  let best = null, bw = 0, dx = 0, dy = 0, sum = 0;
  for (const k of L.keys || []) {
    const d = Math.hypot(world[0] - k.pos[0], world[2] - k.pos[2]);
    const w = clamp((k.reach ?? 1.25) - d / k.radius) * (k.strength ?? 1);
    if (w <= 0.001) continue;
    const q = P(k.pos); let vx = q[0] - mid[0], vy = q[1] - mid[1]; const l = Math.hypot(vx, vy) || 1;
    dx += (vx / l) * w; dy += (vy / l) * w; sum += w;
    if (w > bw) { bw = w; best = k; }
  }
  const l = Math.hypot(dx, dy);
  if (l < 1e-4) { dx = 0.5; dy = -0.86; } else { dx /= l; dy /= l; }
  return { lit: clamp(Math.max(bw, sum * 0.75)), dx, dy, key: best };
}

function actorRect(P, a) {
  const sk = a.st.sk; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; let s = 1;
  const eat = (w, r) => { const q = P(w); s = q[2]; const rr = r * q[2]; if (q[0] - rr < x0) x0 = q[0] - rr; if (q[0] + rr > x1) x1 = q[0] + rr; if (q[1] - rr < y0) y0 = q[1] - rr; if (q[1] + rr > y1) y1 = q[1] + rr; };
  const b = a.A.body; const pad = (a.extra && a.extra.pad) || 0;
  eat(sk.head, b.headR * 1.75 + pad); eat(sk.pelvis, 0.42 * b.scale + pad); eat(sk.chest, 0.36 * b.scale + pad);
  for (const arm of [sk.armL, sk.armR]) { eat(arm.el, 0.12 + pad); eat(arm.wr, 0.2 + pad); }
  for (const leg of [sk.legL, sk.legR]) { eat(leg.kn, 0.12); eat(leg.an, 0.22); }
  x0 = Math.max(0, Math.floor(x0 - 6)); y0 = Math.max(0, Math.floor(y0 - 6)); x1 = Math.min(W, Math.ceil(x1 + 6)); y1 = Math.min(H, Math.ceil(y1 + 6));
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

function drawActorLit(ctx, P, a, t, L) {
  const R = actorRect(P, a); if (R.w < 2 || R.h < 2) return;
  const S = _scale; const dr = [R.x * S, R.y * S, R.w * S, R.h * S];
  const [cc, cx] = layer('char'); cx.clearRect(R.x, R.y, R.w, R.h);
  drawPuppet(cx, a.A.body, a.A.look, a.st.sk, P, a.st.face, a.extra);
  const feet = P([a.st.P.x, 0, a.st.P.z]); const head = P(a.st.sk.head);
  const mid = [(feet[0] + head[0]) / 2, (feet[1] + head[1]) / 2];
  const li = lightAt(L, P, [a.st.P.x, 0, a.st.P.z], mid); const lit = li.lit, dx = li.dx, dy = li.dy;
  const span = 0.75 * feet[2];
  // 纸纹
  if (!_paper) _paper = noiseCanvas(256, 7, 0.9);
  cx.globalCompositeOperation = 'source-atop'; cx.globalAlpha = 0.05; cx.fillStyle = cx.createPattern(_paper, 'repeat'); cx.fillRect(R.x, R.y, R.w, R.h); cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
  const [lc, lx] = layer('light');
  const blit = (dst, src, mode, alpha) => { dst.save(); dst.setTransform(1, 0, 0, 1, 0, 0); dst.globalCompositeOperation = mode; dst.globalAlpha = alpha; dst.drawImage(src, dr[0], dr[1], dr[2], dr[3], dr[0], dr[1], dr[2], dr[3]); dst.restore(); };
  const tint = (style, mode, alpha) => {
    if (alpha <= 0.004) return;
    lx.globalCompositeOperation = 'source-over'; lx.clearRect(R.x, R.y, R.w, R.h); lx.fillStyle = style; lx.fillRect(R.x, R.y, R.w, R.h);
    blit(lx, cc, 'destination-in', 1); blit(cx, lc, mode, alpha);
  };
  const grad = (k0, k1, stops) => { const g = lx.createLinearGradient(mid[0] + dx * span * k0, mid[1] + dy * span * k0, mid[0] - dx * span * k1, mid[1] - dy * span * k1); for (const [o, c] of stops) g.addColorStop(o, c); return g; };
  // 环境色：背光一侧更重
  const amb = L.amb, aA = L.ambA || [0.74, 0.5];
  tint(grad(1, 1, [[0, amb[0]], [0.55, amb[1]], [1, amb[2]]]), 'multiply', lerp(aA[0], aA[1], lit));
  // 主光：朝光一侧
  if (li.key && lit > 0.01) {
    const kc = li.key.color;
    tint(grad(1, 0.6, [[0, rgba(kc, 1)], [0.5, rgba(kc, 0.45)], [1, rgba(kc, 0)]]), 'soft-light', 0.95 * lit);
    tint(grad(1, 0, [[0, rgba(kc, 0.55)], [1, rgba(kc, 0)]]), 'screen', 0.3 * lit);
  }
  // 轮廓光：剪影减去沿"背光方向"偏移的自己
  const [rc, rx] = layer('rim');
  const rim = (ox, oy, color, alpha) => {
    if (alpha <= 0.004) return;
    rx.save(); rx.setTransform(1, 0, 0, 1, 0, 0); rx.globalCompositeOperation = 'source-over'; rx.clearRect(dr[0], dr[1], dr[2], dr[3]);
    rx.beginPath(); rx.rect(dr[0], dr[1], dr[2], dr[3]); rx.clip();
    rx.drawImage(cc, dr[0], dr[1], dr[2], dr[3], dr[0], dr[1], dr[2], dr[3]);
    rx.globalCompositeOperation = 'destination-out'; rx.drawImage(cc, dr[0], dr[1], dr[2], dr[3], dr[0] + ox, dr[1] + oy, dr[2], dr[3]);
    rx.globalCompositeOperation = 'source-in'; rx.fillStyle = color; rx.fillRect(dr[0], dr[1], dr[2], dr[3]); rx.restore();
    blit(cx, rc, 'source-atop', alpha);
  };
  const off = 0.011 * feet[2] * S;
  if (li.key) rim(-dx * off, -dy * off, li.key.rim || li.key.color, 0.6 * lit);
  const F = L.fill; if (F) rim((F.dir ? F.dir[0] : 0.8) * off, (F.dir ? F.dir[1] : 0.5) * off, F.color, F.alpha ?? 0.35);

  // —— 地面投影：把剪影压扁、朝背光方向倒在地上 ——
  const al = clamp(a.st.on ?? 1); // 演员的在场度：走进门洞/车厢时淡出
  const sh = L.shadow || { color: '#0a0e2c', alpha: 0.36 };
  if (!a.extra || !a.extra.noShadow) {
    let vx = 0.2, vy = 0, far = 1;
    if (li.key) { const g = P([li.key.pos[0], 0, li.key.pos[2]]); vx = feet[0] - g[0]; vy = feet[1] - g[1]; const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl; far = clamp(Math.hypot(a.st.P.x - li.key.pos[0], a.st.P.z - li.key.pos[2]) / 3); }
    const [sc, sx] = layer('shadow');
    sx.save(); sx.setTransform(1, 0, 0, 1, 0, 0); sx.clearRect(dr[0], dr[1], dr[2], dr[3]); sx.drawImage(cc, dr[0], dr[1], dr[2], dr[3], dr[0], dr[1], dr[2], dr[3]);
    sx.globalCompositeOperation = 'source-in'; sx.fillStyle = sh.color; sx.fillRect(dr[0], dr[1], dr[2], dr[3]); sx.restore();
    const k = 0.5 + 0.25 * far; const sxk = vx * k * 1.2, syk = Math.max(0.12, vy * k * 0.5 + 0.16);
    ctx.save(); ctx.globalAlpha = sh.alpha * lerp(0.45, 1, lit) * al; ctx.filter = 'blur(2.4px)';
    ctx.transform(1, 0, -sxk, -syk, sxk * feet[1], feet[1] + syk * feet[1]);
    ctx.drawImage(sc, dr[0], dr[1], dr[2], dr[3], R.x, R.y, R.w, R.h); ctx.restore();
    ctx.save(); ctx.fillStyle = rgba(sh.color, 0.35 * al); ctx.beginPath(); ctx.ellipse(feet[0], feet[1] + 2, 0.2 * feet[2], 0.045 * feet[2], 0, 0, TAU); ctx.fill(); ctx.restore();
  }
  if (al < 1) { ctx.save(); ctx.globalAlpha = al; ctx.drawImage(cc, dr[0], dr[1], dr[2], dr[3], R.x, R.y, R.w, R.h); ctx.restore(); }
  else ctx.drawImage(cc, dr[0], dr[1], dr[2], dr[3], R.x, R.y, R.w, R.h);
}

// ---------- 一帧 ----------
// F: { cam, set, env, actors:[{A, st, extra}], items:[{z, draw(ctx,P)}], overlays:[fn(ctx,P)] }
export function renderFrame(ctx, t, F) {
  const P = makeCamera(F.cam); const set = F.set, env = F.env || {};
  env.P = P; env.W = W; env.H = H;
  const L = set.lighting(t, env);
  const main = ctx;
  const dofK = set.dof ?? 1;
  const dof = clamp((3.4 - F.cam.w) / 1.6) * 5.5 * dofK; // 近景时远景虚化
  ctx.save();
  if (dof > 0.3) {
    const [bc, bx] = layer('bg', 0.5); bx.clearRect(0, 0, W, H);
    set.drawFar(bx, P, t, env);
    ctx.filter = `blur(${dof}px)`; ctx.drawImage(bc, 0, 0, bc.width, bc.height, 0, 0, W, H); ctx.filter = 'none';
  } else set.drawFar(ctx, P, t, env);
  if (set.drawMid) set.drawMid(ctx, P, t, env);
  // 布景件、世界道具、演员按深度穿插
  const list = [];
  for (const p of (set.pieces ? set.pieces(P, t, env) : [])) list.push(p);
  for (const p of F.items || []) list.push(p);
  for (const a of F.actors) if (a.st.on > 0.01) list.push({ z: a.st.P.z, actor: a });
  list.sort((a, b) => a.z - b.z);
  for (const it of list) { if (it.actor) drawActorLit(ctx, P, it.actor, t, L); else it.draw(ctx, P, t, env); }
  for (const fn of F.overlays || []) fn(ctx, P, t, env);
  if (set.drawFront) set.drawFront(ctx, P, t, env);
  // 暗角
  const vgA = set.vignette ?? 0.62;
  const vg = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.35, W / 2, H * 0.52, H * 0.95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, rgba(set.vignetteColor || '#030412', vgA));
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  // 颗粒
  if (!_noise) _noise = noiseCanvas(256, 3, 1);
  const fi = Math.floor(t * 12); ctx.globalAlpha = 0.055; ctx.globalCompositeOperation = 'overlay';
  ctx.save(); ctx.translate(-hash(fi) * 256, -hash(fi * 3.3) * 256); ctx.fillStyle = ctx.createPattern(_noise, 'repeat'); ctx.fillRect(0, 0, W + 256, H + 256); ctx.restore();
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
  return P;
}

// ---------- 字幕 / 标题（画在画布上，导出视频时也在） ----------
const SERIF = '"LXGW WenKai","Noto Serif SC","Songti SC","STSong","WenQuanYi Zen Hei",serif';
export function drawSubtitle(ctx, sub) {
  if (!sub || !sub.text) return; const a = sub.alpha ?? 1; ctx.save(); ctx.globalAlpha = a;
  ctx.font = `500 34px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const y = H - 64; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(6,8,28,0.78)'; ctx.lineJoin = 'round'; ctx.strokeText(sub.text, W / 2, y);
  ctx.fillStyle = sub.color || '#f6efe0'; ctx.fillText(sub.text, W / 2, y); ctx.restore();
}
export function drawTitle(ctx, title, sub, alpha) {
  if (alpha <= 0.003) return; ctx.save(); ctx.globalAlpha = alpha; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(4,6,20,0.8)'; ctx.shadowBlur = 18;
  ctx.fillStyle = '#f6efe0'; ctx.font = `600 72px ${SERIF}`; ctx.fillText(title, W / 2, H * 0.2);
  if (sub) { ctx.font = `400 22px ${SERIF}`; ctx.fillStyle = 'rgba(246,239,224,0.8)'; ctx.fillText(sub, W / 2, H * 0.2 + 62); }
  ctx.restore();
}
export function drawFade(ctx, k, color = '#04050f') { if (k <= 0.003) return; ctx.save(); ctx.globalAlpha = clamp(k); ctx.fillStyle = color; ctx.fillRect(0, 0, W, H); ctx.restore(); }
export { SERIF };
