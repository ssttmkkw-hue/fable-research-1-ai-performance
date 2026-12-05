// 播放器：载入演出脚本 → 编译 → 回放（可拖动；?t= 指定时刻；?noui=1 供逐帧导出）
import { compile } from './director/compile.js';
import { drawShow } from './engine/play.js';
import { W, H, setResolution } from './engine/render.js';
import { CAST } from './engine/cast.js';
import { SETS } from './sets/index.js';

const q = new URLSearchParams(location.search);
const scale = +(q.get('scale') || 1);
const canvas = document.getElementById('c'); canvas.width = W * scale; canvas.height = H * scale;
const ctx = canvas.getContext('2d'); setResolution(scale);
if (q.get('noui')) document.body.classList.add('noui');
const $ = (id) => document.getElementById(id);
let show = null, T = 0, playing = false, last = 0, audio = null;

const list = await (await fetch('./shows/index.json')).json();
for (const s of list) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.title; $('pick').appendChild(o); }

async function load(id) {
  const script = await (await fetch(`./shows/${id}.json`)).json();
  const r = compile(script, { sets: SETS, cast: CAST });
  if (!r.ok) { $('log').textContent = '脚本错误：\n' + r.log.errors.join('\n'); show = null; return; }
  show = r; window.show = show; $('seek').max = show.dur; $('log').textContent = '';
  if (audio) { audio.pause(); audio = null; }
  const a = new Audio(`./audio/out/${id}.m4a`); a.preload = 'auto'; a.addEventListener('canplaythrough', () => { audio = a; }, { once: true }); a.addEventListener('error', () => {}, { once: true });
  window.DUR = show.dur; T = +(q.get('t') || 0); render(T);
}
function render(t) { if (!show) return; ctx.setTransform(scale, 0, 0, scale, 0, 0); drawShow(ctx, show, t, { nosub: !$('subs').checked || q.get('nosub'), notitle: q.get('notitle') }); $('seek').value = t; $('tt').textContent = t.toFixed(1) + ' / ' + show.dur.toFixed(1); }
window.renderAt = async (t) => { render(t); return true; };
window.loadShow = load;

$('play').onclick = () => { if (!show) return; playing = !playing; if (T >= show.dur - 0.05) T = 0; last = performance.now(); if (audio) { if (playing && $('snd').checked) { audio.currentTime = T; audio.play().catch(() => {}); } else audio.pause(); } };
$('seek').oninput = () => { T = +$('seek').value; playing = false; if (audio) audio.pause(); render(T); };
$('pick').onchange = async () => { playing = false; await load($('pick').value); };
$('subs').onchange = () => render(T);
$('snd').onchange = () => { if (audio && !$('snd').checked) audio.pause(); };
function loop(now) {
  if (playing && show) {
    if (audio && !audio.paused && $('snd').checked) T = audio.currentTime; else T += (now - last) / 1000;
    if (T >= show.dur) { T = show.dur; playing = false; if (audio) audio.pause(); } render(T);
  }
  $('play').textContent = playing ? '❚❚' : '▶'; last = now; requestAnimationFrame(loop);
}
const first = q.get('show') || list[0].id; $('pick').value = first; await load(first);
document.title = 'ready';
requestAnimationFrame(loop);
