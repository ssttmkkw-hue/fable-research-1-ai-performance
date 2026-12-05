// main.js — loads two VRM actors, the set, and exposes render(t): the whole frame is a function of time.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { Rig } from './rig.js';
import { makeFather, makeDaughter, T_RELEASE, T_GRIP } from './acting.js';
import { buildSet } from './set.js';
import { cameraAt, SHOTS } from './camera.js';
import { dressFather, dressDaughter } from './costume.js';
import { SpringSim } from './springs.js';
import { makeBreath } from './fx.js';

const params = new URLSearchParams(location.search);
export const DURATION = 15;
const W = 1280, H = 720;

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = params.get('shadows') !== '0';
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 120);
const set = buildSet(scene);

const loader = new GLTFLoader();
loader.register((p) => new VRMLoaderPlugin(p));
async function loadActor(url, scale) {
  const gltf = await loader.loadAsync(url);
  const vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.scene.scale.setScalar(scale);
  vrm.scene.traverse((o) => { o.frustumCulled = false; if (o.isMesh) { o.castShadow = true; } });
  scene.add(vrm.scene);
  const rig = new Rig(vrm);
  scene.add(rig.gazeObj);
  return { vrm, rig };
}

const status = document.getElementById('status');
status.textContent = '加载演员…';
const [F, D] = await Promise.all([loadActor('./models/laozhou.vrm', 1.03), loadActor('./models/xiaoman.vrm', 1.04)]);
const father = makeFather(F.rig), daughter = makeDaughter(D.rig);
const propsF = dressFather(F, scene), propsD = dressDaughter(D, scene);
const springs = params.get('springs') === '0' ? null : new SpringSim([F, D]);

const ctx = {
  daughterHead: (t) => daughter.headApprox(t),
  fatherHead: (t) => father.headApprox(t),
  fatherX: (t) => father.pelvisX(t),
  envelopePos: new THREE.Vector3(), envelopeQuat: new THREE.Quaternion(),
};

// where the envelope will be at the hand-off: she reaches for the place it is going to, not for where it is now
{ F.rig.begin(); const r = father.pose(T_GRIP, ctx); ctx.envGripPos = r.envPos.clone(); ctx.envGripQuat = r.envQuat.clone(); }

/** pose both actors + props for time t (no rendering) */
function poseAll(t) {
  F.rig.begin(); D.rig.begin();
  const rf = father.pose(t, ctx);
  ctx.envelopePos.copy(rf.envPos); ctx.envelopeQuat.copy(rf.envQuat);
  const rd = daughter.pose(t, ctx);
  F.rig.commit(); D.rig.commit();
  const env = set.envelope;
  if (t >= T_RELEASE && rd.envPos) { env.position.copy(rd.envPos); env.quaternion.copy(rd.envQuat); }
  else { env.position.copy(rf.envPos); env.quaternion.copy(rf.envQuat); }
  return { rf, rd };
}

// breath mist: [actor, time, strength, size, life]
const breath = makeBreath(scene, [
  [D, 1.34, 0.42, 0.26, 1.3], [D, 3.35, 0.2, 0.16, 0.9], [D, 6.74, 0.3, 0.2, 1.0], [D, 14.2, 0.22, 0.18, 1.1],
  [F, 3.1, 0.16, 0.15, 0.8], [F, 4.2, 0.16, 0.15, 0.8], [F, 5.78, 0.26, 0.18, 0.9], [F, 10.66, 0.5, 0.32, 1.6],
].map(([a, t, strength, size, life]) => {
  poseAll(t);
  const h = a.rig.byName.head, k = a.rig.len.headH / 1.45;
  return { t, strength, size, life, reach: size * 0.9,
    pos: new THREE.Vector3(0, 0.035 * k, 0.1 * k).applyQuaternion(h.D).add(h.P), dir: new THREE.Vector3(0, -0.25, 1).normalize().applyQuaternion(h.D) };
}));

const subtitle = document.getElementById('subtitle');
let lastStats = null;
export function render(t) {
  t = Math.max(0, Math.min(DURATION, t));
  const t0 = performance.now();
  let res;
  if (springs) res = springs.advanceTo(t, poseAll);
  else {
    res = poseAll(t);
    for (const a of [F, D]) { a.vrm.humanoid.update(); a.vrm.lookAt?.update(0); }
  }
  F.rig.face(res.rf.face); D.rig.face(res.rd.face);
  propsF.update(t); propsD.update(t);
  set.update(t);
  breath.update(t);
  const cam = cameraAt(t);
  camera.position.copy(cam.pos);
  if (cam.follow) camera.position.x += father.pelvisX(t); camera.fov = cam.fov; camera.up.set(0, 1, 0);
  camera.lookAt(cam.follow ? cam.target.clone().setX(cam.target.x + father.pelvisX(t)) : cam.target); camera.updateProjectionMatrix();
  const t1 = performance.now();
  renderer.render(scene, camera);
  // subtitle
  const a = Math.min(1, Math.max(0, (t - 6.6) / 0.1)) * (t < 7.45 ? 1 : 0);
  subtitle.style.opacity = a.toFixed(3);
  lastStats = { pose: t1 - t0, draw: performance.now() - t1, tris: renderer.info.render.triangles, calls: renderer.info.render.calls };
  return lastStats;
}

// ---------------------------------------------------------------- playback / UI
let playing = false, cur = 0, lastNow = 0;
const scrub = document.getElementById('scrub'), tlabel = document.getElementById('time'), btn = document.getElementById('play');
function show(t) { cur = t; render(t); scrub.value = String(t); tlabel.textContent = t.toFixed(2) + ' / ' + DURATION.toFixed(0) + 's'; }
function tick(now) {
  if (playing) {
    const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
    let t = cur + dt;
    if (t >= DURATION) { t = DURATION; playing = false; btn.textContent = '▶ 重播'; }
    show(t);
  }
  requestAnimationFrame(tick);
}
btn.onclick = () => {
  if (!playing && cur >= DURATION - 1e-3) cur = 0;
  playing = !playing; lastNow = performance.now(); btn.textContent = playing ? '❚❚ 暂停' : '▶ 播放';
};
scrub.oninput = () => { playing = false; btn.textContent = '▶ 播放'; show(parseFloat(scrub.value)); };
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); btn.click(); }
  if (e.code === 'ArrowRight') { playing = false; show(Math.min(DURATION, cur + 1 / 24)); }
  if (e.code === 'ArrowLeft') { playing = false; show(Math.max(0, cur - 1 / 24)); }
});
if (params.get('noui') === '1') document.body.classList.add('noui');

// capture API: resolves after the frame is on screen
window.renderAt = (t) => new Promise((resolve) => {
  playing = false;
  const stats = render(t);
  cur = t; scrub.value = String(t); tlabel.textContent = t.toFixed(2) + ' / ' + DURATION.toFixed(0) + 's';
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(stats)));
});
window.sceneInfo = () => ({ ...lastStats, shots: SHOTS.map((s) => [s.t0, s.name]) });
// benchmark helper: synchronous frame cost including GPU (forces a readback)
window.bench = (times) => {
  const gl = renderer.getContext(), px = new Uint8Array(4), out = [];
  for (const t of times) {
    const t0 = performance.now(); const st = render(t); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    out.push({ t, total: performance.now() - t0, pose: st.pose, tris: st.tris, calls: st.calls });
  }
  return out;
};
window.debug = { F, D, scene, camera, renderer, THREE, ctx, set, poseAll };
// free debug camera: ?cam=x,y,z,tx,ty,tz,fov
if (params.get('cam')) {
  const v = params.get('cam').split(',').map(Number);
  window.debugCam = { pos: new THREE.Vector3(v[0], v[1], v[2]), target: new THREE.Vector3(v[3], v[4], v[5]), fov: v[6] || 30, follow: params.get('follow') === '1' };
  if (params.get('bright') === '1') scene.add(new THREE.AmbientLight(0xffffff, 1.5));
}

status.textContent = '';
const tParam = params.get('t');
if (tParam !== null) show(parseFloat(tParam));
else { show(0); if (params.get('autoplay') !== '0' && params.get('noui') !== '1') { playing = true; lastNow = performance.now(); btn.textContent = '❚❚ 暂停'; } }
requestAnimationFrame(tick);
window.ready = true;
