import { build, DUR } from './audition.js';
import { renderScene, drawSubtitle, W, H, setResolution } from './lib/stage.js';
import { drawEnvelope } from './lib/props.js';
import { clamp, smooth, sub, mul } from './lib/math.js';

const q = new URLSearchParams(location.search);
const scale = +(q.get('scale') || 1);
const canvas = document.getElementById('c'); canvas.width = W * scale; canvas.height = H * scale;
const ctx = canvas.getContext('2d'); setResolution(scale);
if (q.get('noui')) document.body.classList.add('noui');
const show = build();

function evalActor(A, t) {
  const st = A.pose(t); const prev = A.pose(t - 0.1);
  const v = mul(sub(st.sk.chest, prev.sk.chest), 10); const hv = mul(sub(st.sk.head, prev.sk.head), 10);
  st.lag = v; st.hairLag = [-hv[0] * 0.035, -hv[1] * 0.02];
  return st;
}

export function render(t) {
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const poses = {}; for (const id in show.actors) poses[id] = evalActor(show.actors[id], t);
  const cam = show.cam.at(t);
  const env = show.envelope(t, poses);
  const actors = Object.keys(show.actors).map((id) => {
    const A = show.actors[id], st = poses[id];
    const extra = { lag: st.lag, hairLag: st.hairLag, wind: Math.sin(t * 0.9) * 0.4, props: [], gripL: A.tr.gripL.at(t), gripR: A.tr.gripR.at(t) };
    if (env.holder === id) extra.props.push({ hand: env.hand, under: true, draw: (c, P, arm) => { const a = P(arm.el), b = P(arm.wr); const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); drawEnvelope(c, P, env.pos, ang * 0.35 + (id === 'laozhou' ? 0.5 : -0.25)); } });
    return { A, st, extra };
  });
  renderScene(ctx, t, { cam, actors, lightK: 1, suitcase: [1.62, -0.3] });
  const s = show.subs.find((s) => t >= s.t0 && t <= s.t1);
  if (s && !q.get('nosub')) drawSubtitle(ctx, { text: s.text, alpha: clamp((t - s.t0) / 0.15) * clamp((s.t1 - t) / 0.25) });
}
window.renderAt = async (t) => { render(t); return true; };
window.DUR = DUR;

let T = +(q.get('t') || 0), playing = !q.has('t') && !q.get('noui'), last = performance.now();
const seek = document.getElementById('seek'), tt = document.getElementById('tt'), btn = document.getElementById('play');
btn.onclick = () => { playing = !playing; if (T >= DUR) T = 0; last = performance.now(); };
seek.oninput = () => { T = +seek.value; playing = false; render(T); };
function loop(now) {
  if (playing) { T += (now - last) / 1000; if (T >= DUR) { T = DUR; playing = false; } render(T); seek.value = T; tt.textContent = T.toFixed(2); }
  btn.textContent = playing ? '❚❚' : '▶'; last = now; requestAnimationFrame(loop);
}
render(T); seek.value = T; tt.textContent = T.toFixed(2);
document.title = 'ready';
requestAnimationFrame(loop);
