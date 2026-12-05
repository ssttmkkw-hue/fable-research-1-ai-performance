// main3d.js — 路线 D（混合）：同一份编译好的演出（同一个剧本、同一个导演编译器、同一套 Actor 骨架/表情/视线/道具/镜头时间线），
// 换成 three.js 毛毡偶渲染。画面仍然是 (演出, t) 的纯函数。约定同二维播放器：?show= ?t= ?noui=1 ?scale=，window.renderAt(t)、window.DUR、document.title='ready'。
import * as THREE from 'three';
import { compile } from '../../director/compile.js';
import { makeCamera, drawSubtitle, drawTitle, drawFade, W, H } from '../../engine/render.js';
import { CAST } from '../../engine/cast.js';
import { SETS } from '../../sets/index.js';
import { clamp, smooth, sub, mul } from '../../engine/math.js';
import { buildSet } from './set3d.js';
import { Puppet3D } from './puppet3d.js';
import { Props3D } from './props3d.js';
import { Fx3D } from './fx3d.js';
import { Post } from './post.js';

const q = new URLSearchParams(location.search);
const scale = +(q.get('scale') || 1); const RW = Math.round(W * scale), RH = Math.round(H * scale);
const out = document.getElementById('c'); out.width = RW; out.height = RH; const ctx = out.getContext('2d');
if (q.get('noui')) document.body.classList.add('noui');
const $ = (id) => document.getElementById(id);

const glc = document.createElement('canvas'); glc.width = RW; glc.height = RH;
const renderer = new THREE.WebGLRenderer({ canvas: glc, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(RW, RH, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const camera = new THREE.PerspectiveCamera(10, W / H, 2, 600);
const post = new Post(renderer, RW, RH);
const usePost = q.get('post') !== '0';

let show = null, world = null, T = 0, playing = false, last = 0, audio = null;
const list = await (await fetch('./shows/index.json')).json();
for (const s of list) { const o = document.createElement('option'); o.value = s.id; o.textContent = s.title; $('pick').appendChild(o); }

function build(sh) {
  if (sh.set.id !== 'platform_night') throw new Error(`三维渲染目前只有布景 platform_night（这个演出用的是 ${sh.set.id}）`);
  const scene = new THREE.Scene();
  const set = buildSet(scene, sh.set, sh.script);
  const puppets = {}; for (const id of sh.order) { puppets[id] = new Puppet3D(sh.actors[id]); scene.add(puppets[id].group); }
  const props = new Props3D(scene, sh); const fx = new Fx3D(scene, sh);
  return { scene, set, puppets, props, fx };
}
async function load(id) {
  const script = await (await fetch(`./shows/${id}.json`)).json();
  const r = compile(script, { sets: SETS, cast: CAST });
  if (!r.ok) { $('log').textContent = '脚本错误：\n' + r.log.errors.join('\n'); show = null; return; }
  try { world = build(r); } catch (e) { $('log').textContent = String(e.message || e); show = null; return; }
  show = r; window.show = show; window.world = world; $('seek').max = show.dur; $('log').textContent = '';
  if (audio) { audio.pause(); audio = null; }
  const a = new Audio(`./audio/out/${id}.m4a`); a.preload = 'auto'; a.addEventListener('canplaythrough', () => { audio = a; }, { once: true }); a.addEventListener('error', () => {}, { once: true });
  window.DUR = show.dur; T = +(q.get('t') || 0); render(T);
}

const _look = new THREE.Vector3();
// 调试：window.camOverride = {x,y,z,w,pitch, yaw}（yaw 绕注视点转，用来从侧面检查三维造型）
function render(t, opt = {}) {
  if (!show) return; const t0 = performance.now(); renderer.info.reset();
  const poses = {}; const extra = {};
  for (const id of show.order) { const A = show.actors[id]; const st = A.pose(t); const prev = A._reach(t - 0.1).sk; poses[id] = st; extra[id] = { lag: mul(sub(st.sk.chest, prev.chest), 10), wind: Math.sin(t * 0.9) * 0.4 }; }
  let cam = show.cam.at(t); if (window.camOverride) cam = { ...cam, ...window.camOverride };
  const env = { cue: (n) => (n in show.cues ? t - show.cues[n] : -1), lightK: show.light.at(t), ...(show.script.env || {}) };
  // 相机：与 engine/render.js makeCamera 完全相同的透视（注视点 cam.x/y/z，距离 dist，俯角 pitch，注视点处可见宽度 w）
  const P = makeCamera(cam); const dist = cam.dist ?? 13;
  camera.fov = (2 * Math.atan(H / 2 / P.f) * 180) / Math.PI; camera.position.set(P.pos[0], P.pos[1], P.pos[2]); _look.set(cam.x, cam.y, cam.z || 0);
  if (cam.yaw) { camera.position.sub(_look).applyAxisAngle(new THREE.Vector3(0, 1, 0), cam.yaw).add(_look); }
  camera.lookAt(_look); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  const camPos = camera.position.toArray();
  world.set.update(t, env, cam.x, P.f * scale);
  for (const id of show.order) world.puppets[id].update(poses[id], { ...extra[id], camPos });
  world.props.update(t, show, poses, P, camera);
  world.fx.update(t, poses);
  // 景深：对焦在注视点（= 被框住的演员所在的深度）；景别越紧光圈越大
  const aperture = clamp(62 * Math.pow(5.3 / cam.w, 1.25), 40, 340) * (world.set.dofK ?? 1) * scale;
  if (usePost) post.render(world.scene, camera, { t, focus: dist, aperture, maxCoc: 9 * scale, exposure: 1.0, bloom: 0.45, bloomThresh: 1.6, vignette: 0.55, fade: 1 });
  else { renderer.setRenderTarget(null); renderer.render(world.scene, camera); }
  // 叠加层：标题 / 字幕 / 首尾淡入淡出（直接复用二维版的绘制函数，合成进同一张画布，截帧时也在）
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(glc, 0, 0); ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const nosub = opt.nosub ?? (!$('subs').checked || q.get('nosub'));
  if (!q.get('notitle') && show.title) drawTitle(ctx, show.title, show.script.subtitle || '', smooth(clamp((t - 0.7) / 1.0)) * smooth(clamp((4.4 - t) / 1.0)));
  if (!nosub) { const s = show.subs.filter((s) => t >= s.t0 && t <= s.t1).pop(); if (s) drawSubtitle(ctx, { text: s.text, alpha: clamp((t - s.t0) / 0.15) * clamp((s.t1 - t) / 0.25) }); }
  drawFade(ctx, Math.max(1 - t / 1.0, (t - (show.dur - 1.6)) / 1.4));
  if (show.script.endCard && t > show.dur - 1.0) { ctx.save(); ctx.globalAlpha = clamp((t - (show.dur - 1.0)) / 0.5); ctx.fillStyle = '#f6efe0'; ctx.font = '400 28px "LXGW WenKai","Noto Serif SC","WenQuanYi Zen Hei",serif'; ctx.textAlign = 'center'; ctx.fillText(show.script.endCard, W / 2, H / 2); ctx.restore(); }
  $('seek').value = t; $('tt').textContent = t.toFixed(1) + ' / ' + show.dur.toFixed(1);
  window.__info = { t, ms: performance.now() - t0, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
}
// 渲染完成后才返回（drawImage 把 WebGL 画布同步读回二维画布，会强制 GPU 完成这一帧）
window.renderAt = async (t, opt) => { render(t, opt); ctx.getImageData(0, 0, 1, 1); return window.__info; };
window.loadShow = load; window.THREE = THREE;

$('play').onclick = () => { if (!show) return; playing = !playing; if (T >= show.dur - 0.05) T = 0; last = performance.now(); if (audio) { if (playing && $('snd').checked) { audio.currentTime = T; audio.play().catch(() => {}); } else audio.pause(); } };
addEventListener('keydown', (e) => { if (e.code === 'Space' && e.target.tagName !== 'SELECT') { e.preventDefault(); $('play').onclick(); } });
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
