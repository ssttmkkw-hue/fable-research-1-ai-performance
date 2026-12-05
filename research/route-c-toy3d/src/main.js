// main.js — 装配：场景 + 演员 + 镜头 + 后期。render(t) 是时间的纯函数。
import * as THREE from 'three';
import { buildSet } from './set.js';
import { buildAudition, DURATION, T } from './audition.js';
import { shotAt, SHOTS } from './shots.js';
import { Post } from './post.js';
import { V3, clamp, pulse } from './util.js';

const qs = new URLSearchParams(location.search);
const W = +(qs.get('w') || 1280), H = +(qs.get('h') || 720);
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, W / H, 0.2, 120);
const set = buildSet(scene);
const act = buildAudition(scene);
const post = new Post(renderer, W, H);
const usePost = qs.get('post') !== '0';
const twos = qs.get('twos') === '1';

// 调试机位：?cam=front|side|top|back|faceM|faceZ
const DEBUG_CAMS = {
  front: { pos: [0, 0.6, 3.2], look: [0, 0.5, 0], fov: 32 }, side: { pos: [-4, 0.7, 0.1], look: [0, 0.5, 0], fov: 30 },
  top: { pos: [0, 5, 0.6], look: [0, 0, 0], fov: 32 }, back: { pos: [0, 0.8, -3.2], look: [0, 0.5, 0], fov: 32 },
  faceM: { pos: [0.3, 0.82, 1.0], look: [0.42, 0.78, -0.1], fov: 30 }, faceZ: { pos: [-0.2, 0.82, 1.1], look: [-0.5, 0.8, 0.05], fov: 30 },
  wide: { pos: [0.6, 1.4, 5.5], look: [0.2, 0.6, 0], fov: 34 },
};
const dbgCam = qs.get('cam');
const sub = document.getElementById('sub');
const _look = V3(), _f = V3();

export function render(t) {
  t = clamp(t, 0, DURATION);
  renderer.info.reset();
  // ?twos=1：演员「一拍二」（12fps 定格动画感），镜头和雪仍然逐帧
  act.update(twos ? Math.floor(t * 12 + 1e-6) / 12 : t);
  let s = shotAt(t);
  if (dbgCam && DEBUG_CAMS[dbgCam]) s = { ...DEBUG_CAMS[dbgCam], focus: DEBUG_CAMS[dbgCam].look, ap: 0, name: dbgCam };
  if (dbgCam === 'followZ' || dbgCam === 'followM') { // 跟拍全身的检查机位
    const P = dbgCam === 'followM' ? act.mPose(t) : act.zPose(t), c = P.B.pelvisPos;
    s = { pos: [c.x + 0.5, 0.45, c.z + 1.9], look: [c.x, 0.45, c.z], focus: [c.x, 0.45, c.z], fov: 30, ap: 0, name: dbgCam };
  }
  if (dbgCam === 'headM' || dbgCam === 'headZ') { // 正对着脸的检查机位
    const P = dbgCam === 'headM' ? act.mPose(t) : act.zPose(t);
    const p = P.headCenter.clone().add(V3(0.25, 0.0, 1.0).applyQuaternion(P.headQ).multiplyScalar(0.95));
    s = { pos: p.toArray(), look: P.headCenter.toArray(), focus: P.headCenter.toArray(), fov: 30, ap: 0, name: dbgCam };
  }
  camera.fov = s.fov; camera.position.set(...s.pos); _look.set(...s.look); camera.lookAt(_look); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  camera.getWorldDirection(_f);
  const focus = Math.max(0.3, _f.dot(V3(...s.focus).sub(camera.position)));
  set.update(t, focus, H / (2 * Math.tan(camera.fov * Math.PI / 360)));
  if (usePost) post.render(scene, camera, { t, focus, aperture: s.ap, maxCoc: 9 * H / 720, exposure: 1.0, bloom: 0.45, bloomThresh: 1.6, vignette: 0.55, fade: 1 });
  else { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  // 字幕：全片唯一的一句台词
  const a = pulse(t, T.ba - 0.02, T.ba + 0.08, T.ba + 1.0, T.ba + 1.25);
  sub.style.opacity = a.toFixed(3);
  window.__info = { t, shot: s.name, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
}

window.renderAt = (t) => new Promise((res) => { render(t); requestAnimationFrame(() => res(window.__info)); });
window.DURATION = DURATION;
window.__act = act; window.__THREE = THREE;

// ── 播放控制
const ui = document.getElementById('ui'), bar = document.getElementById('bar'), btn = document.getElementById('play'), lab = document.getElementById('time'), shotLab = document.getElementById('shot');
let playing = false, tNow = +(qs.get('t') || 0), last = 0;
if (qs.get('noui') === '1') ui.style.display = 'none';
function show() { render(tNow); bar.value = tNow; lab.textContent = tNow.toFixed(2) + ' / ' + DURATION.toFixed(0) + 's'; shotLab.textContent = window.__info.shot; }
function loop(now) {
  if (playing) { tNow += Math.min(0.1, (now - last) / 1000); if (tNow >= DURATION) { tNow = qs.get('loop') === '0' ? DURATION : 0; if (qs.get('loop') === '0') playing = false; } show(); }
  last = now; requestAnimationFrame(loop);
}
btn.onclick = () => { playing = !playing; btn.textContent = playing ? '❚❚' : '▶'; if (playing && tNow >= DURATION) tNow = 0; };
bar.oninput = () => { tNow = +bar.value; show(); };
addEventListener('keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); btn.onclick(); } if (e.code === 'ArrowRight') { tNow = Math.min(DURATION, tNow + 1 / 24); show(); } if (e.code === 'ArrowLeft') { tNow = Math.max(0, tNow - 1 / 24); show(); } });
document.fonts.ready.then(() => { show(); window.__ready = true; if (!qs.has('t') && qs.get('noui') !== '1' && qs.get('autoplay') !== '0') { playing = true; btn.textContent = '❚❚'; } requestAnimationFrame(loop); });
