// 道具：信封（里面是车票）。附着在某只手上，交接时在两只手之间插值。
import { lerp, clamp, smooth, sub, norm, addScaled, TAU } from './math.js';

export function drawEnvelope(ctx, P, pos, rot, o = {}) {
  const q = P(pos); const s = q[2]; const w = 0.21 * s, h = 0.135 * s;
  ctx.save(); ctx.translate(q[0], q[1]); ctx.rotate(rot);
  ctx.shadowColor = 'rgba(8,10,30,0.35)'; ctx.shadowBlur = 0.02 * s; ctx.shadowOffsetY = 0.01 * s;
  ctx.fillStyle = '#f1e7cf'; ctx.beginPath(); ctx.rect(-w / 2, -h / 2, w, h); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(150,120,80,0.55)'; ctx.lineWidth = 0.008 * s; ctx.beginPath(); ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(0, h * 0.08); ctx.lineTo(w / 2, -h / 2); ctx.stroke();
  ctx.fillStyle = '#c9463a'; ctx.fillRect(w * 0.22, -h * 0.34, w * 0.17, h * 0.3);
  if (o.ticket) { ctx.fillStyle = '#f7b955'; ctx.fillRect(-w * 0.3, -h / 2 - h * 0.28 * o.ticket, w * 0.5, h * 0.3 * o.ticket + 1); }
  ctx.restore();
}

// 手里物件的位置：手腕再往前一点
export function gripPoint(arm, body, k = 1.3) { const fd = norm(sub(arm.wr, arm.el)); return addScaled(arm.wr, fd, body.hand * k); }
