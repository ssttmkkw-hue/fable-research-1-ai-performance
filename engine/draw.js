// 纸偶渲染：三维骨架 → 二维纸艺造型。所有形状都由投影后的点现算，没有位图素材。
import { add, sub, mul, dot, norm, len, addScaled, lerp, clamp, convexHull, shade, rgba, mixColor, smooth, rotAxis, DEG, TAU } from './math.js';

// 简单透视相机：cam = {x,y,z,f}；返回 [sx, sy, 每米像素, 深度]
export function makeProjector(cam, W, H) {
  return (w) => {
    const depth = Math.max(0.5, cam.z - w[2]);
    const s = cam.f / depth;
    return [W / 2 + (w[0] - cam.x) * s, H / 2 - (w[1] - cam.y) * s, s, depth];
  };
}

function smoothClosed(ctx, pts) {
  const n = pts.length; if (n < 3) return;
  const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let p0 = m(pts[n - 1], pts[0]);
  ctx.moveTo(p0[0], p0[1]);
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n], mm = m(a, b); ctx.quadraticCurveTo(a[0], a[1], mm[0], mm[1]); }
  ctx.closePath();
}

function limb(ctx, pts, widths, color, P) {
  // pts: 世界点数组；widths: 各点半径(米)。整条肢体合成一个路径一次填充（纸片只有一层投影）
  const q = pts.map(P);
  ctx.beginPath();
  for (let i = 0; i < q.length; i++) {
    const r = Math.max(0.5, widths[i] * q[i][2]);
    ctx.moveTo(q[i][0] + r, q[i][1]); ctx.arc(q[i][0], q[i][1], r, 0, TAU);
    if (i < q.length - 1) {
      const r1 = Math.max(0.5, widths[i + 1] * q[i + 1][2]);
      const dx = q[i + 1][0] - q[i][0], dy = q[i + 1][1] - q[i][1], l = Math.hypot(dx, dy);
      if (l > 0.01) {
        const nx = -dy / l, ny = dx / l;
        // 顺时针四边形（与 arc 同向，nonzero 合并）
        ctx.moveTo(q[i][0] + nx * r, q[i][1] + ny * r);
        ctx.lineTo(q[i][0] - nx * r, q[i][1] - ny * r);
        ctx.lineTo(q[i + 1][0] - nx * r1, q[i + 1][1] - ny * r1);
        ctx.lineTo(q[i + 1][0] + nx * r1, q[i + 1][1] + ny * r1);
        ctx.closePath();
      }
    }
  }
  ctx.fillStyle = color; ctx.fill('nonzero');
  return q;
}

const paperShadow = (ctx, s, on = true) => {
  if (on) { ctx.shadowColor = 'rgba(8,10,30,0.33)'; ctx.shadowBlur = 0.022 * s; ctx.shadowOffsetX = 0.006 * s; ctx.shadowOffsetY = 0.012 * s; }
  else { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }
};

// ---------- 头 ----------
// 头部局部方向：lon 向角色左侧为正（面向观众时在画右），lat 向上为正
function headDir(hf, lon, lat) {
  const cl = Math.cos(lat), sl = Math.sin(lat), co = Math.cos(lon), so = Math.sin(lon);
  const hl = mul(hf.r, -1);
  const d = add(add(mul(hf.f, cl * co), mul(hl, cl * so)), mul(hf.u, sl));
  const eu = add(mul(hf.f, -so), mul(hl, co));
  const ev = add(add(mul(hf.f, sl * co), mul(hl, sl * so)), mul(hf.u, -cl));
  return { d, eu, ev };
}

// 在球面某处贴一张"贴纸"：之后在局部坐标（1=头半径）里画
function sticker(ctx, cx, cy, R, hf, lon, lat, rad = 1, minU = 0.42, upright = true) {
  const { d, eu, ev } = headDir(hf, lon, lat);
  let ux = eu[0], uy = -eu[1], vx = ev[0], vy = -ev[1];
  let ul = Math.hypot(ux, uy), vl = Math.hypot(vx, vy);
  const su = Math.max(minU, ul), sv = Math.max(0.55, vl);
  if (upright) {
    // 去掉剪切：五官保持"正着"滑过脸，只做透视缩短，方向跟随头的侧倾
    const roll = Math.atan2(hf.u[0], hf.u[1]); // 头顶方向在屏幕上的偏角
    const c = Math.cos(roll), sn = Math.sin(roll);
    const flip = ux * c + uy * sn >= 0 ? 1 : -1; // 背面时左右翻转（基本不可见）
    ux = c * su * flip; uy = sn * su * flip; vx = -sn * sv; vy = c * sv;
  } else {
    if (ul > 1e-4) { ux *= su / ul; uy *= su / ul; }
    if (vl > 1e-4) { vx *= sv / vl; vy *= sv / vl; }
  }
  const b = ctx._base;
  ctx.setTransform(b.a, b.b, b.c, b.d, b.e, b.f);
  ctx.transform(ux * R, uy * R, vx * R, vy * R, cx + d[0] * R * rad, cy - d[1] * R * rad);
  return { vis: d[2], d };
}
function unsticker(ctx) { const b = ctx._base; ctx.setTransform(b.a, b.b, b.c, b.d, b.e, b.f); }

// 球冠的可见轮廓多边形（屏幕坐标）
function capPoly(cx, cy, R, hf, lon, lat, alpha, rad = 1, n = 32) {
  const { d, eu, ev } = headDir(hf, lon, lat);
  const ca = Math.cos(alpha), sa = Math.sin(alpha);
  const raw = [];
  let nVis = 0;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const w = add(mul(d, ca), add(mul(eu, sa * Math.cos(a)), mul(ev, sa * Math.sin(a))));
    raw.push(w); if (w[2] >= 0) nVis++;
  }
  if (nVis === 0) return d[2] > 0 && alpha > Math.PI / 2 ? circlePts(cx, cy, R * rad) : null;
  const S = (x, y) => [cx + x * R * rad, cy + y * R * rad];
  if (nVis === n) return raw.map((w) => S(w[0], -w[1]));
  // 部分可见：取可见弧，再沿头的边缘（limb）闭合
  let start = 0; for (let i = 0; i < n; i++) if (raw[i][2] >= 0 && raw[(i + n - 1) % n][2] < 0) { start = i; break; }
  const vis = []; for (let k = 0; k < n; k++) { const w = raw[(start + k) % n]; if (w[2] < 0) break; vis.push(w); }
  if (vis.length < 2) return null; // 只有一个采样点露出边缘：算不出弧的方向（否则会沿整圈边缘闭合，把整个头刷成这一片的颜色）
  const pts = vis.map((w) => S(w[0], -w[1]));
  const aEnd = Math.atan2(-vis[vis.length - 1][1], vis[vis.length - 1][0]), aBeg = Math.atan2(-vis[0][1], vis[0][0]);
  // 中心可见：沿边缘走"包含球冠中心方向"的那一段；中心不可见：同样经过中心在屏幕上的方向（短弧）
  const aMid = Math.atan2(-d[1], d[0]);
  const wrap = (x) => { x = (x + Math.PI) % TAU; if (x < 0) x += TAU; return x - Math.PI; };
  let da = wrap(aBeg - aEnd);
  // 选择经过 aMid 的方向
  const viaMid = (dd) => { const m = wrap(aMid - aEnd); return dd > 0 ? (m > 0 && m < dd) : (m < 0 && m > dd); };
  if (!viaMid(da)) da = da > 0 ? da - TAU : da + TAU;
  const steps = Math.max(2, Math.ceil(Math.abs(da) / 0.25));
  for (let k = 1; k < steps; k++) { const a = aEnd + (da * k) / steps; pts.push(S(Math.cos(a), Math.sin(a))); }
  return pts;
}
function circlePts(cx, cy, r, n = 24) { const o = []; for (let i = 0; i < n; i++) o.push([cx + Math.cos((i / n) * TAU) * r, cy + Math.sin((i / n) * TAU) * r]); return o; }
function fillPoly(ctx, pts, color) { if (!pts) return; ctx.beginPath(); smoothClosed(ctx, pts); ctx.fillStyle = color; ctx.fill(); }

function drawEye(ctx, look, f, sideSign, gaze) {
  // 局部坐标：原点=眼心，x 向画右（未翻转时），y 向下，单位=头半径
  const E = look.eye, rx = E.rx, ry = E.ry * (1 + 0.16 * f.wide);
  const lid = clamp(f.lid + (sideSign < 0 ? f.lidL || 0 : f.lidR || 0)); // 0 睁 1 闭
  const squint = clamp(f.squint);
  ctx.save();
  if (lid > 0.93) {
    // 闭眼：一条弧线（高兴时上弯，其余下弯）
    ctx.strokeStyle = look.lash; ctx.lineWidth = 0.045; ctx.lineCap = 'round';
    ctx.beginPath(); const k = f.smileEye > 0.5 ? -1 : 1;
    ctx.moveTo(-rx, 0.02); ctx.quadraticCurveTo(0, 0.02 + k * ry * 0.55, rx, 0.02); ctx.stroke();
    ctx.restore(); return;
  }
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.fillStyle = look.sclera; ctx.fill();
  ctx.save(); ctx.clip();
  // 瞳孔
  const gx = clamp(gaze[0], -1, 1) * (rx - E.pupil * 0.62), gy = clamp(gaze[1], -1, 1) * (ry - E.pupil * 0.7);
  const pr = E.pupil * (1 + 0.12 * f.wide - 0.05 * squint);
  ctx.beginPath(); ctx.arc(gx, gy, pr, 0, TAU); ctx.fillStyle = look.iris; ctx.fill();
  ctx.beginPath(); ctx.arc(gx, gy, pr * 0.52, 0, TAU); ctx.fillStyle = look.pupil; ctx.fill();
  ctx.beginPath(); ctx.arc(gx - pr * 0.36, gy - pr * 0.4, pr * 0.3, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fill();
  ctx.beginPath(); ctx.arc(gx + pr * 0.38, gy + pr * 0.42, pr * 0.14, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fill();
  // 上眼睑（肤色，盖住上部）
  const yl = lerp(-ry * 1.02, ry * 0.95, lid);
  const tilt = (f.lidTilt || 0) * sideSign; // 外眼角下垂为正（悲）
  ctx.beginPath(); ctx.moveTo(-rx * 1.3, -ry * 1.6); ctx.lineTo(rx * 1.3, -ry * 1.6);
  ctx.lineTo(rx * 1.3, yl + tilt * ry * 0.5); ctx.quadraticCurveTo(0, yl - ry * 0.34 * (1 - lid), -rx * 1.3, yl - tilt * ry * 0.5); ctx.closePath();
  ctx.fillStyle = look.lid; ctx.fill();
  // 下眼睑（笑/眯眼时上抬）
  if (squint > 0.02) {
    const y2 = lerp(ry * 1.05, ry * 0.25, squint);
    ctx.beginPath(); ctx.moveTo(-rx * 1.3, ry * 1.6); ctx.lineTo(rx * 1.3, ry * 1.6); ctx.lineTo(rx * 1.3, y2); ctx.quadraticCurveTo(0, y2 - ry * 0.5, -rx * 1.3, y2); ctx.closePath();
    ctx.fillStyle = look.lid; ctx.fill();
  }
  ctx.restore();
  // 睫毛线（沿上眼睑下缘）
  ctx.strokeStyle = look.lash; ctx.lineCap = 'round'; ctx.lineWidth = E.lashW;
  ctx.beginPath();
  // 与椭圆相交的近似：限制在椭圆宽度内
  const yy = clamp(yl, -ry, ry); const hw = rx * Math.sqrt(Math.max(0.08, 1 - (yy / ry) ** 2)) * 1.04;
  const ycen = yl - ry * 0.34 * (1 - lid) * 0.55;
  ctx.moveTo(-hw, yy - tilt * ry * 0.4 + 0.0); ctx.quadraticCurveTo(0, Math.max(-ry * 1.02, ycen - ry * 0.12), hw, yy + tilt * ry * 0.4); ctx.stroke();
  if (E.wing) { // 外眼角小睫毛
    ctx.lineWidth = E.lashW * 0.8; ctx.beginPath(); ctx.moveTo(sideSign * hw, yy + sideSign * tilt * ry * 0.4); ctx.lineTo(sideSign * (hw + 0.045), yy - 0.035 + sideSign * tilt * ry * 0.4); ctx.stroke();
  }
  // 下缘淡线
  ctx.strokeStyle = rgba(look.lineCol, 0.35); ctx.lineWidth = 0.014;
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
  if (E.bag) { ctx.strokeStyle = rgba(look.lineCol, 0.4); ctx.lineWidth = 0.018; ctx.beginPath(); ctx.ellipse(0, ry * 0.5, rx * 1.05, ry * 0.9, 0, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke(); }
  ctx.restore();
}

function drawBrow(ctx, look, f, sideSign) {
  // sideSign: 画左眼(-1)/画右眼(+1)；内端在靠近鼻子的一侧
  const B = look.brow; const inner = -sideSign, outer = sideSign;
  const raise = f.brow + (sideSign < 0 ? f.browL || 0 : f.browR || 0);
  const y0 = -B.y - raise * 0.11;
  const ang = f.browAng; // 正=内端上扬（忧）负=内端下压（怒）
  const xi = inner * B.w * 0.55, xo = outer * B.w * 0.62;
  const yi = y0 - ang * 0.1 + (f.browPinch || 0) * 0.02, yo = y0 + ang * 0.045 + B.droop;
  ctx.strokeStyle = look.browCol; ctx.lineCap = 'round'; ctx.lineWidth = B.t;
  ctx.beginPath(); ctx.moveTo(xi + inner * -0.0 + (f.browPinch || 0) * inner * 0.03, yi);
  ctx.quadraticCurveTo((xi + xo) / 2, Math.min(yi, yo) - B.arch - Math.max(0, raise) * 0.035, xo, yo); ctx.stroke();
}

function drawMouth(ctx, look, f) {
  const M = look.mouth; const w = M.w * (1 + 0.25 * f.mouthW) * (1 - 0.35 * (f.pucker || 0));
  const s = f.smile, o = clamp(f.open);
  const cy = -s * 0.07; // 嘴角高度
  const mid = s * 0.085;
  const skew = f.mouthSkew || 0;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (o < 0.06) {
    ctx.strokeStyle = look.mouthCol; ctx.lineWidth = M.t;
    ctx.beginPath(); ctx.moveTo(-w, cy - skew * 0.03); ctx.quadraticCurveTo(0, mid * 2 - cy, w, cy + skew * 0.03); ctx.stroke();
    if (Math.abs(s) > 0.55) { // 嘴角小勾
      ctx.lineWidth = M.t * 0.7; const k = Math.sign(s);
      ctx.beginPath(); ctx.moveTo(-w - 0.012, cy - k * 0.02); ctx.lineTo(-w + 0.01, cy + k * 0.005); ctx.moveTo(w + 0.012, cy - k * 0.02); ctx.lineTo(w - 0.01, cy + k * 0.005); ctx.stroke();
    }
  } else {
    const h = o * M.h;
    ctx.beginPath(); ctx.moveTo(-w, cy);
    ctx.quadraticCurveTo(0, cy + mid * 1.2 - h * 0.35, w, cy);
    ctx.quadraticCurveTo(w * 0.85, cy + mid * 2 + h * 1.25, 0, cy + mid * 2 + h * 1.3);
    ctx.quadraticCurveTo(-w * 0.85, cy + mid * 2 + h * 1.25, -w, cy); ctx.closePath();
    ctx.fillStyle = look.mouthIn; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = look.tongue; ctx.beginPath(); ctx.ellipse(0, cy + mid * 2 + h * 1.35, w * 0.62, h * 0.55, 0, 0, TAU); ctx.fill();
    if (f.teeth > 0.1) { ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(-w, cy - h, w * 2, h * 0.9 + mid * 0.6); }
    ctx.restore();
    ctx.strokeStyle = look.mouthCol; ctx.lineWidth = M.t * 0.7; ctx.stroke();
  }
}

// 脸上的可选细节：法令纹 / 雀斑 / 眼镜（都贴在球面上，跟着头转）
function drawFaceExtras(ctx, look, face, cx, cy, R, hf, ff, facing) {
  if (look.smileLines && facing > 0.2) for (const sgn of [-1, 1]) {
    const st = sticker(ctx, cx, cy, R, ff, sgn * 0.3, -0.5, 1.0, 0.3);
    if (st.vis > 0.3) { ctx.strokeStyle = rgba(look.lineCol, look.smileLines === true ? 0.3 : look.smileLines); ctx.lineWidth = 0.018; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(sgn * -0.035, -0.12); ctx.quadraticCurveTo(sgn * 0.045, -0.02, sgn * 0.03, 0.1); ctx.stroke(); }
    unsticker(ctx);
  }
  if (look.freckles) for (const sgn of [-1, 1]) {
    const st = sticker(ctx, cx, cy, R, ff, sgn * 0.42, -0.43, 1.0, 0.3);
    if (st.vis > 0.2) { ctx.fillStyle = rgba(look.freckles, 0.6 * clamp(st.vis * 2)); for (const [x, y] of [[-0.06, 0.005], [0, -0.03], [0.06, 0.0]]) { ctx.beginPath(); ctx.arc(x, y, 0.013, 0, TAU); ctx.fill(); } }
    unsticker(ctx);
  }
  if (look.stubble && facing > 0) { // 胡茬：嘴周围和下巴上的小点
    const S = look.stubble; const col = typeof S === 'string' ? S : S.color;
    for (const [lon, lat, n, sd] of [[0, -0.98, 9, 1], [0.34, -0.8, 6, 2], [-0.34, -0.8, 6, 3], [0, -0.47, 5, 4]]) {
      const st = sticker(ctx, cx, cy, R, ff, lon, lat, 1.0, 0.3);
      if (st.vis > 0.15) { ctx.fillStyle = rgba(col, (S.alpha ?? 0.5) * clamp(st.vis * 2.5)); const h = (i) => { const x = Math.sin(i * 127.1 + sd * 311.7) * 43758.5453; return x - Math.floor(x); }; const wx = lat > -0.6 ? 0.13 : 0.17, wy = lat > -0.6 ? 0.035 : 0.1; for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc((h(i) - 0.5) * 2 * wx, (h(i + 40) - 0.5) * 2 * wy, 0.011, 0, TAU); ctx.fill(); } }
      unsticker(ctx);
    }
  }
  if (look.glasses) {
    const G = look.glasses, lw = G.lw ?? 0.028; const b0 = ctx._base; const bs = Math.hypot(b0.a, b0.b); const inner = {}, outer = {};
    for (const sgn of [-1, 1]) {
      const st = sticker(ctx, cx, cy, R, ff, sgn * look.eye.lon, look.eye.lat + (G.dy || 0), 1.0, 0.36);
      if (st.vis > 0.16) {
        ctx.globalAlpha = clamp((st.vis - 0.16) * 6);
        ctx.beginPath();
        if (G.square) { const r = Math.min(G.rx, G.ry) * 0.45; ctx.moveTo(-G.rx + r, -G.ry); ctx.arcTo(G.rx, -G.ry, G.rx, G.ry, r); ctx.arcTo(G.rx, G.ry, -G.rx, G.ry, r); ctx.arcTo(-G.rx, G.ry, -G.rx, -G.ry, r); ctx.arcTo(-G.rx, -G.ry, G.rx, -G.ry, r); ctx.closePath(); }
        else ctx.ellipse(0, 0, G.rx, G.ry, 0, 0, TAU);
        if (G.lens) { ctx.fillStyle = G.lens; ctx.fill(); }
        ctx.strokeStyle = G.color; ctx.lineWidth = lw; ctx.stroke();
        if (G.glint !== false) { ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = lw * 0.7; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-G.rx * 0.5, -G.ry * 0.25); ctx.lineTo(-G.rx * 0.2, -G.ry * 0.6); ctx.stroke(); }
        const m = ctx.getTransform(); const dev = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
        inner[sgn] = dev(-sgn * G.rx, 0); outer[sgn] = dev(sgn * G.rx, -G.ry * 0.15);
        ctx.globalAlpha = 1;
      }
      unsticker(ctx);
    }
    // 鼻梁与镜腿：直接在设备坐标里连线
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.strokeStyle = G.color; ctx.lineWidth = lw * R * bs; ctx.lineCap = 'round';
    if (inner[-1] && inner[1]) { const a = inner[-1], b = inner[1]; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.05 * R * bs, b[0], b[1]); ctx.stroke(); }
    for (const sgn of [-1, 1]) if (outer[sgn]) {
      const e = headDir(hf, sgn * 1.5, look.eye.lat + 0.02).d; if (e[2] < -0.35) continue;
      const x = cx + e[0] * R * 0.99, y = cy - e[1] * R * 0.99; const q = [b0.a * x + b0.c * y + b0.e, b0.b * x + b0.d * y + b0.f];
      if ((q[0] - outer[sgn][0]) * sgn * (b0.a >= 0 ? 1 : -1) < 0) continue; // 镜腿只朝外伸
      ctx.beginPath(); ctx.moveTo(outer[sgn][0], outer[sgn][1]); ctx.lineTo(q[0], q[1]); ctx.stroke();
    }
    ctx.restore();
  }
}

// 披在脑后的长发 / 马尾（独立于头的一层：正面时压在躯干后面，背面时盖在头和背上）
//   H.long: [{f,u,s, d, rx,ry, lag}]  若干椭圆的凸包；f/u/s=相对头心的前/上/左偏移（头半径），d=再垂直向下的距离
//   H.tail(s): {f,u,s, out, rise, dir, len, w0,w1, lag, tie}  从头上一点伸出、垂下的一束；dir=[前,上,左] 给出伸出方向（默认向后），
//   例如搭在肩前的侧马尾。发束按自己的前后位置决定压在躯干前还是躯干后。
function tailPts(T, sk, lag) {
  const hf = sk.headFr, hr = sk.headR; const D = T.dir; const back = D ? norm(add(add(mul(hf.f, D[0]), mul(hf.u, D[1])), mul(hf.r, -D[2]))) : mul(hf.f, -1);
  const p0 = add(sk.head, mul(add(add(mul(hf.f, T.f), mul(hf.u, T.u)), mul(hf.r, -(T.s || 0))), hr));
  const p1 = add(p0, mul(add(mul(back, T.out ?? 0.3), mul(hf.u, T.rise ?? 0.1)), hr));
  const L = (T.len ?? 1) * hr; const lg = (T.lag ?? 1);
  const p2 = add(p1, [lag[0] * lg * 0.5 + back[0] * 0.1 * hr, -L * 0.5 - lag[1] * lg * 0.3, back[2] * 0.1 * hr]);
  const p3 = add(p1, [lag[0] * lg + back[0] * 0.06 * hr, -L - lag[1] * lg * 0.5, back[2] * 0.06 * hr]);
  return [p0, p1, p2, p3];
}
function drawHairBack(ctx, look, sk, P, opt, which) {
  const H = look.hair; const hp = P(sk.head); const cx = hp[0], cy = hp[1], s = hp[2], R = sk.headR * s; const hf = sk.headFr;
  const lag = opt.hairLag || [0, 0];
  paperShadow(ctx, s);
  if (H.long && (!which || which === 'long')) {
    const pts = [];
    for (const b of H.long) {
      const o = add(add(mul(hf.f, b.f || 0), mul(hf.u, b.u || 0)), mul(hf.r, -(b.s || 0)));
      const ex = cx + o[0] * R + lag[0] * (b.lag || 0) * s, ey = cy - o[1] * R + (b.d || 0) * R - lag[1] * (b.lag || 0) * s;
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; pts.push([ex + Math.cos(a) * b.rx * R, ey + Math.sin(a) * b.ry * R]); }
    }
    ctx.beginPath(); smoothClosed(ctx, convexHull(pts)); ctx.fillStyle = H.color; ctx.fill();
  }
  const tails = which === 'long' ? [] : which ? [which] : (H.tails || (H.tail ? [H.tail] : []));
  for (const T of tails) {
    const hr = sk.headR; const [p0, p1, p2, p3] = tailPts(T, sk, lag);
    const w0 = (T.w0 ?? 0.2) * hr, w1 = (T.w1 ?? 0.1) * hr;
    limb(ctx, [p0, p1, p2, p3], [w0 * 0.85, w0, (w0 + w1) * 0.55, w1], H.color, P);
    if (T.tie) { // 发圈：横在发束根部的一小段
      const q = P(p1), q2 = P(p2); const dx = q2[0] - q[0], dy = q2[1] - q[1], l = Math.hypot(dx, dy) || 1, r = w0 * 1.12 * q[2];
      ctx.strokeStyle = T.tie; ctx.lineCap = 'round'; ctx.lineWidth = r * 0.62; ctx.beginPath(); ctx.moveTo(q[0] - (dy / l) * r, q[1] + (dx / l) * r); ctx.lineTo(q[0] + (dy / l) * r, q[1] - (dx / l) * r); ctx.stroke();
    }
  }
  paperShadow(ctx, 0, false);
}

export function drawHead(ctx, look, sk, P, face, opt = {}) {
  const hp = P(sk.head); const cx = hp[0], cy = hp[1], R = sk.headR * hp[2];
  const hf = sk.headFr; const facing = hf.f[2]; // >0 面向观众
  // 五官"借位"：比真实朝向更偏向观众一点（二维动画的常用做法，侧脸时两只眼睛留得更久）
  const yawCam = Math.atan2(hf.f[0], hf.f[2]); const cheat = -(look.cheat ?? 0.2) * yawCam * clamp(facing * 2 + 1);
  const Y = [0, 1, 0];
  const ff = { f: rotAxis(hf.f, Y, cheat), u: rotAxis(hf.u, Y, cheat), r: rotAxis(hf.r, Y, cheat) };
  const H = look.hair;
  ctx.save();
  ctx._base = ctx.getTransform();
  paperShadow(ctx, hp[2]);
  // 后发
  if (H.back) for (const b of H.back) {
    const o = add(add(mul(hf.f, b.f), mul(hf.u, b.u)), b.s ? mul(hf.r, -b.s) : [0, 0, 0]);
    const lagx = (opt.hairLag ? opt.hairLag[0] : 0) * (b.lag || 0), lagy = (opt.hairLag ? opt.hairLag[1] : 0) * (b.lag || 0);
    ctx.beginPath(); ctx.ellipse(cx + (o[0]) * R + lagx * hp[2], cy - o[1] * R - lagy * hp[2], R * b.rx, R * b.ry, 0, 0, TAU); ctx.fillStyle = H.color; ctx.fill();
  }
  // 发髻/发团（H.buns）：在头后方的先画（被头挡住，只露出探出去的部分），转到观众这一侧的最后再画
  const bun2 = (b, behind) => {
    const o = add(add(mul(hf.f, b.f || 0), mul(hf.u, b.u || 0)), mul(hf.r, -(b.s || 0))); if ((o[2] < 0) !== behind) return;
    const lx = opt.hairLag ? opt.hairLag[0] * (b.lag || 0) : 0, ly = opt.hairLag ? opt.hairLag[1] * (b.lag || 0) : 0;
    const bx = cx + o[0] * R + lx * hp[2], by = cy - o[1] * R - ly * hp[2];
    ctx.beginPath(); ctx.ellipse(bx, by, R * b.r, R * (b.ry ?? b.r), 0, 0, TAU); ctx.fillStyle = b.color || H.color; ctx.fill();
    if (b.pin) { ctx.save(); paperShadow(ctx, 0, false); ctx.strokeStyle = b.pin; ctx.lineWidth = R * 0.05; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(bx - R * b.r * 1.25, by - R * b.r * 0.15); ctx.lineTo(bx + R * b.r * 1.25, by + R * b.r * 0.15); ctx.stroke(); ctx.restore(); }
  };
  if (H.buns) for (const b of H.buns) bun2(b, true);
  // 翘起的发梢（H.spikes）：从头的轮廓向外的小尖角；朝向/背向观众的自然缩回头的轮廓里
  if (H.spikes) for (const sp of H.spikes) {
    const d = headDir(hf, sp.lon, sp.lat).d; const l = Math.hypot(d[0], d[1]); if (l < 0.3) continue;
    const ux = d[0] / l, uy = -d[1] / l, px = -uy, py = ux; const w = (sp.w ?? 0.22) * R, b0 = R * 0.86 * l, tip = R * l * (1 + (sp.len ?? 0.3)), bend = (sp.bend || 0) * R;
    ctx.beginPath(); ctx.moveTo(cx + ux * b0 + px * w, cy + uy * b0 + py * w);
    ctx.quadraticCurveTo(cx + ux * (b0 + tip) / 2 + px * (w * 0.55 + bend * 0.3), cy + uy * (b0 + tip) / 2 + py * (w * 0.55 + bend * 0.3), cx + ux * tip + px * bend, cy + uy * tip + py * bend);
    ctx.quadraticCurveTo(cx + ux * (b0 + tip) / 2 - px * (w * 0.55 - bend * 0.3), cy + uy * (b0 + tip) / 2 - py * (w * 0.55 - bend * 0.3), cx + ux * b0 - px * w, cy + uy * b0 - py * w);
    ctx.closePath(); ctx.fillStyle = sp.color || H.color; ctx.fill();
  }
  // 远侧耳朵
  const ear = (sgn) => {
    const st = sticker(ctx, cx, cy, R, hf, sgn * 1.5, -0.08, 0.97, 0.3);
    // 耳朵平面的可见度：用侧向分量
    ctx.beginPath(); ctx.ellipse(sgn * 0.02, 0, 0.13, 0.17, 0, 0, TAU); ctx.fillStyle = look.skin; ctx.fill();
    ctx.beginPath(); ctx.ellipse(sgn * 0.02, 0.01, 0.06, 0.09, 0, 0, TAU); ctx.fillStyle = look.skinShade; ctx.fill();
    if (look.earring) { ctx.beginPath(); ctx.arc(sgn * 0.03, 0.2, 0.05, 0, TAU); ctx.fillStyle = look.earring; ctx.fill(); }
    unsticker(ctx); return st;
  };
  const earVis = (sgn) => headDir(hf, sgn * 1.5, -0.08).d[2];
  const earOutX = (sgn) => Math.abs(headDir(hf, sgn * 1.5, -0.08).d[0]);
  for (const sgn of [-1, 1]) if (look.ears && earVis(sgn) <= 0.25 && earOutX(sgn) > 0.6) ear(sgn);
  // 下巴：略突出球面的一小片肤色，让正面的脸有收尖、侧面有下颌
  if (look.chin && facing > 0.05) {
    const C = look.chin; const st = sticker(ctx, cx, cy, R, hf, 0, C.lat, C.out ?? 1.0, 0.5);
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.ellipse(0, 0, C.rx, C.ry, 0, 0, TAU); ctx.fillStyle = look.skin; if (facing > 0.25) ctx.fill();
    unsticker(ctx);
  }
  // 头骨
  paperShadow(ctx, hp[2]);
  ctx.beginPath(); ctx.ellipse(cx, cy, R, R * 1.02, 0, 0, TAU); ctx.fillStyle = H.scalp || H.color; ctx.fill();
  paperShadow(ctx, 0, false);
  ctx.save(); ctx.beginPath(); ctx.ellipse(cx, cy, R, R * 1.02, 0, 0, TAU); ctx.clip();
  // 脸（肤色球冠）
  fillPoly(ctx, capPoly(cx, cy, R, hf, 0, H.faceLat ?? -0.2, H.faceA ?? 1.1, 1.0), look.skin);
  // 脸下半暗一点（下巴体积）
  const g = ctx.createLinearGradient(cx, cy - R, cx, cy + R); g.addColorStop(0.45, rgba(look.skinShade, 0)); g.addColorStop(1, rgba(look.skinShade, 0.55));
  if (facing > -0.2) { ctx.globalAlpha = clamp(facing * 2 + 0.4); fillPoly(ctx, capPoly(cx, cy, R, hf, 0, H.faceLat ?? -0.2, H.faceA ?? 1.1, 1.0), g); ctx.globalAlpha = 1; }
  // 腮红
  for (const sgn of [-1, 1]) {
    const st = sticker(ctx, cx, cy, R, ff, sgn * 0.72, -0.34, 1, 0.2);
    if (st.vis > 0.05) { const a = (look.blush + (face.blush || 0) * 0.5) * clamp(st.vis * 2); ctx.beginPath(); ctx.ellipse(0, 0, 0.17, 0.11, 0, 0, TAU); ctx.fillStyle = rgba(look.blushCol, a); ctx.fill(); }
    unsticker(ctx);
  }
  // 发际（贴在球面上的刘海）
  // 胡茬/络腮胡：下半张脸上的一片球冠（alpha 小 = 胡茬的青影）
  if (look.beard) for (const B of Array.isArray(look.beard) ? look.beard : [look.beard]) { ctx.globalAlpha = B.alpha ?? 1; fillPoly(ctx, capPoly(cx, cy, R, hf, B.lon || 0, B.lat ?? -1.2, B.a ?? 0.75, 1.0), B.color); ctx.globalAlpha = 1; }
  if (H.fringe) for (const fr of H.fringe) fillPoly(ctx, capPoly(cx, cy, R, hf, fr.lon, fr.lat, fr.a, 1.0), fr.color || H.color);
  ctx.restore();

  // 五官
  const gaze = face.gaze || [0, 0];
  if (facing > -0.35) {
    // 嘴
    let st = sticker(ctx, cx, cy, R, ff, 0, look.mouth.lat, 1.0, 0.36);
    if (st.vis > 0.02) { ctx.globalAlpha = clamp(st.vis * 5); drawMouth(ctx, look, face); ctx.globalAlpha = 1; }
    unsticker(ctx);
    // 胡子
    if (look.mustache) {
      st = sticker(ctx, cx, cy, R, ff, 0, look.mustache.lat, 1.02, 0.4);
      if (st.vis > 0.02) {
        const mw = look.mustache.w, mh = look.mustache.h, lift = -face.smile * 0.03 + clamp(face.open) * -0.02;
        ctx.fillStyle = look.mustache.color; ctx.beginPath();
        ctx.moveTo(0, -mh * 0.5 + lift); ctx.quadraticCurveTo(mw * 0.6, -mh * 0.9 + lift, mw, mh * 0.55); ctx.quadraticCurveTo(mw * 0.5, mh * 0.75 + lift, 0, mh * 0.3 + lift);
        ctx.quadraticCurveTo(-mw * 0.5, mh * 0.75 + lift, -mw, mh * 0.55); ctx.quadraticCurveTo(-mw * 0.6, -mh * 0.9 + lift, 0, -mh * 0.5 + lift); ctx.fill();
      }
      unsticker(ctx);
    }
    // 眼睛与眉
    for (const sgn of [-1, 1]) {
      st = sticker(ctx, cx, cy, R, ff, sgn * look.eye.lon, look.eye.lat, 1.0, 0.36);
      if (st.vis > 0.16) {
        ctx.globalAlpha = clamp((st.vis - 0.16) * 6);
        drawEye(ctx, look, face, sgn, gaze);
        drawBrow(ctx, look, face, sgn);
        ctx.globalAlpha = 1;
      }
      unsticker(ctx);
    }
    // 鼻子（略突出球面）
    const N = look.nose;
    st = sticker(ctx, cx, cy, R, hf, 0, N.lat, 1.0 + N.out, 0.5);
    if (st.vis > -0.25) {
      ctx.beginPath(); ctx.ellipse(0, 0, N.rx, N.ry, 0, 0, TAU); ctx.fillStyle = N.color || look.skinShade; ctx.fill();
      if (N.hi) { ctx.beginPath(); ctx.ellipse(-N.rx * 0.25, -N.ry * 0.3, N.rx * 0.35, N.ry * 0.3, 0, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fill(); }
    }
    unsticker(ctx);
    // 皱纹
    if (look.wrinkle && facing > 0.2) {
      st = sticker(ctx, cx, cy, R, hf, 0, 0.42, 1.0, 0.4);
      ctx.strokeStyle = rgba(look.lineCol, 0.28 + 0.25 * Math.max(0, face.brow)); ctx.lineWidth = 0.018; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-0.2, 0.02); ctx.quadraticCurveTo(0, -0.02, 0.2, 0.02); ctx.stroke();
      unsticker(ctx);
    }
    drawFaceExtras(ctx, look, face, cx, cy, R, hf, ff, facing);
  }
  // 近侧耳朵
  for (const sgn of [-1, 1]) if (look.ears && earVis(sgn) > 0.25) ear(sgn);

  // 前发 / 帽子
  paperShadow(ctx, hp[2]);
  if (H.locks) for (const l of H.locks) {
    // 垂在脸侧的发束：贴纸
    const st = sticker(ctx, cx, cy, R, hf, l.lon, l.lat, 1.03, 0.35);
    if (st.vis > -0.1) { ctx.beginPath(); ctx.ellipse(0, l.h * 0.4, l.w, l.h, l.rot || 0, 0, TAU); ctx.fillStyle = H.color; ctx.fill(); }
    unsticker(ctx);
  }
  if (look.cap) {
    const C = look.cap;
    // 帽身：罩在头顶的球冠（略大于头）
    fillPoly(ctx, capPoly(cx, cy, R, hf, 0, C.lat, C.a, 1.07), C.color);
    // 帽檐
    const st = sticker(ctx, cx, cy, R, hf, 0, C.brimLat, 1.0 + C.brimOut, 0.3);
    // 帽檐是朝前伸出的一片：从上方看是半椭圆，这里用压扁的椭圆并随俯仰变化
    const tiltv = clamp(0.35 + hf.f[1] * -0.9 + 0.0, 0.16, 0.9);
    ctx.beginPath(); ctx.ellipse(0, 0, C.brimW, C.brimH * tiltv, 0, 0, TAU); ctx.fillStyle = C.brim; ctx.fill();
    unsticker(ctx);
    fillPoly(ctx, capPoly(cx, cy, R, hf, 0, C.lat + 0.1, C.a * 0.93, 1.08), C.color);
    if (C.button) { const b = sticker(ctx, cx, cy, R, hf, 0, 1.45, 1.1, 0.5); ctx.beginPath(); ctx.arc(0, 0, 0.07, 0, TAU); ctx.fillStyle = C.brim; ctx.fill(); unsticker(ctx); }
  }
  if (H.bun) {
    const b = H.bun; const o = add(mul(hf.f, b.f), mul(hf.u, b.u));
    const lx = opt.hairLag ? opt.hairLag[0] * (b.lag || 0) : 0, ly = opt.hairLag ? opt.hairLag[1] * (b.lag || 0) : 0;
    if (o[2] > -0.9) { ctx.beginPath(); ctx.arc(cx + o[0] * R + lx * hp[2], cy - o[1] * R - ly * hp[2], R * b.r, 0, TAU); ctx.fillStyle = H.color; ctx.fill(); }
  }
  if (H.buns) for (const b of H.buns) bun2(b, false);
  paperShadow(ctx, 0, false);
  ctx.restore();
}

// ---------- 身体 ----------
function torsoRings(body, sk, look) {
  const { fr, chestFr, pelvis, chest, shC, legL, legR } = sk;
  const rings = [];
  const ring = (c, rA, fA, w, d, n = 10) => { for (let i = 0; i < n; i++) { const a = (i / n) * TAU; rings.push(add(c, add(mul(rA, Math.cos(a) * w), mul(fA, Math.sin(a) * d)))); } };
  const k = body.scale; const T = look.torso || {};
  ring(shC, chestFr.r, chestFr.f, body.shW * (T.shK ?? 0.98), body.chestD * 0.82);
  // 耸肩时肩头把衣服顶起来
  ring(addScaled(sk.shL, chestFr.r, 0.03 * k), chestFr.r, chestFr.f, 0.035 * k, body.chestD * 0.6, 6); ring(addScaled(sk.shR, chestFr.r, -0.03 * k), chestFr.r, chestFr.f, 0.035 * k, body.chestD * 0.6, 6);
  ring(addScaled(chest, sk.s2, body.spine2 * 0.25), chestFr.r, chestFr.f, body.shW * (T.chestK ?? 1.0), body.chestD * (T.chestDK ?? 1.0));
  ring(addScaled(pelvis, sk.s1, body.spine1 * 0.4), fr.r, fr.f, body.waistW * (T.waistK ?? 1), body.bellyD * (T.bellyK ?? 1));
  ring(pelvis, fr.r, fr.f, (body.hipW + 0.075 * k) * (T.hipK ?? 1), body.bellyD * (T.hipDK ?? 1));
  // 衣摆沿大腿平均方向下垂
  const tdL = norm(sub(legL.kn, legL.hip)), tdR = norm(sub(legR.kn, legR.hip));
  const td = norm(add(add(tdL, tdR), [0, -0.6, 0]));
  const hemLen = body.hemLen * (T.hemLen ?? 1);
  if (hemLen > 0.01) {
    const hc = addScaled(pelvis, td, hemLen);
    // 两条腿分开时衣摆被撑开
    const spread = Math.abs(dot(sub(legL.kn, legR.kn), fr.f));
    ring(hc, fr.r, fr.f, body.hemW * (T.hemK ?? 1), body.hemD * (T.hemDK ?? 1) + spread * 0.35);
    return { rings, hem: hc, td };
  }
  return { rings, hem: pelvis, td };
}

function drawShoe(ctx, leg, body, look, P) {
  const a = P(leg.an); const s = a[2];
  const dir = [Math.sin(leg.yaw), 0, Math.cos(leg.yaw)];
  const heelLift = leg.heel; // 0..1 脚跟抬起
  const heel = addScaled(leg.an, dir, -0.035 * body.scale); heel[1] = leg.an[1] - body.ankle * 0.55 + heelLift * 0.05 * body.scale;
  const toe = addScaled(leg.an, dir, body.footL * 0.78); toe[1] = leg.an[1] - body.ankle * 0.75 - heelLift * 0.02 * body.scale;
  const h = P(heel), t = P(toe);
  // 朝向观众时脚尖略向下画
  t[1] += dir[2] * 0.035 * s * body.scale;
  ctx.strokeStyle = look.shoe; ctx.lineCap = 'round'; ctx.lineWidth = 0.082 * s * body.scale;
  ctx.beginPath(); ctx.moveTo(h[0], h[1]); ctx.lineTo(t[0], t[1]); ctx.stroke();
}

function drawHand(ctx, arm, body, look, P, grip, opt = {}) {
  const w = P(arm.wr);
  const fd = norm(sub(arm.wr, arm.el));
  const c = P(addScaled(arm.wr, fd, body.hand * 0.75));
  ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(Math.atan2(c[1] - w[1], c[0] - w[0]) || Math.atan2(-(fd[1]), fd[0]));
  ctx.fillStyle = look.glove || look.skin;
  const r = body.hand * w[2]; const ts = opt.thumbSign || 1; const shape = opt.shape || 'relaxed';
  const el = (x, y, rx, ry, rot = 0) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, TAU); ctx.fill(); };
  if (shape === 'fist') { el(0, 0, r * 0.98, r * 0.95); el(r * 0.25, ts * -r * 0.55, r * 0.5, r * 0.36, ts * 0.3); }
  else if (shape === 'open') {
    el(-r * 0.1, 0, r * 0.95, r * 0.9);
    for (const a of [-0.5, -0.17, 0.17, 0.5]) { ctx.save(); ctx.rotate(a); el(r * 1.2, 0, r * 0.62, r * 0.23); ctx.restore(); }
    ctx.save(); ctx.rotate(ts * -1.15); el(r * 1.0, 0, r * 0.55, r * 0.27); ctx.restore();
  } else if (shape === 'point') {
    el(0, 0, r * 0.95, r * 0.9); ctx.save(); ctx.rotate(ts * -0.12); el(r * 1.25, 0, r * 0.85, r * 0.26); ctx.restore(); el(r * 0.2, ts * -r * 0.6, r * 0.45, r * 0.32, ts * 0.3);
  } else if (shape === 'flat') {
    el(r * 0.25, 0, r * 1.4, r * 0.62); ctx.save(); ctx.rotate(ts * -0.75); el(r * 0.85, 0, r * 0.55, r * 0.27); ctx.restore();
  } else {
    el(0, 0, r * (1.15 - 0.2 * grip), r * 0.92);
    el(-r * 0.15, ts * -r * 0.75, r * 0.5, r * 0.34, ts * -0.5);
  }
  ctx.restore();
}

// ---------- 服装的可选部件（都由 look 里的字段开启；不写就不画） ----------
const mix3w = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// 肢体从根部起的前 u 段（0..1，按 上段/下段 各占一半）
function limbCut(a, b, c, W, u) {
  u = clamp(u);
  if (u <= 0.5) return { pts: [a, mix3w(a, b, u * 2)], w: [W[0], lerp(W[0], W[1], u * 2)] };
  return { pts: [a, b, mix3w(b, c, u * 2 - 1)], w: [W[0], W[1], lerp(W[1], W[2], u * 2 - 1)] };
}
// 沿肢体的细条纹（look.limbStripe:{color,w,off}）：睡衣、运动服的侧条
function limbStripes(ctx, pts, k, S, P) {
  const q = pts.map(P); ctx.strokeStyle = S.color; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = (S.w ?? 0.011) * k * q[0][2];
  for (const o of S.off ?? [-0.022, 0.022]) { ctx.beginPath(); for (let i = 0; i < q.length; i++) { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)]; const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; const x = q[i][0] - (dy / l) * o * k * q[i][2], y = q[i][1] + (dx / l) * o * k * q[i][2]; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
}
// 短袖 / 卷袖（look.sleeveLen<1）与披肩盖住的上臂（look.shawl）
function armCloth(ctx, arm, k, look, P) {
  const W = [0.055 * k, 0.047 * k, 0.04 * k]; const col = look.sleeve || look.coat; const L = look.sleeveLen ?? 1;
  if (L < 1) {
    limb(ctx, [arm.sh, arm.el, arm.wr], [W[0] * 0.9, W[1] * 0.9, W[2] * 0.92], look.armCol || look.skin, P);
    const c = limbCut(arm.sh, arm.el, arm.wr, W, L); limb(ctx, c.pts, c.w, col, P);
    const n = c.pts.length, e = c.pts[n - 1], d = norm(sub(e, c.pts[n - 2])), we = c.w[n - 1] * 1.08;
    limb(ctx, [addScaled(e, d, -0.022 * k), e], [we, we], look.cuff || look.coatDark, P);
  } else {
    limb(ctx, [arm.sh, arm.el, arm.wr], W, col, P);
    if (look.limbStripe) { paperShadow(ctx, 0, false); limbStripes(ctx, [arm.sh, arm.el, arm.wr], k, look.limbStripe, P); paperShadow(ctx, P(arm.wr)[2]); }
    const fd = norm(sub(arm.wr, arm.el));
    limb(ctx, [addScaled(arm.wr, fd, -0.02 * k), addScaled(arm.wr, fd, 0.005 * k)], [0.046 * k, 0.046 * k], look.cuff || look.coatDark, P);
  }
  if (look.shawl) { const c = limbCut(arm.sh, arm.el, arm.wr, W, look.shawl.arm ?? 0.42); limb(ctx, c.pts, c.w.map((x) => x * 1.13), look.shawl.color, P); }
}
// 短裤 / 裙下的腿（look.pantLen<1：其余露出 look.legCol||skin）与袜子（look.sock:{color,len}）
function legCloth(ctx, leg, k, look, P) {
  const W = [0.058 * k, 0.05 * k, 0.04 * k]; const L = look.pantLen ?? 1;
  if (L >= 1) { limb(ctx, [leg.hip, leg.kn, leg.an], W, look.pants, P); if (look.limbStripe) { paperShadow(ctx, 0, false); limbStripes(ctx, [leg.hip, leg.kn, leg.an], k, look.limbStripe, P); paperShadow(ctx, P(leg.an)[2]); } return; }
  limb(ctx, [leg.hip, leg.kn, leg.an], [W[0], W[1] * 0.92, W[2] * 0.92], look.legCol || look.skin, P);
  if (look.sock) { const u = look.sock.len ?? 0.3; limb(ctx, [mix3w(leg.an, leg.kn, u), leg.an], [lerp(W[2], W[1], u) * 0.97, W[2]], look.sock.color, P); }
  if (L > 0.01) { const c = limbCut(leg.hip, leg.kn, leg.an, W, L); limb(ctx, c.pts, c.w.map((x, i) => (i === c.w.length - 1 ? x * 1.1 : x)), look.pants, P); }
}
// 腰部一圈里朝向观众的那半圈（腰带、围裙系带）
function waistArc(ctx, body, look, sk, P, color, lw, up = 0.4) {
  const T = look.torso || {}; const c = addScaled(sk.pelvis, sk.s1, body.spine1 * up); const r = sk.fr.r, f = sk.fr.f;
  const w = body.waistW * (T.waistK ?? 1) * 1.25, d = body.bellyD * (T.bellyK ?? 1) * 1.08;
  const toCam = norm(sub(P.pos || [c[0], c[1], c[2] + 13], c)); // 相机方向（没有相机位置时按正前方）
  const ph = Math.atan2(dot(f, toCam) * d, dot(r, toCam) * w);
  ctx.beginPath();
  for (let i = 0; i <= 12; i++) { const a = ph - Math.PI / 2 + (i / 12) * Math.PI; const q = P(add(c, add(mul(r, Math.cos(a) * w), mul(f, Math.sin(a) * d)))); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'butt'; ctx.stroke();
}
// 躯干上的细节（在躯干轮廓的裁剪内画）：条纹 / 内搭（V 领、敞怀）/ 披肩 / 腰带 / 围裙 / 帽绳
function torsoExtras(ctx, body, look, sk, P, hem, sAt) {
  const cf = sk.chestFr.f, cr = sk.chestFr.r, ff = sk.fr.f, fr = sk.fr.r, k = body.scale, T = look.torso || {};
  const vis = cf[2]; const poly = (pts) => { ctx.beginPath(); pts.forEach((w, i) => { const q = P(w); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); };
  const off = (c, a, x, b, y) => add(c, add(mul(a, x), mul(b, y)));
  const chestC = addScaled(sk.chest, sk.s2, body.spine2 * 0.25), waistC = addScaled(sk.pelvis, sk.s1, body.spine1 * 0.4);
  const dC = body.chestD * (T.chestDK ?? 1), dW = body.bellyD * (T.bellyK ?? 1), dH = hem === sk.pelvis ? body.bellyD * (T.hipDK ?? 1) : body.hemD * (T.hemDK ?? 1);
  const neckF = off(sk.neck, cf, body.chestD * 0.6, sk.s2, -0.012 * k), chestF = addScaled(chestC, cf, dC), waistF = addScaled(waistC, ff, dW), hemF = addScaled(hem, ff, dH);
  if (look.stripes) {
    const S = look.stripes, n = S.n ?? 5; const a = P(sk.shC), b = P(hem); const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    ctx.strokeStyle = rgba(S.color, S.alpha ?? 1); ctx.lineWidth = (S.w ?? 0.022) * k * sAt; ctx.lineCap = 'butt';
    if (S.dir === 'v') { // 竖条：以前襟中线为基准等距排开，转身时条纹跟着滑动
      const c0 = P(chestC), c1 = P(chestF); const o0 = (c1[0] - c0[0]) * nx + (c1[1] - c0[1]) * ny, gap = (S.gap ?? 0.05) * k * sAt;
      for (let j = -8; j <= 8; j++) { const o = (((o0 + (j + 0.5) * gap) % (17 * gap)) + 17 * gap) % (17 * gap) - 8.5 * gap; ctx.beginPath(); ctx.moveTo(a[0] + nx * o - dx, a[1] + ny * o - dy); ctx.lineTo(b[0] + nx * o + dx, b[1] + ny * o + dy); ctx.stroke(); }
    } else for (let i = 0; i < n; i++) { const u = (S.from ?? 0.12) + ((S.to ?? 0.95) - (S.from ?? 0.12)) * (i / (n - 1 || 1)); const x = a[0] + dx * u, y = a[1] + dy * u; ctx.beginPath(); ctx.moveTo(x - nx * 400, y - ny * 400); ctx.quadraticCurveTo(x, y + 0.012 * sAt, x + nx * 400, y + ny * 400); ctx.stroke(); }
  }
  if (look.inner && vis > -0.2) {
    const I = look.inner; const tw = (I.top ?? 0.055) * k; ctx.globalAlpha = clamp((vis + 0.2) * 4);
    const nL = addScaled(neckF, cr, -tw), nR = addScaled(neckF, cr, tw); let edge;
    if (I.open) {
      const m = (I.mid ?? 0.03) * k, bt = (I.bot ?? I.mid ?? 0.03) * k;
      const L = [nL, addScaled(chestF, cr, -m), addScaled(waistF, fr, -m), addScaled(hemF, fr, -bt)], Rr = [nR, addScaled(chestF, cr, m), addScaled(waistF, fr, m), addScaled(hemF, fr, bt)];
      poly([...L, ...[...Rr].reverse()]); edge = [L, Rr];
    } else {
      const dp = I.depth ?? 0.5; const apex = dp <= 0.5 ? mix3w(neckF, chestF, dp * 2) : mix3w(chestF, waistF, dp * 2 - 1);
      poly([nL, nR, apex]); edge = [[nL, apex], [nR, apex]];
    }
    ctx.fillStyle = I.color; ctx.fill();
    if (I.lapel) { ctx.strokeStyle = I.lapel; ctx.lineWidth = (I.lapelW ?? 0.022) * k * sAt; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; for (const e of edge) { ctx.beginPath(); e.forEach((w, i) => { const q = P(w); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.stroke(); } }
    ctx.globalAlpha = 1;
  }
  if (look.hood && look.hood.strings && vis > 0.05) {
    ctx.globalAlpha = clamp(vis * 3); ctx.strokeStyle = look.hood.strings; ctx.lineWidth = 0.011 * k * sAt; ctx.lineCap = 'round';
    for (const sg of [-1, 1]) { const a = P(off(neckF, cr, sg * 0.028 * k, sk.s2, -0.01 * k)), b = P(off(chestF, cr, sg * 0.036 * k, sk.s2, 0.035 * k)); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  if (look.shawl) {
    const S = look.shawl; const sw = body.shW * 1.6, up = 0.07 * k; const L = off(sk.shC, cr, -sw, sk.s2, up), Rr = off(sk.shC, cr, sw, sk.s2, up);
    const ln = S.len ?? 0.35; const near = cr[2] >= 0 ? 1 : -1, main = vis >= 0 ? 1 : -1;
    const tri = (sg) => {
      ctx.save();
      if (sg !== main) { // 背向观众的那一片只在"侧缝"之外露出来
        const A = P(addScaled(sk.shC, cr, near * body.shW)), B = P(addScaled(sk.pelvis, fr, near * (body.hipW + 0.075 * k))), C = P(addScaled(chestC, cf, main * dC));
        const ex = B[0] - A[0], ey = B[1] - A[1], el = Math.hypot(ex, ey) || 1; let nx = -ey / el, ny = ex / el; if ((C[0] - A[0]) * nx + (C[1] - A[1]) * ny > 0) { nx = -nx; ny = -ny; }
        const tx = ex / el, ty = ey / el, M = 4000; ctx.beginPath(); ctx.moveTo(A[0] - tx * M, A[1] - ty * M); ctx.lineTo(B[0] + tx * M, B[1] + ty * M); ctx.lineTo(B[0] + tx * M + nx * M, B[1] + ty * M + ny * M); ctx.lineTo(A[0] - tx * M + nx * M, A[1] - ty * M + ny * M); ctx.closePath(); ctx.clip();
      }
      const apex = ln <= 0.5 ? mix3w(addScaled(chestC, cf, sg * dC), addScaled(waistC, ff, sg * dW), ln * 2) : mix3w(addScaled(waistC, ff, sg * dW), addScaled(hem, ff, sg * dH), ln * 2 - 1); poly([L, Rr, addScaled(apex, cr, 0.02 * k), addScaled(apex, cr, -0.02 * k)]); ctx.fillStyle = S.color; ctx.fill(); if (S.dark) { ctx.strokeStyle = S.dark; ctx.lineWidth = 0.014 * k * sAt; ctx.lineJoin = 'round'; ctx.stroke(); }
      ctx.restore();
    };
    tri(-main); tri(main);
  }
  if (look.belt) {
    const B = look.belt; waistArc(ctx, body, look, sk, P, B.color, (B.w ?? 0.034) * k * sAt, B.up ?? 0.4);
    if (B.buckle && ff[2] > 0.15) { const q = P(addScaled(addScaled(sk.pelvis, sk.s1, body.spine1 * (B.up ?? 0.4)), ff, dW * 1.02)); const s = k * sAt; ctx.fillStyle = B.buckle; ctx.globalAlpha = clamp(ff[2] * 3); ctx.fillRect(q[0] - 0.021 * s, q[1] - 0.023 * s, 0.042 * s, 0.046 * s); ctx.globalAlpha = 1; }
  }
  if (look.apron) {
    const A = look.apron; const tie = A.tie || A.dark || A.color;
    waistArc(ctx, body, look, sk, P, tie, 0.02 * k * sAt, 0.42);
    if (ff[2] < -0.15) { // 背后的蝴蝶结
      const q = P(addScaled(addScaled(sk.pelvis, sk.s1, body.spine1 * 0.42), ff, -dW * 1.02)); const s = k * sAt; ctx.fillStyle = tie; ctx.globalAlpha = clamp(-ff[2] * 3);
      for (const sg of [-1, 1]) { ctx.beginPath(); ctx.ellipse(q[0] + sg * 0.03 * s, q[1] - 0.004 * s, 0.032 * s, 0.017 * s, sg * -0.35, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[0] + sg * 0.012 * s, q[1] + 0.07 * s); ctx.lineTo(q[0] + sg * 0.034 * s, q[1] + 0.065 * s); ctx.closePath(); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    if (vis > -0.25) {
      const bw = (A.bibW ?? 0.07) * k, ww = body.waistW * (T.waistK ?? 1) * (A.w ?? 0.85), hw = (hem === sk.pelvis ? ww : body.hemW * (T.hemK ?? 1)) * (A.w ?? 0.85);
      const bibC = addScaled(addScaled(sk.chest, sk.s2, body.spine2 * (A.top ?? 0.5)), cf, body.chestD * 0.98); const botF = mix3w(waistF, hemF, A.len ?? 0.93);
      ctx.globalAlpha = clamp((vis + 0.25) * 4);
      if (A.bib !== false) { // 挂脖带
        ctx.strokeStyle = tie; ctx.lineWidth = 0.016 * k * sAt; ctx.lineCap = 'round';
        for (const sg of [-1, 1]) { const a = P(addScaled(bibC, cr, sg * bw * 0.85)), b = P(off(sk.neck, cr, sg * 0.05 * k, cf, body.chestD * 0.3)); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      }
      const pts = A.bib !== false
        ? [addScaled(bibC, cr, -bw), addScaled(bibC, cr, bw), addScaled(waistF, fr, bw * 1.1), addScaled(waistF, fr, ww), addScaled(botF, fr, hw), addScaled(botF, fr, -hw), addScaled(waistF, fr, -ww), addScaled(waistF, fr, -bw * 1.1)]
        : [addScaled(waistF, fr, ww), addScaled(botF, fr, hw), addScaled(botF, fr, -hw), addScaled(waistF, fr, -ww)];
      poly(pts); ctx.fillStyle = A.color; ctx.strokeStyle = A.color; ctx.lineWidth = 0.02 * k * sAt; ctx.lineJoin = 'round'; ctx.stroke(); ctx.fill();
      if (A.dark) { ctx.strokeStyle = A.dark; ctx.lineWidth = 0.009 * k * sAt; poly(pts); ctx.stroke(); }
      if (A.pocket) { const pc = mix3w(waistF, botF, 0.42), pw = 0.05 * k, d = norm(sub(botF, waistF)); poly([addScaled(pc, fr, -pw), addScaled(pc, fr, pw), off(pc, fr, pw * 0.9, d, 0.065 * k), off(pc, fr, -pw * 0.9, d, 0.065 * k)]); ctx.fillStyle = A.pocket === true ? (A.dark || A.color) : A.pocket; ctx.fill(); }
      ctx.globalAlpha = 1;
    }
  }
}
// 裙子：从胯到裙摆的一个筒（在躯干之前画，上衣压住裙腰）
function drawSkirt(ctx, body, look, sk, P, sAt) {
  const S = look.skirt, k = body.scale; const { fr, pelvis, legL, legR } = sk; const pts = [];
  const ring = (c, w, d, n = 12) => { const o = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; o.push(add(c, add(mul(fr.r, Math.cos(a) * w), mul(fr.f, Math.sin(a) * d)))); } return o; };
  const td = norm(add(add(norm(sub(legL.kn, legL.hip)), norm(sub(legR.kn, legR.hip))), [0, -(S.hang ?? 0.9), 0]));
  const spread = Math.abs(dot(sub(legL.kn, legR.kn), fr.f)); const len = (S.len ?? 0.3) * k;
  const top = ring(addScaled(pelvis, sk.s1, 0.05 * k), (body.hipW + 0.07 * k) * (S.topK ?? 1), body.bellyD * 0.92 * (S.topK ?? 1));
  const hc = addScaled(pelvis, td, len); const bw = (S.w ?? 0.2) * k, bd = (S.d ?? 0.16) * k + spread * 0.4; const bot = ring(hc, bw, bd);
  const hull = convexHull([...top, ...bot].map((w) => { const q = P(w); return [q[0], q[1]]; }));
  paperShadow(ctx, sAt); ctx.beginPath(); smoothClosed(ctx, hull); ctx.fillStyle = S.color; ctx.fill(); paperShadow(ctx, 0, false);
  ctx.save(); ctx.beginPath(); smoothClosed(ctx, hull); ctx.clip();
  const a = P(pelvis), b = P(hc); const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]); g.addColorStop(0, 'rgba(0,0,10,0.16)'); g.addColorStop(0.35, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,10,0.14)'); ctx.fillStyle = g; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
  if (S.dark) { // 褶：从裙腰到裙摆的几条线（只画朝向观众的）
    ctx.strokeStyle = S.dark; ctx.lineWidth = 0.008 * k * sAt; ctx.lineCap = 'round'; const n = S.pleats ?? 5;
    for (let i = 0; i < n * 2; i++) { const a2 = ((i + 0.5) / (n * 2)) * TAU; const nz = fr.r[2] * Math.cos(a2) + fr.f[2] * Math.sin(a2); if (nz < 0.1) continue; const p = P(add(pelvis, add(mul(fr.r, Math.cos(a2) * 0.09 * k), mul(fr.f, Math.sin(a2) * 0.08 * k)))), q = P(add(hc, add(mul(fr.r, Math.cos(a2) * bw), mul(fr.f, Math.sin(a2) * bd)))); ctx.globalAlpha = clamp(nz * 2); ctx.beginPath(); ctx.moveTo(lerp(p[0], q[0], 0.3), lerp(p[1], q[1], 0.3)); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
// 卫衣帽（放下来堆在颈后）
function drawHood(ctx, body, look, sk, P, sAt) {
  const Hd = look.hood, k = body.scale; const cf = sk.chestFr.f;
  const c = P(add(addScaled(sk.neck, cf, -body.chestD * (Hd.back ?? 0.7)), mul(sk.s2, (Hd.up ?? -0.005) * k))); const s = c[2] * k;
  const tilt = Math.atan2(sk.chestFr.r[1], Math.abs(sk.chestFr.r[0]) + 1e-3) * 0.5;
  paperShadow(ctx, sAt); ctx.beginPath(); ctx.ellipse(c[0], c[1], (Hd.rx ?? 0.125) * s, (Hd.ry ?? 0.08) * s, -tilt, 0, TAU); ctx.fillStyle = Hd.color; ctx.fill(); paperShadow(ctx, 0, false);
  if (cf[2] < 0 && Hd.dark) { ctx.strokeStyle = Hd.dark; ctx.lineWidth = 0.012 * s; ctx.beginPath(); ctx.ellipse(c[0], c[1] - 0.012 * s, (Hd.rx ?? 0.125) * s * 0.72, (Hd.ry ?? 0.08) * s * 0.55, -tilt, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); }
}

// 画整个角色。props: [{hand:'L'|'R', draw(ctx, P, anchorWorld, armDir)}]
export function drawPuppet(ctx, body, look, sk, P, face, opt = {}) {
  sk.headR = body.headR;
  const cz = (w) => w[2];
  const torsoZ = (sk.chest[2] + sk.pelvis[2]) / 2;
  const parts = [];
  const k = body.scale;
  const sAt = P(sk.pelvis)[2];
  const kl = k * (body.legK ?? 1), ka = k * (body.armK ?? 1); // 腿/臂的粗细系数（体型数据里可选）

  const legPart = (leg, name) => ({ name, z: (leg.kn[2] + leg.an[2]) / 2 - 10, draw: () => {
    paperShadow(ctx, sAt);
    if ((look.pantLen != null && look.pantLen < 1) || look.limbStripe) legCloth(ctx, leg, kl, look, P); else
    limb(ctx, [leg.hip, leg.kn, leg.an], [0.058 * kl, 0.05 * kl, 0.04 * kl], look.pants, P);
    drawShoe(ctx, leg, body, look, P);
    paperShadow(ctx, 0, false);
  } });
  parts.push(legPart(sk.legL, 'legL'), legPart(sk.legR, 'legR'));

  const armPart = (arm, name, grip, side) => {
    const key = (arm.el[2] + arm.wr[2] * 1.4) / 2.4;
    const front = key >= torsoZ - 0.03 * k;
    // 手举到脸前才盖住头；否则头压在肩/上臂之上
    const overHead = front && arm.wr[1] > sk.neck[1] + 0.02 * k && arm.wr[2] > sk.head[2] - 0.05 * k;
    return { name, z: front ? (overHead ? torsoZ + 3 + key * 0.01 : torsoZ + 0.5 + key * 0.01) : key - 5, draw: () => {
      paperShadow(ctx, sAt);
      const held = opt.props && opt.props.filter((p) => p.hand === side && !p.top);
      if (held) for (const h of held) if (h.under) h.draw(ctx, P, arm);
      if (look.sleeveLen != null || look.shawl || look.limbStripe) armCloth(ctx, arm, ka, look, P); else {
      limb(ctx, [arm.sh, arm.el, arm.wr], [0.055 * ka, 0.047 * ka, 0.04 * ka], look.sleeve || look.coat, P);
      // 袖口
      const fd = norm(sub(arm.wr, arm.el));
      limb(ctx, [addScaled(arm.wr, fd, -0.02 * k), addScaled(arm.wr, fd, 0.005 * k)], [0.046 * ka, 0.046 * ka], look.cuff || look.coatDark, P);
      }
      if (held) for (const h of held) if (!h.under) h.draw(ctx, P, arm);
      drawHand(ctx, arm, body, look, P, grip, { thumbSign: side === 'R' ? 1 : -1, shape: side === 'R' ? opt.shapeR : opt.shapeL });
      paperShadow(ctx, 0, false);
    } };
  };
  parts.push(armPart(sk.armL, 'armL', opt.gripL ?? 0.3, 'L'), armPart(sk.armR, 'armR', opt.gripR ?? 0.3, 'R'));

  parts.push({ name: 'torso', z: torsoZ, draw: () => {
    const { rings, hem } = torsoRings(body, sk, look);
    const hull = convexHull(rings.map((w) => { const q = P(w); return [q[0], q[1]]; }));
    paperShadow(ctx, sAt);
    ctx.beginPath(); smoothClosed(ctx, hull); ctx.fillStyle = look.coat; ctx.fill();
    paperShadow(ctx, 0, false);
    // 衣服细节：门襟线与扣子（正面可见时）
    const cf = sk.chestFr.f; const vis = cf[2];
    ctx.save(); ctx.beginPath(); smoothClosed(ctx, hull); ctx.clip();
    // 下半部压暗一点，给体积
    const top = P(sk.shC), bot = P(hem);
    const g = ctx.createLinearGradient(top[0], top[1], bot[0], bot[1]); g.addColorStop(0, 'rgba(255,255,255,0.07)'); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,10,0.2)');
    ctx.fillStyle = g; ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
    if (look.placket && vis > 0.05) {
      const a = P(addScaled(addScaled(sk.chest, sk.s2, body.spine2 * 0.75), cf, body.chestD * 0.95));
      const b = P(addScaled(addScaled(sk.pelvis, sk.s1, body.spine1 * 0.3), sk.fr.f, body.bellyD * 1.0));
      const c = P(addScaled(hem, sk.fr.f, body.hemD * 0.98));
      ctx.globalAlpha = clamp(vis * 3);
      ctx.strokeStyle = look.coatDark; ctx.lineWidth = 0.012 * sAt; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(b[0], b[1], c[0], c[1]); ctx.stroke();
      if (look.buttons) for (const u of [0.3, 0.62]) {
        const x = lerp(lerp(a[0], b[0], u), lerp(b[0], c[0], u), u), y = lerp(lerp(a[1], b[1], u), lerp(b[1], c[1], u), u);
        const side = sk.chestFr.r[0] > 0 ? 1 : -1;
        ctx.beginPath(); ctx.arc(x - side * 0.03 * sAt * Math.abs(sk.chestFr.r[0]), y, 0.013 * sAt, 0, TAU); ctx.fillStyle = look.button || look.coatDark; ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    torsoExtras(ctx, body, look, sk, P, hem, sAt);
    ctx.restore();
    // 脖子
    limb(ctx, [sk.neck, addScaled(sk.neckTop, sk.headFr.u, body.headR * 0.2)], [0.045 * k, 0.045 * k], look.skinShade, P);
    // 衣领
    if (look.collar) {
      const n = P(addScaled(sk.neck, sk.s2, -0.005 * k));
      ctx.beginPath(); ctx.ellipse(n[0], n[1], 0.082 * sAt * k * (look.collarW ?? 1), 0.04 * sAt * k * (look.collarH ?? 1), 0, 0, TAU); ctx.fillStyle = look.collar; ctx.fill();
    }
  } });

  parts.push({ name: 'head', z: torsoZ + 1 + (sk.headFr.f[2] > -0.2 ? 0 : 0), draw: () => {
    drawHead(ctx, look, sk, P, face, opt);
  } });

  if (look.scarf) {
    const S = look.scarf; const cf = sk.chestFr.f, cr = sk.chestFr.r;
    // 垂下的一端：挂在身体前侧偏一边，带滞后（在胸前的手之下）
    parts.push({ name: 'scarfTail', z: torsoZ + 0.3, draw: () => {
      const anchor = add(sk.neck, add(mul(cf, body.chestD * 0.85), mul(cr, -0.05 * k)));
      const lag = opt.lag || [0, 0, 0]; const tailLen = S.tail * k;
      const mid = add(anchor, [(-lag[0]) * 0.05, -tailLen * 0.5, (-lag[2]) * 0.05]);
      const end = add(anchor, [(-lag[0]) * 0.16 + (opt.wind || 0) * 0.03, -tailLen + Math.abs(lag[0]) * 0.03, (-lag[2]) * 0.12]);
      paperShadow(ctx, sAt); if (cf[2] > -0.75) limb(ctx, [anchor, mid, end], [0.04 * k, 0.043 * k, 0.046 * k], S.color, P); paperShadow(ctx, 0, false);
    } });
    // 围在脖子上的一圈（压住下巴）
    parts.push({ name: 'scarf', z: torsoZ + (sk.headFr.f[2] > -0.5 ? 2 : 0.5), draw: () => {
      const n = P(addScaled(sk.neck, sk.s2, 0.012 * k)); const s = n[2] * k;
      paperShadow(ctx, sAt); ctx.beginPath(); ctx.ellipse(n[0], n[1], 0.105 * s, 0.062 * s, 0, 0, TAU); ctx.fillStyle = S.color; ctx.fill(); paperShadow(ctx, 0, false);
      ctx.strokeStyle = S.dark; ctx.lineWidth = 0.01 * s; ctx.beginPath(); ctx.ellipse(n[0], n[1] + 0.012 * s, 0.085 * s, 0.03 * s, 0, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    } });
  }

  // 可选部件：裙子 / 卫衣帽 / 脑后的长发与马尾
  if (look.skirt) parts.push({ name: 'skirt', z: torsoZ - 0.02, draw: () => drawSkirt(ctx, body, look, sk, P, sAt) });
  if (look.hood) parts.push({ name: 'hood', z: sk.chestFr.f[2] >= 0 ? torsoZ - 0.1 : torsoZ + 0.45, draw: () => drawHood(ctx, body, look, sk, P, sAt) });
  const hairBehind = sk.headFr.f[2] >= 0;
  if (look.hair.long) parts.push({ name: 'hairLong', z: hairBehind ? torsoZ - 0.2 : torsoZ + 1.2, draw: () => drawHairBack(ctx, look, sk, P, opt, 'long') });
  for (const T of look.hair.tails || (look.hair.tail ? [look.hair.tail] : [])) {
    const tp = tailPts(T, sk, opt.hairLag || [0, 0]); const inFront = (tp[2][2] + tp[3][2]) / 2 > sk.chest[2] + 0.02 * k;
    parts.push({ name: 'hairTail', z: inFront ? (hairBehind ? torsoZ + 0.48 : torsoZ + 1.2) : torsoZ - 0.2, draw: () => drawHairBack(ctx, look, sk, P, opt, T) });
  }

  parts.sort((a, b) => a.z - b.z);
  // 头/围巾相对躯干的顺序固定在后面（已通过 z 偏移实现）
  for (const p of parts) p.draw();
  // 举过头顶的道具（伞）画在最上层
  if (opt.props) for (const h of opt.props) if (h.top) h.draw(ctx, P, h.hand === 'R' ? sk.armR : sk.armL);
}
