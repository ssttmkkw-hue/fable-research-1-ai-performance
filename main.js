// 播放器：载入演出脚本 → 编译 → 回放（可拖动；?show= 指定剧目；?t= 指定时刻；?noui=1 供逐帧导出）
import { compile } from './director/compile.js';
import { drawShow } from './engine/play.js';
import { W, H, setResolution } from './engine/render.js';
import { CAST } from './engine/cast.js';
import { SETS } from './sets/index.js';

const q = new URLSearchParams(location.search);
let scale = +(q.get('scale') || 1);
const canvas = document.getElementById('c'); const ctx = canvas.getContext('2d');
function setScale(s) { scale = s; canvas.width = W * s; canvas.height = H * s; setResolution(s); }
setScale(scale);
if (q.get('noui')) document.body.classList.add('noui');
const $ = (id) => document.getElementById(id);
let show = null, T = 0, playing = false, last = 0, audio = null, meta = null;

// 节目单：origin 说明这份剧本是谁写的（见 README "三类数据的区分"）
const ORIGIN = { human: ['人工编写', ''], 'model-dev': ['模型生成 · 开发期离线', 'model'], 'model-api': ['模型生成 · API 调用', 'model'] };
const list = await (await fetch('./shows/index.json')).json();
const groups = {};
for (const s of list) { const g = (ORIGIN[s.origin || 'human'] || ORIGIN.human)[0]; (groups[g] = groups[g] || []).push(s); }
for (const g in groups) { const og = document.createElement('optgroup'); og.label = g; for (const s of groups[g]) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.title + (s.genre ? ` · ${s.genre}` : ''); og.appendChild(o); } $('pick').appendChild(og); }

async function load(id) {
  const script = await (await fetch(`./shows/${id}.json`)).json();
  const r = compile(script, { sets: SETS, cast: CAST, persona: q.get('persona') === '0' ? false : undefined }); // ?persona=0 关掉个性层（对照用）
  if (!r.ok) { $('log').textContent = '脚本错误：\n' + r.log.errors.join('\n'); show = null; return; }
  show = r; window.show = show; $('seek').max = show.dur; $('log').textContent = '';
  meta = list.find((s) => s.id === id) || { id, title: script.title };
  const og = ORIGIN[meta.origin || 'human'] || ORIGIN.human; $('origin').textContent = og[0]; $('origin').className = og[1]; $('origin').title = meta.note || '';
  $('st').textContent = script.title || id; $('ss').textContent = script.logline || ''; $('start').style.display = '';
  if (audio) { audio.pause(); audio = null; }
  const a = new Audio(`./audio/out/${id}.m4a`); a.preload = 'auto'; a.addEventListener('canplaythrough', () => { audio = a; }, { once: true }); a.addEventListener('error', () => {}, { once: true });
  window.DUR = show.dur; T = +(q.get('t') || 0); playing = false; render(T);
}
function render(t) { if (!show) return; ctx.setTransform(scale, 0, 0, scale, 0, 0); drawShow(ctx, show, t, { nosub: !$('subs').checked || q.get('nosub'), notitle: q.get('notitle') }); $('seek').value = t; $('tt').textContent = t.toFixed(1) + ' / ' + show.dur.toFixed(1); }
window.renderAt = async (t) => { render(t); return true; };
window.loadShow = load;

function toggle() { if (!show) return; playing = !playing; $('start').style.display = 'none'; if (T >= show.dur - 0.05) T = 0; last = performance.now(); if (audio) { if (playing && $('snd').checked) { audio.currentTime = T; audio.play().catch(() => {}); } else audio.pause(); } }
function seekTo(t) { T = Math.max(0, Math.min(show ? show.dur : 0, t)); if (audio && !audio.paused) audio.currentTime = T; render(T); }
$('play').onclick = toggle; $('start').onclick = toggle; canvas.onclick = toggle;
$('seek').oninput = () => { playing = false; if (audio) audio.pause(); $('start').style.display = 'none'; seekTo(+$('seek').value); };
$('pick').onchange = async () => { playing = false; await load($('pick').value); };
$('subs').onchange = () => render(T);
$('snd').onchange = () => { if (!audio) return; if (!$('snd').checked) audio.pause(); else if (playing) { audio.currentTime = T; audio.play().catch(() => {}); } };
$('full').onclick = () => { const el = $('stage'); if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen && el.requestFullscreen(); };
addEventListener('keydown', (e) => { if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return; if (e.code === 'Space') { e.preventDefault(); toggle(); } else if (e.code === 'ArrowRight') seekTo(T + 3); else if (e.code === 'ArrowLeft') seekTo(T - 3); else if (e.key === 'f') $('full').onclick(); });
const stat = { n: 0, ms: 0, ema: 0, slow: 0, fast: 0 }; window.perf = stat;
// 掉帧保护：渲染太慢就降低内部分辨率（画面仍铺满），够快再升回来。?scale= 指定了分辨率或离线导出（noui）时不启用
const STEPS = [1, 0.8, 0.66, 0.5], adaptive = !q.get('scale') && !q.get('noui');
function adapt(ms) {
  stat.ema = stat.ema ? stat.ema * 0.9 + ms * 0.1 : ms; if (!adaptive) return; const i = STEPS.indexOf(scale);
  stat.slow = stat.ema > 36 ? stat.slow + 1 : 0; stat.fast = stat.ema < 11 ? stat.fast + 1 : 0;
  if (stat.slow > 20 && i < STEPS.length - 1) { setScale(STEPS[i + 1]); stat.slow = 0; stat.ema = 0; }
  else if (stat.fast > 150 && i > 0) { setScale(STEPS[i - 1]); stat.fast = 0; stat.ema = 0; }
}
function loop(now) {
  if (playing && show) {
    if (audio && !audio.paused && $('snd').checked) T = audio.currentTime; else T += Math.min(0.1, (now - last) / 1000);
    if (T >= show.dur) { T = show.dur; playing = false; if (audio) audio.pause(); }
    const a = performance.now(); render(T); const ms = performance.now() - a; stat.n++; stat.ms += ms; adapt(ms);
  }
  $('play').textContent = playing ? '❚❚' : '▶'; last = now; requestAnimationFrame(loop);
}
const first = q.get('show') || list[0].id; $('pick').value = first; await load(first);
document.title = 'ready';
requestAnimationFrame(loop);
