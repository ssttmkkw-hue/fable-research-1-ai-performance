// 演出回放：把编译好的演出在时刻 t 画出来。render(show, t) 是纯函数，可以任意拖动、逐帧导出。
import { renderFrame, drawSubtitle, drawTitle, drawFade, W, H } from './render.js';
import { PROPS, drawProp } from './props.js';
import { drawPuffs, drawFootprints } from './fx.js';
import { clamp, smooth, sub, mul } from './math.js';

function evalActor(A, t) {
  const st = A.pose(t); const prev = A._reach(t - 0.1).sk;
  st.lag = mul(sub(st.sk.chest, prev.chest), 10); const hv = mul(sub(st.sk.head, prev.head), 10); st.hairLag = [-hv[0] * 0.035, -hv[1] * 0.02];
  return st;
}

export function drawShow(ctx, show, t, opt = {}) {
  const poses = {}; for (const id of show.order) poses[id] = evalActor(show.actors[id], t);
  const cam = show.cam.at(t);
  const env = { cue: (n) => (n in show.cues ? t - show.cues[n] : -1), lightK: show.light.at(t), ...(show.script.env || {}) };
  const extras = {}; for (const id of show.order) { const st = poses[id]; extras[id] = { lag: st.lag, hairLag: st.hairLag, wind: Math.sin(t * 0.9) * 0.4, props: [], gripL: st.gripL, gripR: st.gripR, shapeL: st.shapeL, shapeR: st.shapeR, pad: 0 }; }
  const items = [];
  for (const pid in show.props) {
    const inst = show.props[pid]; const r = inst.at(t); if (r.vis < 0.02) continue; const D = PROPS[inst.type]; const o = r.owner;
    if (o && o.kind === 'hand' && poses[o.actor].on <= 0.01) continue; // 拿着它的人已经不在场
    if (o && o.kind === 'hand' && D.top && (r.state.open ?? 1) > 0.5) {
      // 撑开的伞：画在撑伞人（以及伞下、伞边的人）身后，伞面不会横切过任何人的脸
      const me = poses[o.actor]; let z = me.P.z; for (const id of show.order) { const q = poses[id]; if (id === o.actor || q.on < 0.5) continue; if (Math.hypot(q.P.x - me.P.x, q.P.z - me.P.z) < 1.2) z = Math.min(z, q.P.z); }
      items.push({ z: z - 0.06, draw: (c, P) => { c.save(); c.filter = 'brightness(0.84) saturate(0.92)'; drawProp(c, P, inst.type, r.p, 0, r.state, r.vis * me.on); c.restore(); } }); extras[o.actor].pad = Math.max(extras[o.actor].pad, D.big || 0);
    } else if (o && o.kind === 'hand') {
      const side = o.side; const sgn = side === 'R' ? 1 : -1;
      extras[o.actor].props.push({ hand: side, under: D.grip.under, top: !!D.top, draw: (c, P, arm) => { const a = P(arm.el), b = P(arm.wr); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2; const fs = Math.sin(show.actors[o.actor].tr.face.at(t)) >= 0 ? 1 : -1; drawProp(c, P, inst.type, r.p, D.upright ? 0 : ang * D.grip.follow + D.grip.rot * fs, r.state, r.vis); } });
      if (D.big) extras[o.actor].pad = Math.max(extras[o.actor].pad, D.big);
    } else items.push({ z: r.p[2] - (D.upright ? 0.02 : 0), draw: (c, P) => { const q = P([r.p[0], 0, r.p[2]]); if (r.p[1] < 0.6) { c.save(); c.fillStyle = 'rgba(8,10,40,0.3)'; c.beginPath(); c.ellipse(q[0], q[1], D.size * 0.5 * q[2], D.size * 0.12 * q[2], 0, 0, Math.PI * 2); c.fill(); c.restore(); } drawProp(c, P, inst.type, r.p, r.rot, r.state, r.vis); } });
  }
  const actors = show.order.map((id) => ({ A: show.actors[id], st: poses[id], extra: extras[id] }));
  if (show.set.ground === 'snow') items.push({ z: -1e6, draw: (c, P) => { for (const id of show.order) drawFootprints(c, P, t, show.actors[id], show.set.bounds); } });
  const overlays = []; if (show.cold) overlays.push((c, P) => { for (const id of show.order) if (poses[id].on > 0.5) drawPuffs(c, P, t, show.actors[id]); });
  const P = renderFrame(ctx, t, { cam, set: show.set, env, actors, items, overlays });
  // 标题 / 字幕 / 首尾淡入淡出
  if (!opt.notitle && show.title) drawTitle(ctx, show.title, show.script.subtitle || '', smooth(clamp((t - 0.7) / 1.0)) * smooth(clamp((4.4 - t) / 1.0)));
  if (!opt.nosub) { const s = show.subs.filter((s) => t >= s.t0 && t <= s.t1).pop(); if (s) drawSubtitle(ctx, { text: s.text, alpha: clamp((t - s.t0) / 0.15) * clamp((s.t1 - t) / 0.25) }); }
  drawFade(ctx, Math.max(1 - t / 1.0, (t - (show.dur - 1.6)) / 1.4));
  if (show.script.endCard && t > show.dur - 1.0) { ctx.save(); ctx.globalAlpha = clamp((t - (show.dur - 1.0)) / 0.5); ctx.fillStyle = '#f6efe0'; ctx.font = '400 28px "LXGW WenKai","Noto Serif SC","WenQuanYi Zen Hei",serif'; ctx.textAlign = 'center'; ctx.fillText(show.script.endCard, W / 2, H / 2); ctx.restore(); }
  return { poses, P };
}
