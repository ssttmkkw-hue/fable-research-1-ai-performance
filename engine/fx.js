// 附着在演员身上的小特效：冷天的哈气、雪地脚印。都是 t 的纯函数。
import { clamp, hash, rgba, TAU, lerp } from './math.js';
import { GAITS } from './actor.js';

export function drawPuffs(ctx, P, t, A) {
  for (const pf of A.puffs) {
    const age = t - pf.t; if (age < 0 || age > 1.9) continue; if (A.tr.on.at(pf.t) < 0.5) continue;
    const st = A.pose(pf.t); const h = st.sk.head; const F = st.sk.headFr; const k = age / 1.9; const e = 1 - (1 - k) * (1 - k); // 从真实的嘴的位置、顺着头的朝向呼出
    const R = A.body.headR; const fw = R * 0.95 + 0.22 * e, dn = R * 0.5;
    const w = [h[0] + F.f[0] * fw - F.u[0] * dn - 0.05 * k, h[1] + F.f[1] * fw * 0.5 - F.u[1] * dn + 0.17 * k, h[2] + F.f[2] * fw - F.u[2] * dn + 0.06];
    const q = P(w); const r = (0.045 + 0.15 * e) * Math.sqrt(pf.k) * q[2]; const al = 0.26 * Math.min(1.3, pf.k) * Math.pow(1 - k, 1.4) * Math.min(1, age / 0.1);
    for (let i = 0; i < 3; i++) { const ox = (hash(pf.t * 7.1 + i) - 0.5) * r * 0.9, oy = (hash(pf.t * 3.3 + i * 5) - 0.5) * r * 0.6; const g = ctx.createRadialGradient(q[0] + ox, q[1] + oy, 0, q[0] + ox, q[1] + oy, r); g.addColorStop(0, rgba('#e6ecff', al)); g.addColorStop(1, rgba('#e6ecff', 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q[0] + ox, q[1] + oy, r, 0, TAU); ctx.fill(); }
  }
}

export function drawFootprints(ctx, P, t, A, bounds, color = '#2c3566') {
  const st = A.body.stance; ctx.fillStyle = rgba(color, 0.3);
  for (const seg of A.path.segs) {
    if (t < seg.t0) break; const g = GAITS[seg.gait] || {}; const Lc = A.gait.stride * 2 * (g.strideK ?? 1);
    const pa = t >= seg.t1 ? seg.d : A.path.at(t).dist - seg.d0;
    const yaw = Math.atan2(seg.dx, seg.dz);
    for (const [phi, sign] of [[0, -1], [0.5, 1]]) for (let n = 0; n < 60; n++) {
      const d = (n - phi + 0.7) * Lc; if (d > seg.d + 1e-3 || d > pa - Lc * 0.15) break; if (d < 0) continue;
      const x = seg.x0 + seg.dx * d - seg.dz * sign * st, z = seg.z0 + seg.dz * d + seg.dx * sign * st;
      if (bounds && (x < bounds.x0 - 3.5 || x > bounds.x1 + 3.5)) continue;
      const q = P([x, 0.002, z]); const len = 0.075 * q[2] * A.body.scale;
      ctx.save(); ctx.translate(q[0], q[1]); ctx.scale(1, 0.34); ctx.rotate(-yaw + Math.PI / 2); ctx.beginPath(); ctx.ellipse(0, 0, len, len * 0.5, 0, 0, TAU); ctx.fill(); ctx.restore();
    }
  }
}
