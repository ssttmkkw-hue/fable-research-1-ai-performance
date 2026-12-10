// 道具库：每种道具是一个在"米"为单位的局部坐标里绘制的纸片。位置/归属由导演层的道具轨决定。
import { sub, norm, addScaled, TAU, clamp, lerp } from './math.js';
const mix = (a, b, k) => { const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); const A = p(a), B = p(b); return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * k).toString(16).padStart(2, '0')).join(''); };

const sh = (ctx, on = true) => { if (on) { ctx.shadowColor = 'rgba(8,10,30,0.35)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2; } else { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; } };
const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); };

// grip: 手里拿着时相对手腕的摆法 { k: 沿前臂伸出的距离(×手长), rot: 基础转角, follow: 跟随前臂转动的比例, dy: 垂直偏移(米), under: 画在手的下面 }
export const PROPS = {
  envelope: {
    name: '信封', size: 0.21, grip: { k: 1.5, rot: 0.3, follow: 0.35, under: true },
    draw(ctx, st) {
      const w = 0.21, h = 0.135; sh(ctx); ctx.fillStyle = '#f1e7cf'; ctx.fillRect(-w / 2, -h / 2, w, h); sh(ctx, false);
      ctx.strokeStyle = 'rgba(150,120,80,0.55)'; ctx.lineWidth = 0.008; ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(0, h * 0.08); ctx.lineTo(w / 2, -h / 2); ctx.stroke();
      ctx.fillStyle = '#c9463a'; ctx.fillRect(w * 0.22, -h * 0.34, w * 0.17, h * 0.3);
      if (st.open) { ctx.fillStyle = '#f7b955'; ctx.fillRect(-w * 0.3, -h / 2 - h * 0.42 * st.open, w * 0.5, h * 0.44 * st.open + 0.002); ctx.fillStyle = '#c9463a'; ctx.fillRect(-w * 0.3, -h / 2 - h * 0.42 * st.open, w * 0.5, h * 0.09 * st.open); }
    },
  },
  ticket: {
    name: '车票', size: 0.16, grip: { k: 1.4, rot: -0.2, follow: 0.3, under: true },
    draw(ctx, st) {
      const w = 0.16, h = 0.085; sh(ctx); ctx.fillStyle = st.color || '#f7c66b'; rr(ctx, -w / 2, -h / 2, w, h, 0.008); ctx.fill(); sh(ctx, false);
      ctx.fillStyle = '#c9463a'; ctx.fillRect(-w / 2, -h / 2, w, h * 0.24);
      ctx.fillStyle = 'rgba(70,45,30,0.75)'; ctx.fillRect(-w * 0.38, -h * 0.08, w * 0.3, h * 0.13); ctx.fillRect(w * 0.08, -h * 0.08, w * 0.3, h * 0.13);
      ctx.fillRect(-w * 0.04, -h * 0.04, w * 0.08, h * 0.05); ctx.fillStyle = 'rgba(70,45,30,0.4)'; ctx.fillRect(-w * 0.38, h * 0.2, w * 0.76, h * 0.07);
      if (st.crumple) { ctx.strokeStyle = 'rgba(120,80,40,0.35)'; ctx.lineWidth = 0.004; ctx.beginPath(); ctx.moveTo(-w * 0.2, -h / 2); ctx.lineTo(-w * 0.05, h / 2); ctx.moveTo(w * 0.25, -h / 2); ctx.lineTo(w * 0.12, h / 2); ctx.stroke(); }
    },
  },
  letter: {
    name: '信纸', size: 0.2, grip: { k: 1.4, rot: 0.1, follow: 0.3, under: true },
    draw(ctx, st) { const w = 0.17, h = 0.22; sh(ctx); ctx.fillStyle = st.color || '#f4efe2'; ctx.fillRect(-w / 2, -h / 2, w, h); sh(ctx, false); ctx.fillStyle = 'rgba(60,60,90,0.45)'; for (let i = 0; i < 6; i++) ctx.fillRect(-w * 0.36, -h * 0.34 + i * h * 0.12, w * (i === 5 ? 0.4 : 0.72), h * 0.03); },
  },
  photo: {
    name: '照片', size: 0.14, grip: { k: 1.4, rot: 0.1, follow: 0.3, under: true },
    draw(ctx, st) { const w = 0.13, h = 0.15; sh(ctx); ctx.fillStyle = '#f6f2e8'; ctx.fillRect(-w / 2, -h / 2, w, h); sh(ctx, false); ctx.fillStyle = '#7a8fa8'; ctx.fillRect(-w * 0.4, -h * 0.42, w * 0.8, h * 0.66); ctx.fillStyle = '#e9c9a8'; ctx.beginPath(); ctx.arc(-w * 0.12, -h * 0.12, w * 0.12, 0, TAU); ctx.arc(w * 0.15, -h * 0.08, w * 0.1, 0, TAU); ctx.fill(); },
  },
  suitcase: {
    name: '行李箱', size: 0.46, big: 0.2, upright: true, grip: { k: 0.6, rot: 0, follow: 0, dy: -0.27, under: true }, ground: 0.23,
    draw(ctx) {
      const w = 0.34, h = 0.46; sh(ctx); ctx.fillStyle = '#7b4a3a'; rr(ctx, -w / 2, -h / 2, w, h, 0.04); ctx.fill(); sh(ctx, false);
      ctx.fillStyle = '#5e372b'; ctx.fillRect(-w / 2, -h / 2 + 0.13, w, 0.03); ctx.fillRect(-w / 2, -h / 2 + 0.3, w, 0.03);
      ctx.strokeStyle = '#3a221b'; ctx.lineWidth = 0.025; ctx.beginPath(); ctx.moveTo(-0.05, -h / 2); ctx.quadraticCurveTo(0, -h / 2 - 0.1, 0.05, -h / 2); ctx.stroke();
      ctx.fillStyle = '#d7b46a'; for (const k of [-0.11, 0.08]) ctx.fillRect(k, -h / 2 + 0.06, 0.03, 0.05);
    },
  },
  umbrella: {
    name: '伞', size: 1.0, big: 0.75, upright: true, top: true, grip: { k: 0.9, rot: 0, follow: 0, dy: 0, under: false },
    draw(ctx, st) {
      const open = st.open ?? 1; const col = st.color || '#d9503f', dark = st.dark || '#a8362b';
      // 伞柄（从手往上）
      ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = 0.022; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0.1); ctx.lineTo(0, -0.62); ctx.stroke();
      ctx.beginPath(); ctx.arc(0.035, 0.1, 0.035, 0, Math.PI); ctx.stroke();
      const R = lerp(0.1, 0.58, open), top = -0.66, dip = lerp(0.5, 0.2, open);
      sh(ctx); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-R, top + dip);
      ctx.bezierCurveTo(-R * 0.9, top - dip * 0.5, R * 0.9, top - dip * 0.5, R, top + dip);
      const n = 4; for (let i = 0; i < n; i++) { const x1 = R - (2 * R * (i + 1)) / n, x0 = R - (2 * R * i) / n; ctx.quadraticCurveTo((x0 + x1) / 2, top + dip - 0.07 * open, x1, top + dip); }
      ctx.closePath(); ctx.fill(); sh(ctx, false);
      ctx.strokeStyle = dark; ctx.lineWidth = 0.008; for (const k of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(0, top - dip * 0.38); ctx.quadraticCurveTo(k * R * 0.7, top, k * R, top + dip - 0.03); ctx.stroke(); }
      ctx.fillStyle = '#3a2a22'; ctx.beginPath(); ctx.arc(0, top - dip * 0.4, 0.018, 0, TAU); ctx.fill();
    },
  },
  flower: {
    name: '花', size: 0.3, upright: true, grip: { k: 1.0, rot: 0, follow: 0.5, dy: 0.0, under: true },
    states: { wilt: '蔫的程度 0..1（0 挺立，1 花头耷拉、花瓣收拢发暗）' },
    draw(ctx, st) {
      const w = Math.max(0, Math.min(1, st.wilt || 0)); // 蔫：花茎顶端弯成钩，花头朝下耷拉在一侧（看到的是压扁的侧面），花瓣收拢、颜色发暗
      const ax = 0.035 * w, ay = -0.2 + 0.035 * w, hx = 0.1 * w, hy = -0.22 + 0.125 * w;
      ctx.strokeStyle = w > 0 ? mix('#4d7a4a', '#6b7446', w) : '#4d7a4a'; ctx.lineWidth = 0.012; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0.08); ctx.quadraticCurveTo(0.02, -0.08, ax, ay); ctx.quadraticCurveTo(ax + 0.05 * w, ay - 0.045 * w, hx, hy - 0.02 * w); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.ellipse(0.035, -0.06 + 0.025 * w, 0.04, 0.016, -0.6 + 1.1 * w, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(hx, hy); ctx.rotate(0.5 * w); ctx.scale(1, 1 - 0.5 * w); const k = 1 - 0.2 * w;
      sh(ctx); ctx.fillStyle = w > 0 ? mix(st.color || '#f0b23e', '#b98a3c', w) : (st.color || '#f0b23e'); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; ctx.beginPath(); ctx.ellipse(Math.cos(a) * 0.045 * k, Math.sin(a) * 0.045 * k + 0.02 * w, 0.035 * k, 0.022 * k, a, 0, TAU); ctx.fill(); } sh(ctx, false);
      ctx.fillStyle = '#7a4a2a'; ctx.beginPath(); ctx.arc(0, 0, 0.026 * k, 0, TAU); ctx.fill(); ctx.restore();
    },
  },
  gift: {
    name: '礼物盒', size: 0.2, upright: true, grip: { k: 1.3, rot: 0, follow: 0, dy: -0.02, under: false }, ground: 0.09,
    draw(ctx, st) { const w = 0.2, h = 0.17; sh(ctx); ctx.fillStyle = st.color || '#3f7fbf'; ctx.fillRect(-w / 2, -h / 2, w, h); sh(ctx, false); ctx.fillStyle = '#f4d35e'; ctx.fillRect(-0.016, -h / 2, 0.032, h); ctx.fillRect(-w / 2, -0.014, w, 0.028); ctx.beginPath(); ctx.ellipse(-0.035, -h / 2 - 0.02, 0.04, 0.022, -0.4, 0, TAU); ctx.ellipse(0.035, -h / 2 - 0.02, 0.04, 0.022, 0.4, 0, TAU); ctx.fill(); },
  },
  cup: {
    name: '杯子', size: 0.1, upright: true, grip: { k: 1.1, rot: 0, follow: 0, dy: 0, under: false }, ground: 0.05,
    draw(ctx, st) { const w = 0.085, h = 0.1; sh(ctx); ctx.fillStyle = st.color || '#f3efe6'; rr(ctx, -w / 2, -h / 2, w, h, 0.012); ctx.fill(); sh(ctx, false); ctx.strokeStyle = st.color || '#f3efe6'; ctx.lineWidth = 0.014; ctx.beginPath(); ctx.arc(w / 2 + 0.008, 0, 0.026, -1.2, 1.2); ctx.stroke(); ctx.fillStyle = '#c9463a'; ctx.fillRect(-w / 2, -0.01, w, 0.02); if (st.steam) { ctx.strokeStyle = `rgba(255,255,255,${0.35 * st.steam})`; ctx.lineWidth = 0.01; for (const k of [-0.015, 0.02]) { ctx.beginPath(); ctx.moveTo(k, -h / 2 - 0.01); ctx.bezierCurveTo(k + 0.03, -h / 2 - 0.04, k - 0.03, -h / 2 - 0.07, k + 0.01, -h / 2 - 0.11); ctx.stroke(); } } },
  },
  phone: {
    name: '手机', size: 0.1, grip: { k: 1.3, rot: -0.2, follow: 0.6, under: true },
    draw(ctx, st) { const w = 0.07, h = 0.13; sh(ctx); ctx.fillStyle = '#1f2330'; rr(ctx, -w / 2, -h / 2, w, h, 0.012); ctx.fill(); sh(ctx, false); ctx.fillStyle = st.on === false ? '#2c3344' : '#bfe1ff'; ctx.fillRect(-w / 2 + 0.006, -h / 2 + 0.012, w - 0.012, h - 0.026); },
  },
  book: {
    name: '书', size: 0.2, grip: { k: 1.3, rot: 0.1, follow: 0.4, under: true }, ground: 0.02,
    draw(ctx, st) { const w = 0.16, h = 0.21; sh(ctx); ctx.fillStyle = st.color || '#5a6fae'; rr(ctx, -w / 2, -h / 2, w, h, 0.01); ctx.fill(); sh(ctx, false); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(-w * 0.3, -h * 0.3, w * 0.6, h * 0.14); ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.fillRect(-w / 2, -h / 2, w * 0.1, h); },
  },
  key: {
    name: '钥匙', size: 0.09, grip: { k: 1.6, rot: 0.6, follow: 0.4, under: true },
    draw(ctx) { sh(ctx); ctx.strokeStyle = '#d9b54a'; ctx.lineWidth = 0.014; ctx.beginPath(); ctx.arc(-0.03, 0, 0.022, 0, TAU); ctx.moveTo(-0.008, 0); ctx.lineTo(0.055, 0); ctx.moveTo(0.035, 0); ctx.lineTo(0.035, 0.022); ctx.moveTo(0.052, 0); ctx.lineTo(0.052, 0.018); ctx.stroke(); sh(ctx, false); },
  },
  cake: {
    name: '蛋糕', size: 0.2, upright: true, grip: { k: 1.3, rot: 0, follow: 0, dy: -0.01, under: false }, ground: 0.05,
    draw(ctx, st) {
      sh(ctx); ctx.fillStyle = '#f2f0ea'; ctx.beginPath(); ctx.ellipse(0, 0.045, 0.12, 0.022, 0, 0, TAU); ctx.fill(); sh(ctx, false);
      const eaten = st.eaten || 0; if (eaten < 0.95) {
        ctx.fillStyle = '#f6e3c5'; ctx.beginPath(); ctx.moveTo(-0.075, 0.04); ctx.lineTo(-0.075, -0.03); ctx.lineTo(0.08 - eaten * 0.1, -0.03); ctx.lineTo(0.08 - eaten * 0.1, 0.04); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff8f0'; ctx.fillRect(-0.08, -0.045, 0.165 - eaten * 0.1, 0.022); ctx.fillStyle = '#e8748a'; ctx.fillRect(-0.075, 0.0, 0.155 - eaten * 0.1, 0.012);
        ctx.fillStyle = '#d93b4a'; ctx.beginPath(); ctx.arc(-0.02, -0.06, 0.02, 0, TAU); ctx.fill();
      } else { ctx.fillStyle = '#e9d6b8'; for (const [x, y] of [[-0.03, 0.035], [0.02, 0.04], [0.05, 0.032]]) { ctx.beginPath(); ctx.arc(x, y, 0.008, 0, TAU); ctx.fill(); } }
    },
  },
  bag: {
    name: '包', size: 0.26, upright: true, grip: { k: 0.6, rot: 0, follow: 0, dy: -0.2, under: true }, ground: 0.12,
    draw(ctx, st) { const w = 0.26, h = 0.2; ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = 0.016; ctx.beginPath(); ctx.moveTo(-0.07, -h / 2); ctx.quadraticCurveTo(0, -h / 2 - 0.14, 0.07, -h / 2); ctx.stroke(); sh(ctx); ctx.fillStyle = st.color || '#8a6a4a'; rr(ctx, -w / 2, -h / 2, w, h, 0.03); ctx.fill(); sh(ctx, false); ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(-w / 2, -h / 2 + 0.04, w, 0.02); ctx.fillStyle = '#d7b46a'; ctx.fillRect(-0.015, -h / 2 + 0.03, 0.03, 0.04); },
  },
  lantern: {
    name: '灯笼', size: 0.2, upright: true, glow: '#ffb060', grip: { k: 0.8, rot: 0, follow: 0, dy: -0.2, under: true }, ground: 0.1,
    draw(ctx, st) { ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = 0.01; ctx.beginPath(); ctx.moveTo(0, -0.2); ctx.lineTo(0, -0.1); ctx.stroke(); sh(ctx); ctx.fillStyle = '#e8553a'; ctx.beginPath(); ctx.ellipse(0, 0, 0.085, 0.1, 0, 0, TAU); ctx.fill(); sh(ctx, false); ctx.fillStyle = 'rgba(255,220,140,0.75)'; ctx.beginPath(); ctx.ellipse(0, 0, 0.045, 0.07, 0, 0, TAU); ctx.fill(); ctx.fillStyle = '#3a2a22'; ctx.fillRect(-0.04, -0.105, 0.08, 0.016); ctx.fillRect(-0.04, 0.09, 0.08, 0.016); },
  },
  casket: { // 带盖的小木盒：state.open 0→1 盖子向后掀开
    name: '木盒', size: 0.3, upright: true, grip: { k: 1.1, rot: 0, follow: 0, dy: -0.02, under: false }, ground: 0.085, container: true,
    draw(ctx, st) {
      const w = 0.3, h = 0.15, o = st.open || 0;
      sh(ctx); ctx.fillStyle = st.color || '#7a4a2c'; rr(ctx, -w / 2, -h / 2 + 0.03, w, h - 0.03, 0.012); ctx.fill(); sh(ctx, false);
      ctx.fillStyle = 'rgba(255,220,170,0.14)'; ctx.fillRect(-w / 2 + 0.012, -h / 2 + 0.05, w - 0.024, 0.012);
      ctx.fillStyle = '#c9a25a'; ctx.fillRect(-0.016, -h / 2 + 0.035, 0.032, 0.045); // 铜扣
      // 盖子：合上时是一条压在盒口的厚边；打开时向后立起
      ctx.save(); ctx.translate(0, -h / 2 + 0.03);
      if (o > 0.02) { ctx.fillStyle = '#2a1810'; ctx.fillRect(-w / 2 + 0.015, -0.004, w - 0.03, 0.012); ctx.fillStyle = '#8a5734'; const lh = 0.11 * o; rr(ctx, -w / 2 + 0.004, -lh - 0.004, w - 0.008, lh, 0.01); ctx.fill(); ctx.fillStyle = '#5e3620'; ctx.fillRect(-w / 2 + 0.02, -lh + 0.008, w - 0.04, Math.max(0.002, lh - 0.022)); }
      else { ctx.fillStyle = '#8a5734'; rr(ctx, -w / 2 - 0.006, -0.03, w + 0.012, 0.04, 0.012); ctx.fill(); }
      ctx.restore();
    },
  },
  rolling_pin: {
    name: '擀面杖', size: 0.36, grip: { k: 1.9, rot: 0, follow: 1, under: true },
    draw(ctx, st) { sh(ctx); ctx.fillStyle = '#d9b27a'; rr(ctx, -0.028, -0.13, 0.056, 0.26, 0.02); ctx.fill(); sh(ctx, false); ctx.fillStyle = '#b98d5a'; rr(ctx, -0.014, -0.19, 0.028, 0.07, 0.01); ctx.fill(); rr(ctx, -0.014, 0.12, 0.028, 0.07, 0.01); ctx.fill(); },
  },
  box: {
    name: '纸箱', size: 0.4, upright: true, big: 0.1, grip: { k: 1.2, rot: 0, follow: 0, dy: -0.02, under: false }, ground: 0.15, twoHands: true,
    draw(ctx, st) { const w = 0.36, h = 0.3; sh(ctx); ctx.fillStyle = st.color || '#b98d5a'; ctx.fillRect(-w / 2, -h / 2, w, h); sh(ctx, false); ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(-w / 2, -h / 2, w, 0.035); ctx.fillStyle = '#d9c9a0'; ctx.fillRect(-0.03, -h / 2, 0.06, h); },
  },
};

// 手里物件的位置：手腕沿前臂再往前一点
export function gripPoint(arm, body, k = 1.3) { const fd = norm(sub(arm.wr, arm.el)); return addScaled(arm.wr, fd, body.hand * k); }

// 在世界位置 pos 画一个道具。rot: 屏幕内转角；state: 道具自身状态（open 等）；alpha: 可见度
export function drawProp(ctx, P, type, pos, rot = 0, state = {}, alpha = 1) {
  const D = PROPS[type]; if (!D || alpha <= 0.01) return;
  const q = P(pos); ctx.save(); ctx.globalAlpha *= alpha; ctx.translate(q[0], q[1]); ctx.rotate(rot); ctx.scale(q[2], q[2]);
  D.draw(ctx, state); ctx.restore();
}
