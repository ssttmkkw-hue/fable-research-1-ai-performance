// set3d.js — 布景 platform_night 的三维版：几何位置与 sets/platform.js 一一对应（站台前后沿、长椅、路灯、站牌、背景轨道上的列车、车门位置）。
// sets/platform.js 里的 Z0/Z1/LAMP/BENCH/SIGN/TRAIN/DOOR_X、trainState()、carLayout() 没有导出，这里照抄一份（见 NOTES：建议主线把它们导出）。
import * as THREE from 'three';
import { felt, glow } from './materials.js';
import { clamp, lerp, hash, fbm1, ease } from '../../engine/math.js';

const Z0 = -2.3, Z1 = 1.55;
export const LAMP = { x: 2.05, z: -1.15, h: 2.45 };
const BENCH = { x0: -0.2, x1: 1.3, z: -0.7, h: 0.3, depth: 0.34 };
const SIGN = { x: -2.9, z: -1.7 };
const TRAIN = { z: -3.7, car: 6.6, gap: 0.3, h: 2.25, arrive: 9.0 };
const DOOR_X = -1.25;
export const LAMP_HEAD = [LAMP.x - 0.55, LAMP.h + 0.02, LAMP.z];

export function trainState(env) {
  const tau = env.cue ? env.cue('train') : -1; if (tau < 0) return null;
  const u = clamp(tau / TRAIN.arrive); let x = lerp(46, 0, ease.out3(u));
  let speed = tau < TRAIN.arrive ? (46 * 3 * (1 - u) * (1 - u)) / TRAIN.arrive : 0;
  let door = clamp((tau - TRAIN.arrive - 0.7) / 1.1);
  const tl = env.cue('train_leave'); let leaving = 0;
  if (tl >= 0 && tau >= TRAIN.arrive) { door *= 1 - clamp(tl / 0.9); const g = Math.max(0, tl - 1.3); x = -1.0 * g * g; speed = 2.0 * g; leaving = clamp(g / 2); }
  return { tau, x, speed, door, stopped: tau >= TRAIN.arrive && !leaving, leaving };
}
function windShift(tr) { if (!tr) return 0; const a = TRAIN.arrive; const tau = tr.tau; return -(tau < a ? 2.4 * (tau * tau) / (2 * a) * 1.2 : 2.4 * a * 0.6) * 0.5; }

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
export function rbox(w, h, d, r = 0.01, seg = 3) {
  const s2 = new THREE.Shape(); const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
  s2.moveTo(-w / 2 + rr, -h / 2); s2.lineTo(w / 2 - rr, -h / 2); s2.absarc(w / 2 - rr, -h / 2 + rr, rr, -Math.PI / 2, 0, false);
  s2.lineTo(w / 2, h / 2 - rr); s2.absarc(w / 2 - rr, h / 2 - rr, rr, 0, Math.PI / 2, false);
  s2.lineTo(-w / 2 + rr, h / 2); s2.absarc(-w / 2 + rr, h / 2 - rr, rr, Math.PI / 2, Math.PI, false);
  s2.lineTo(-w / 2, -h / 2 + rr); s2.absarc(-w / 2 + rr, -h / 2 + rr, rr, Math.PI, Math.PI * 1.5, false);
  const b = Math.min(rr * 0.8, d / 2 - 1e-4);
  const g = new THREE.ExtrudeGeometry(s2, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: seg, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * b) / 2); return g;
}
const M = (geo, mat, x = 0, y = 0, z = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; return m; };
// 轴对齐盒子：给出两个对角
const B = (mat, x0, x1, y0, y1, z0, z1, cast = true, r = 0) => M(r ? rbox(x1 - x0, y1 - y0, z1 - z0, r) : new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, cast);

const GX = 14; // 站台贴图覆盖 x∈[-GX,GX]
function groundTexture() {
  const W = 4096, H = 560, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), r = rng(7);
  const X = (x) => (x + GX) / (2 * GX) * W, Z = (z) => (z - Z0) / (Z1 - Z0) * H;
  g.fillStyle = '#aab3cc'; g.fillRect(0, 0, W, H);
  // 积雪：半透明白斑；人常走的地方（长椅前）被踩得薄一些
  for (let i = 0; i < 9000; i++) {
    const x = r() * 2 * GX - GX, z = Z0 + r() * (Z1 - Z0);
    const trod = Math.exp(-Math.pow((z + 0.15) / 0.6, 2)) * Math.exp(-Math.pow((x - 0.2) / 4.5, 2));
    if (r() < trod * 0.7) continue;
    const rad = 8 + r() * 30; const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rad); const a = 0.22 + r() * 0.3;
    gr.addColorStop(0, `rgba(240,244,252,${a})`); gr.addColorStop(1, 'rgba(240,244,252,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(X(x), Z(z), rad * 1.6, rad, 0, 0, 7); g.fill();
  }
  g.fillStyle = 'rgba(228,234,248,0.32)'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 46; i++) { const x = -9 + hash(i * 3.3) * 18, z = Z0 + 0.25 + hash(i * 5.1) * (Z1 - Z0 - 0.4); g.fillStyle = hash(i) > 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(150,162,200,0.12)'; g.beginPath(); g.ellipse(X(x), Z(z), (0.2 + hash(i * 2) * 0.5) / (2 * GX) * W, 9, 0, 0, 7); g.fill(); }
  // 前后沿的警示线
  g.fillStyle = 'rgba(214,160,70,0.6)'; g.fillRect(0, Z(Z0 + 0.12), W, Z(Z0 + 0.24) - Z(Z0 + 0.12)); g.fillRect(0, Z(Z1 - 0.32), W, Z(Z1 - 0.2) - Z(Z1 - 0.32));
  g.fillStyle = 'rgba(235,240,252,0.8)'; g.fillRect(0, 0, W, Z(Z0 + 0.05)); g.fillRect(0, Z(Z1 - 0.05), W, H);
  for (let i = 0; i < 40000; i++) { const v = r() < 0.5 ? 255 : 90; g.fillStyle = `rgba(${v},${v},${v + 8},${0.04 + r() * 0.06})`; g.fillRect(r() * W, r() * H, 1.5 + r() * 2, 1.5 + r() * 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function signTexture(name) {
  const W = 720, H = 325, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#e8e4d6'; g.fillRect(0, 0, W, H); g.fillStyle = '#2e4a86'; g.fillRect(0, H - 65, W, 65);
  g.fillStyle = '#1c2340'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 150px "LXGW WenKai","Noto Serif SC","Songti SC","WenQuanYi Zen Hei",serif'; g.fillText(name, W / 2, 128);
  g.font = '38px sans-serif'; g.fillStyle = '#e8e4d6'; g.fillText('W U X I', W / 2, H - 31);
  const r = rng(99); for (let i = 0; i < 600; i++) { g.fillStyle = `rgba(60,50,40,${r() * 0.06})`; g.fillRect(r() * W, r() * H, 2 + r() * 10, 1 + r() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function glowTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S); return new THREE.CanvasTexture(c);
}
function windowTexture() { // 车窗：上暖白、下橙的竖向渐变（二维版的车窗就是这样的），不是一块纯色
  const c = document.createElement('canvas'); c.width = 8; c.height = 128; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#ffdc9c'); gr.addColorStop(0.45, '#ffc77c'); gr.addColorStop(1, '#f39a52'); g.fillStyle = gr; g.fillRect(0, 0, 8, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function spillTexture() { // 车窗光落在站台上：从车那一侧向外衰减
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
  const gx = g.createLinearGradient(0, 0, 64, 0); gx.addColorStop(0, 'rgba(0,0,0,1)'); gx.addColorStop(0.3, 'rgba(0,0,0,0)'); gx.addColorStop(0.7, 'rgba(0,0,0,0)'); gx.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = gx; g.fillRect(0, 0, 64, 128);
  return new THREE.CanvasTexture(c);
}

export function buildSet(scene, setDef, script = {}) {
  const S = {};
  const snowM = felt(0xaab3d2, { rim: 0.22 });
  const woodM = felt(0x5e4638, { rim: 0.4 }), woodD = felt(0x4a3428, { rim: 0.4 });
  const ironM = felt(0x262a3a, { rim: 0.9 });

  // ── 天空与远山（剪影，直接用二维版的配色）
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(900, 300), new THREE.ShaderMaterial({ depthWrite: false, fog: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec2 vUv; void main(){ vec3 lo = vec3(0.075,0.10,0.22), hi = vec3(0.012,0.018,0.06); gl_FragColor = vec4(mix(lo, hi, smoothstep(0.0, 0.55, vUv.y)), 1.0); }' }));
  sky.position.set(0, 130, -320); sky.renderOrder = -10; scene.add(sky); S.sky = sky;
  const hillMesh = (z, base, amp, col, top, seed) => {
    const pos = [], colr = [], idx = []; const cb = new THREE.Color(col), ct = new THREE.Color(top); let n = 0;
    for (let x = -260; x <= 260; x += 5) { const y = base + amp * (0.5 + 0.5 * fbm1(x * 0.011, seed)) + amp * 0.3 * fbm1(x * 0.04, seed + 4);
      pos.push(x, y, z, x, -6, z); colr.push(ct.r, ct.g, ct.b, cb.r, cb.g, cb.b); if (n) { const a = (n - 1) * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } n++; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })); m.frustumCulled = false; scene.add(m);
  };
  hillMesh(-160, 2, 38, 0x141a3c, 0x232c58, 1); hillMesh(-90, 0, 20, 0x0f1532, 0x1b2448, 5);
  for (let i = 0; i < 14; i++) scene.add(M(new THREE.SphereGeometry(0.22, 8, 6), glow(0xffc27a, 2.6), -70 + i * 9 + hash(i) * 6, 2.5 + hash(i * 3) * 3, -85, false));

  // ── 松树（位置同二维版的 hash 序列）
  const pineM = felt(0x1c3340, { rim: 0.7 }), pineS = felt(0xc4d0ea, { rim: 0.25 });
  const pine = (x, z, h, y0 = 0) => { const g = new THREE.Group();
    for (let k = 0; k < 4; k++) { const rr = h * (0.27 - k * 0.05), hh = h * 0.42, y = h * (0.3 + k * 0.19);
      g.add(M(new THREE.ConeGeometry(rr, hh, 9), pineM, 0, y, 0, false)); const s = M(new THREE.ConeGeometry(rr * 0.72, hh * 0.5, 9), pineS, 0.03 * h, y + hh * 0.27, 0.03 * h, false); g.add(s); }
    g.add(M(new THREE.CylinderGeometry(0.03 * h, 0.04 * h, h * 0.2, 6), woodD, 0, h * 0.1, 0, false)); g.position.set(x, y0, z); scene.add(g); };
  for (let i = 0; i < 26; i++) pine(-34 + i * 2.7 + hash(i * 2.2) * 1.4, -13 - hash(i * 9.1) * 6, 3.0 + hash(i * 4.4) * 2.4, -0.3);
  for (let i = 0; i < 9; i++) if (i % 3 !== 1) pine(-15 + i * 3.6 + hash(i * 6.6) * 1.5, -6.4 - hash(i) * 2.2, 1.9 + hash(i * 3.3) * 1.5, -0.3);

  // ── 地面：后方雪地、背景轨道、站台、前景轨道
  const fieldM = felt(0x7a84a6, { rim: 0 });
  const field = M(new THREE.PlaneGeometry(240, 80), fieldM, 0, -0.3, -44.6, false); field.rotation.x = -Math.PI / 2; scene.add(field);
  const bedM = felt(0x6a7498, { rim: 0 });
  const bed = M(new THREE.PlaneGeometry(240, 2.3), bedM, 0, -0.3, (Z0 - 4.6) / 2, false); bed.rotation.x = -Math.PI / 2; scene.add(bed);
  const railM = felt(0x8f9dca, { rim: 1.2 });
  for (const rz of [-4.1, -3.3]) scene.add(M(new THREE.BoxGeometry(160, 0.1, 0.07), railM, 0, -0.25, rz + 0.035, false));
  const top = M(new THREE.PlaneGeometry(2 * GX, Z1 - Z0), felt(0x828bb2, { tex: false, map: groundTexture(), rim: 0 }), 0, 0, (Z0 + Z1) / 2, false); top.rotation.x = -Math.PI / 2; scene.add(top);
  for (const sg of [-1, 1]) { const p = M(new THREE.PlaneGeometry(60, Z1 - Z0), felt(0x7c85aa, { rim: 0 }), sg * (GX + 30), 0, (Z0 + Z1) / 2, false); p.rotation.x = -Math.PI / 2; scene.add(p); }
  scene.add(B(felt(0x3c4468), -80, 80, -0.75, -0.02, Z1 - 0.3, Z1, false));       // 站台前立面
  scene.add(B(snowM, -80, 80, -0.05, 0.012, Z1 - 0.02, Z1 + 0.04, false));        // 前沿积雪
  scene.add(B(felt(0x4a5378), -80, 80, -0.3, -0.01, Z0 - 0.02, Z0 + 0.3, false)); // 站台后立面
  const bedF = M(new THREE.PlaneGeometry(200, 8), felt(0x7780a6, { rim: 0 }), 0, -0.75, Z1 + 4, false); bedF.rotation.x = -Math.PI / 2; scene.add(bedF);
  for (const rz of [2.5, 3.5]) scene.add(M(new THREE.BoxGeometry(120, 0.13, 0.08), felt(0xc4cdea, { rim: 1.5 }), 0, -0.685, rz + 0.04, false));
  { const g = new THREE.BoxGeometry(0.22, 0.03, 1.5), m = felt(0x2a2f4a); const im = new THREE.InstancedMesh(g, m, 80); const o = new THREE.Object3D(); for (let i = 0; i < 80; i++) { o.position.set(-28 + i * 0.7 + 0.11, -0.74, 3.05); o.updateMatrix(); im.setMatrixAt(i, o.matrix); } im.receiveShadow = true; scene.add(im); }

  // ── 小站房（左后方，一扇亮着的窗）
  { const z = -2.25; const wall = felt(0x7c7a92);
    scene.add(B(wall, -9.5, -4.3, 0, 2.9, z - 1.0, z));
    for (let x = -9.2; x < -4.3; x += 0.42) scene.add(B(felt(0x5d5c74), x - 0.012, x + 0.012, 0, 2.9, z, z + 0.012, false));
    scene.add(B(felt(0x4a3f4c), -6.5, -5.1, 0.98, 2.22, z, z + 0.03, false));
    const win = M(new THREE.PlaneGeometry(1.2, 1.1), glow(0xffc46a, 2.3), -5.8, 1.6, z + 0.035, false); scene.add(win); S.houseWin = win;
    scene.add(B(felt(0x4a3f4c), -5.82, -5.78, 1.05, 2.15, z + 0.03, z + 0.05, false), B(felt(0x4a3f4c), -6.4, -5.2, 1.58, 1.62, z + 0.03, z + 0.05, false));
    const roof = B(felt(0x3a3f66), -9.8, -3.6, 2.85, 3.02, z - 1.1, z + 0.55); roof.rotation.x = 0.08; scene.add(roof);
    const rs = B(snowM, -9.8, -3.65, 3.02, 3.14, z - 1.1, z + 0.5, false, 0.05); rs.rotation.x = 0.08; scene.add(rs);
    const wl = new THREE.PointLight(0xffb060, 5, 6, 1.6); wl.position.set(-5.8, 1.6, z + 0.9); scene.add(wl); S.houseLight = wl; }

  // ── 站牌
  { const g = new THREE.Group(); g.position.set(SIGN.x, 0, SIGN.z); scene.add(g);
    for (const dx of [-0.5, 0.5]) g.add(M(new THREE.CylinderGeometry(0.03, 0.03, 1.75, 10), ironM, dx, 0.875, 0));
    g.add(M(rbox(1.44, 0.65, 0.05, 0.02), felt(0xe8e4d6), 0, 1.475, 0.03));
    g.add(M(new THREE.PlaneGeometry(1.44, 0.65), felt(0xffffff, { tex: false, map: signTexture((script.env && script.env.signName) || '雾溪'), rim: 0 }), 0, 1.475, 0.058, false));
    g.add(M(rbox(1.48, 0.07, 0.1, 0.03), snowM, 0, 1.83, 0.03, false)); }

  // ── 路灯：灯杆、弯臂、灯罩、灯泡、光晕、光锥
  const [hx, hy, hz] = LAMP_HEAD;
  { const g = new THREE.Group(); scene.add(g); const L = LAMP;
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(L.x, 0, L.z), new THREE.Vector3(L.x, 1.4, L.z), new THREE.Vector3(L.x, L.h - 0.1, L.z), new THREE.Vector3(L.x - 0.1, L.h + 0.2, L.z), new THREE.Vector3(hx + 0.12, L.h + 0.26, L.z), new THREE.Vector3(hx, hy + 0.12, L.z)], false, 'catmullrom', 0.5);
    g.add(M(new THREE.TubeGeometry(curve, 48, 0.045, 8), ironM));
    g.add(M(new THREE.CylinderGeometry(0.075, 0.1, 0.35, 10), ironM, L.x, 0.175, L.z));
    { const m = M(new THREE.SphereGeometry(0.25, 12, 8), snowM, L.x, 0, L.z, false); m.scale.set(1.3, 0.25, 1.1); g.add(m); }
    g.add(M(new THREE.ConeGeometry(0.26, 0.16, 20, 1, true), felt(0x1c2440, { side: THREE.DoubleSide, rim: 1 }), hx, hy + 0.06, hz));
    S.bulb = M(new THREE.SphereGeometry(0.075, 12, 10), glow(0xffe2ae, 5), hx, hy - 0.02, hz, false); g.add(S.bulb);
    g.add(M(rbox(0.36, 0.045, 0.36, 0.02), snowM, hx, hy + 0.15, hz, false));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb870, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5, fog: false }));
    halo.position.set(hx, hy - 0.04, hz); halo.scale.setScalar(1.9); scene.add(halo); S.halo = halo;
    const coneH = hy + 0.02, coneR = 2.1;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(coneR, coneH, 40, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uH: { value: coneH }, uK: { value: 1 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uH; uniform float uK; varying vec3 vN; varying vec3 vV; varying float vY; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float h = (vY + uH)/uH; float a = pow(f, 1.6) * (0.006 + 0.06*pow(h, 2.2)) * smoothstep(0.0, 0.12, h) * uK; gl_FragColor = vec4(vec3(1.0,0.74,0.42)*a, 1.0); }' }));
    cone.geometry.translate(0, -coneH / 2, 0); cone.position.set(hx, hy, hz);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-0.5, -hy, 0.75).normalize()); cone.renderOrder = 5; scene.add(cone); S.cone = cone;
    g.traverse((o) => { o.castShadow = false; }); } // 主光是挪到镜头侧的"作弊"光，灯头的影子落到车身上会穿帮

  // ── 长椅
  { const b = BENCH; const zf = b.z + b.depth / 2, zb = b.z - b.depth / 2;
    for (const x of [b.x0 + 0.12, b.x1 - 0.12]) { scene.add(B(woodD, x - 0.035, x + 0.035, 0, b.h - 0.02, zf - 0.07, zf, true, 0.01)); scene.add(B(woodD, x - 0.035, x + 0.035, 0, 0.66, zb - 0.06, zb, true, 0.01)); scene.add(B(woodD, x - 0.03, x + 0.03, b.h - 0.07, b.h - 0.03, zb, zf - 0.02, true)); }
    for (let i = 0; i < 3; i++) { const z0 = zb + 0.005 + i * (b.depth / 3); scene.add(B(woodM, b.x0, b.x1, b.h - 0.035, b.h, z0, z0 + b.depth / 3 - 0.012, true, 0.012)); }
    for (const [y0, y1] of [[0.4, 0.5], [0.54, 0.64]]) scene.add(B(woodM, b.x0, b.x1, y0, y1, zb - 0.045, zb - 0.015, true, 0.012));
    const sn = B(snowM, b.x0 - 0.01, b.x1 + 0.01, 0.635, 0.675, zb - 0.055, zb - 0.005, false, 0.018); scene.add(sn); }
  // ── 雪堆
  { const r = rng(42); for (let i = 0; i < 26; i++) { const m = M(new THREE.SphereGeometry(0.2 + r() * 0.28, 12, 8), snowM, -11 + r() * 22, 0, Z0 + 0.12 + r() * 0.25, false); m.scale.set(1.5, 0.22 + r() * 0.16, 0.8); scene.add(m); }
    for (const [x, z, sc] of [[2.5, -1.3, 1.2], [-3.3, -1.75, 1.0], [1.55, -0.95, 0.8], [-0.45, -0.85, 0.7], [3.4, -0.5, 0.9], [-4.6, -0.9, 1.1]]) { const m = M(new THREE.SphereGeometry(0.22 * sc, 12, 8), snowM, x, 0, z, false); m.scale.set(1.4, 0.24, 0.9); scene.add(m); } }

  // ── 列车
  const train = new THREE.Group(); train.visible = false; scene.add(train); const cars = [];
  { const z = TRAIN.z, D = 2.5, y0 = -0.22, y1 = TRAIN.h; const bodyM = felt(0x2f5650, { rim: 0.5 }), darkM = felt(0x1c3032), roofM = felt(0x1f2e36), stripeM = felt(0xd9cfae);
    const winG = (w, h) => new THREE.PlaneGeometry(w, h); const wT = windowTexture(); const winM = glow(0xffffff, 1.0), winM2 = glow(0xffffff, 0.8), doorM = glow(0xffffff, 1.15); winM.map = winM2.map = doorM.map = wT; const silM = new THREE.MeshBasicMaterial({ color: 0x5a3a26 });
    const spillT = spillTexture(); const spillM = (k) => new THREE.MeshBasicMaterial({ map: spillT, color: new THREE.Color(0xffc98a).multiplyScalar(k), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const spill = (g, sx, w, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.5, 2.0), spillM(k)); m.rotation.x = -Math.PI / 2; m.position.set(sx, 0.006, Z0 + 1.0); m.renderOrder = 1; g.add(m); return m; };
    for (let i = -1; i < 6; i++) { const g = new THREE.Group(); const loco = i === -1; const car = { g, i };
      g.add(M(rbox(TRAIN.car, y1 - y0, D, 0.18, 4), bodyM, TRAIN.car / 2, (y0 + y1) / 2, z - D / 2, false));
      g.add(B(stripeM, 0.02, TRAIN.car - 0.02, 0.62, 0.78, z - 0.02, z + 0.012, false));
      g.add(B(roofM, 0.05, TRAIN.car - 0.05, y1 - 0.06, y1 + 0.12, z - D + 0.1, z - 0.02, false, 0.05));
      g.add(B(snowM, 0.2, TRAIN.car - 0.2, y1 + 0.1, y1 + 0.2, z - D + 0.25, z - 0.12, false, 0.05));
      for (const wx of [0.9, 2.2, TRAIN.car - 2.2, TRAIN.car - 0.9]) { const w = M(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 12), darkM, wx, -0.12, z - 0.25, false); w.rotation.x = Math.PI / 2; g.add(w); }
      if (loco) { g.add(M(winG(1.0, 0.7), winM, TRAIN.car - 1.0, 1.5, z + 0.015, false)); g.add(M(winG(0.8, 0.7), winM2, 0.9, 1.5, z + 0.015, false));
        const hl = M(new THREE.SphereGeometry(0.11, 10, 8), glow(0xfff0d0, 7), 0.02, 1.0, z - 0.25, false); g.add(hl);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe2b0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8, fog: false })); halo.position.set(-0.05, 1.0, z - 0.2); halo.scale.setScalar(3.4); g.add(halo);
      } else {
        for (const dx of [1.15, TRAIN.car - 1.15]) { const main = dx === 1.15 && i === 1;
          g.add(B(darkM, dx - 0.4, dx + 0.4, 0, 1.78, z - 0.01, z + 0.02, false));
          if (main) { car.doorGlow = M(winG(0.72, 1.72), doorM, dx, 0.88, z + 0.024, false); g.add(car.doorGlow); car.leaves = [];
            for (const sg of [-1, 1]) { const leaf = new THREE.Group(); leaf.add(B(darkM, -0.18, 0.18, 0.02, 1.74, 0, 0.02, false)); leaf.add(M(winG(0.23, 0.6), winM2, 0, 1.3, 0.024, false)); leaf.position.set(dx + sg * 0.18, 0, z + 0.03); leaf.userData = { x0: dx + sg * 0.18, sg }; g.add(leaf); car.leaves.push(leaf); }
            car.doorSpill = spill(g, dx, 0.8, 0.0); }
          else { for (const sg of [-1, 1]) g.add(M(winG(0.23, 0.6), winM2, dx + sg * 0.155, 1.3, z + 0.024, false)); spill(g, dx, 0.8, 0.17); } }
        for (let k = 0; k < 4; k++) { const wx = 1.9 + k * ((TRAIN.car - 3.8 - 0.75) / 3); g.add(M(winG(0.75, 0.72), winM, wx + 0.375, 1.36, z + 0.015, false)); spill(g, wx + 0.375, 0.75, 0.2);
          if (hash(i * 3.3 + k * 1.7) > 0.45) { const px = wx + 0.2 + hash(i * 7 + k) * 0.3; const hd = M(new THREE.CircleGeometry(0.12, 14), silM, px, 1.17, z + 0.02, false); g.add(hd); g.add(M(winG(0.28, 0.1), silM, px, 1.05, z + 0.02, false)); } }
      }
      train.add(g); cars.push(car); }
  }
  // 注意：这两盏灯都要离演员上车时经过的位置（门口 z≈-3.05）足够远，否则平方反比会把人烧成一团白
  const trainLight = new THREE.PointLight(0xffc88a, 0, 11, 1.3); trainLight.position.set(DOOR_X, 3.1, -2.5); scene.add(trainLight);
  const doorLight = new THREE.SpotLight(0xffd29a, 0, 9, 0.42, 0.9, 1.2); doorLight.position.set(DOOR_X, 1.7, TRAIN.z - 2.2); doorLight.target.position.set(DOOR_X, 0, -1.0); scene.add(doorLight, doorLight.target);

  // ── 灯光：冷蓝夜色（半球光 + 月光 + 冷补光） vs 路灯暖光（主光 + 灯头处的轮廓光）
  scene.fog = new THREE.Fog(0x18214a, 16, 330);
  const hemi = new THREE.HemisphereLight(0x6876a6, 0x2c3050, 0.85); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x8aa0f0, 0.7); moon.position.set(-5, 6, -4); scene.add(moon);
  const fill = new THREE.DirectionalLight(0x9fb0e6, 0.7); fill.position.set(-3.5, 2.2, 6); scene.add(fill);
  // 主光：动机是画面右后方的路灯，但位置"作弊"挪到镜头一侧的右前上方，脸才有正面光（路线 C 的经验）
  const key = new THREE.SpotLight(0xffbe80, 30, 16, 0.8, 1.0, 1.0);
  key.position.set(2.7, 4.3, 3.4); key.target.position.set(0.6, 0.4, -0.35);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03; key.shadow.radius = 5; key.shadow.blurSamples = 10;
  key.shadow.camera.near = 2; key.shadow.camera.far = 14;
  scene.add(key, key.target);
  const kicker = new THREE.PointLight(0xffb060, 3.5, 7, 1.5); kicker.position.set(hx, hy - 0.2, hz + 0.1); scene.add(kicker);
  // 路灯本身：从灯头向前下方打的聚光，给雪地一个暖色光池，并把人影拉向镜头这一侧（二维版最有"夜"味的就是这个）
  const lamp = new THREE.SpotLight(0xffb468, 34, 9, 1.08, 0.85, 1.3); lamp.position.set(hx, hy - 0.06, hz); lamp.target.position.set(hx - 1.5, 0, hz + 1.9);
  lamp.castShadow = true; lamp.shadow.mapSize.set(1024, 1024); lamp.shadow.bias = -0.0008; lamp.shadow.normalBias = 0.03; lamp.shadow.radius = 7; lamp.shadow.blurSamples = 10; lamp.shadow.camera.near = 0.25; lamp.shadow.camera.far = 9;
  scene.add(lamp, lamp.target);
  // 眼神光：镜头方向来的一点暖光（有距离衰减，照不到背景），保证侧向主光时背光的那张脸也读得清
  const eye = new THREE.PointLight(0xffe6cc, 6.5, 13, 1.0); eye.position.set(0, 2.2, 7.5); scene.add(eye);
  S.lights = { hemi, moon, fill, key, kicker, lamp, trainLight, doorLight, eye };

  // ── 雪：位置是时间的纯函数（在顶点着色器里算），列车进站的风把它向左吹
  const N = 520, sd = new Float32Array(N * 4), sp = new Float32Array(N * 3); const r = rng(11);
  for (let i = 0; i < N * 4; i++) sd[i] = r();
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(sd, 4));
  const snowMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uLamp: { value: new THREE.Vector3(hx, hy, hz) }, uScale: { value: 720 }, uFocus: { value: 13 }, uCamX: { value: 0 }, uWind: { value: 0 }, uK: { value: 1 } },
    vertexShader: `attribute vec4 seed; uniform float uT; uniform vec3 uLamp; uniform float uScale; uniform float uFocus; uniform float uCamX; uniform float uWind; uniform float uK; varying float vA; varying vec3 vC;
      void main(){ float sp = 0.45 + seed.z*0.5; float top = 6.0;
        vec3 p; p.y = top - mod(uT*sp + seed.w*top, top);
        p.z = mix(-9.0, 7.0, seed.y);
        float x = (seed.x - 0.5)*18.0 + sin(uT*(0.4+seed.z) + seed.w*9.0)*0.25 + uT*0.12 + uWind*(0.6+seed.z);
        p.x = mod(x + 9.0, 18.0) - 9.0 + uCamX;
        vec4 mv = modelViewMatrix * vec4(p,1.0); float d = -mv.z;
        float coc = clamp(abs(d - uFocus)/uFocus, 0.0, 1.5);
        float sz = uScale * (0.024 + seed.z*0.024) * (1.0 + coc*2.6) / d; gl_PointSize = max(sz, 1.6);
        vec3 q = p - uLamp; float rad = length(q.xz - vec2(-0.2, 0.3)*(-q.y)); float inCone = smoothstep(0.75, 0.2, rad / max(0.05, -q.y)) * step(q.y, 0.0) * uK;
        vC = mix(vec3(0.62,0.69,0.9), vec3(1.0,0.84,0.6)*1.9, inCone);
        vA = (0.55 + 0.45*inCone) / (1.0 + coc*coc*4.0) * smoothstep(0.0, 0.2, p.y) * min(1.0, 36.0/(sz*sz + 1.0) + 0.35);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'varying float vA; varying vec3 vC; void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.15, length(c)); gl_FragColor = vec4(vC, a*vA); }' });
  const snow = new THREE.Points(sg, snowMat); snow.frustumCulled = false; snow.renderOrder = 6; scene.add(snow);

  // 每帧：env = {cue(name)→距该提示的秒数, lightK}
  S.update = (t, env, camX, pxScale) => {
    const k = env.lightK ?? 1; const tr = trainState(env);
    key.intensity = 30 * k; S.lights.eye.position.x = camX; kicker.intensity = 3.5 * k; lamp.intensity = 34 * k; S.cone.material.uniforms.uK.value = k; S.halo.material.opacity = 0.5 * k; S.bulb.material.color.set(0xffe2ae).multiplyScalar(0.3 + 4.7 * k);
    const flick = 0.92 + 0.08 * fbm1(t * 1.3, 3); S.houseWin.material.color.set(0xffc46a).multiplyScalar(2.3 * flick); S.houseLight.intensity = 5 * flick;
    snowMat.uniforms.uT.value = t; snowMat.uniforms.uCamX.value = camX; snowMat.uniforms.uScale.value = pxScale; snowMat.uniforms.uWind.value = windShift(tr); snowMat.uniforms.uK.value = k;
    S.sky.position.x = camX;
    train.visible = !!tr;
    if (tr) {
      const Lc = TRAIN.car + TRAIN.gap; const base = DOOR_X - 1.15 - Lc + tr.x;
      for (const c of cars) { c.g.position.x = base + c.i * Lc; c.g.visible = c.g.position.x < camX + 45 && c.g.position.x + TRAIN.car > camX - 45;
        if (c.leaves) { for (const lf of c.leaves) lf.position.x = lf.userData.x0 + lf.userData.sg * 0.37 * tr.door; c.doorGlow.visible = tr.door > 0.01; c.doorSpill.material.color.set(0xffc98a).multiplyScalar(0.17 + 0.5 * tr.door); } }
      const pres = clamp(1 - Math.abs(tr.x) / 14);
      trainLight.position.x = DOOR_X + tr.x * 0.2; trainLight.intensity = 16 * pres * (0.7 + 0.3 * tr.door);
      doorLight.position.x = DOOR_X + tr.x; doorLight.target.position.x = DOOR_X + tr.x; doorLight.intensity = 60 * tr.door * pres;
    } else { trainLight.intensity = 0; doorLight.intensity = 0; }
    return tr;
  };
  return S;
}
