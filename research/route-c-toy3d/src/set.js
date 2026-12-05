// set.js — 微缩布景：冬夜小站站台。全部由代码生成（几何体 + canvas 贴图），没有外部素材。
import * as THREE from 'three';
import { felt, glow } from './materials.js';
import { V3 } from './util.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// 圆角盒子（挤出 + 倒角）
export function rbox(w, h, d, r = 0.01, seg = 3) {
  const s2 = new THREE.Shape();
  const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
  s2.moveTo(-w / 2 + rr, -h / 2); s2.lineTo(w / 2 - rr, -h / 2); s2.absarc(w / 2 - rr, -h / 2 + rr, rr, -Math.PI / 2, 0, false);
  s2.lineTo(w / 2, h / 2 - rr); s2.absarc(w / 2 - rr, h / 2 - rr, rr, 0, Math.PI / 2, false);
  s2.lineTo(-w / 2 + rr, h / 2); s2.absarc(-w / 2 + rr, h / 2 - rr, rr, Math.PI / 2, Math.PI, false);
  s2.lineTo(-w / 2, -h / 2 + rr); s2.absarc(-w / 2 + rr, -h / 2 + rr, rr, Math.PI, Math.PI * 1.5, false);
  const b = Math.min(rr * 0.8, d / 2 - 1e-4);
  const g = new THREE.ExtrudeGeometry(s2, { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: seg, curveSegments: 6 });
  g.translate(0, 0, -(d - 2 * b) / 2);
  return g;
}
const M = (geo, mat, x = 0, y = 0, z = 0, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; return m; };

export const BENCH = { x: 0.92, z: -0.36, len: 1.34, seatY: 0.20 };
export const LAMP = { x: -1.62, z: -1.12, headX: -0.72, headY: 1.95, headZ: -0.55 };

function groundTexture() {
  const W = 2048, H = 768, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), r = rng(7);
  // 世界 x∈[-6,6] → 0..W，z∈[-2.2,1.6] → 0..H
  const X = (x) => (x + 6) / 12 * W, Z = (z) => (z + 2.2) / 3.8 * H;
  g.fillStyle = '#7b8090'; g.fillRect(0, 0, W, H);
  // 地砖缝
  g.strokeStyle = 'rgba(40,44,60,0.55)'; g.lineWidth = 2;
  for (let x = -6; x <= 6; x += 0.5) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), H); g.stroke(); }
  for (let z = -2.2; z <= 1.6; z += 0.5) { g.beginPath(); g.moveTo(0, Z(z)); g.lineTo(W, Z(z)); g.stroke(); }
  // 黄色安全线 + 站台白边
  g.fillStyle = '#c9a23a'; g.fillRect(0, Z(1.08), W, Z(1.2) - Z(1.08));
  g.fillStyle = '#d9dce6'; g.fillRect(0, Z(1.42), W, H - Z(1.42));
  // 积雪：大量半透明白斑，中间被踩过的地方少一些
  for (let i = 0; i < 5200; i++) {
    const x = r() * 12 - 6, z = r() * 3.8 - 2.2;
    const trod = Math.exp(-Math.pow((z - 0.1) / 0.55, 2)) * (0.55 + 0.45 * Math.exp(-Math.pow(x / 3.2, 2)));
    if (r() < trod * 0.86) continue;
    const rad = 10 + r() * 46;
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rad);
    const a = 0.28 + r() * 0.3;
    gr.addColorStop(0, `rgba(236,240,250,${a})`); gr.addColorStop(1, 'rgba(236,240,250,0)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(X(x), Z(z), rad * 1.5, rad, 0, 0, 7); g.fill();
  }
  // 薄雪 + 颗粒
  g.fillStyle = 'rgba(225,231,245,0.30)'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26000; i++) { const v = r() < 0.5 ? 255 : 90; g.fillStyle = `rgba(${v},${v},${v + 8},${0.05 + r() * 0.07})`; g.fillRect(r() * W, r() * H, 1.5 + r() * 2, 1.5 + r() * 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function signTexture() {
  const W = 768, H = 320, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#efe9da'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#28506b'; g.fillRect(0, H - 96, W, 96);
  g.fillStyle = '#b7493b'; g.fillRect(0, H - 104, W, 8);
  g.fillStyle = '#20242c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 124px "WenQuanYi Zen Hei","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif';
  g.fillText('青 石 镇', W / 2, 96);
  g.font = '600 34px "DejaVu Sans",Arial,sans-serif';
  g.fillText('Q I N G S H I Z H E N', W / 2, 184);
  g.fillStyle = '#efe9da'; g.font = '600 44px "WenQuanYi Zen Hei","Noto Sans CJK SC","PingFang SC",sans-serif';
  g.textAlign = 'left'; g.fillText('← 柳河', 36, H - 46);
  g.textAlign = 'right'; g.fillText('县城 →', W - 36, H - 46);
  // 旧漆的斑驳
  const r = rng(99);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(60,50,40,${r() * 0.07})`; g.fillRect(r() * W, r() * H, 2 + r() * 10, 1 + r() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function glowTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

export function buildSet(scene) {
  const S = { update: null };
  const snowM = felt(0xdfe6f5, { rim: 0.25 });
  const woodM = felt(0x7a5236, { rim: 0.4 }), woodD = felt(0x5d3d2a, { rim: 0.4 });
  const ironM = felt(0x23262e, { rim: 0.9 });
  const r = rng(42);

  // ── 天空
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 top = vec3(0.012,0.02,0.055); vec3 hor = vec3(0.07,0.11,0.21);
      vec3 c = mix(hor, top, smoothstep(-0.02, 0.5, h)); gl_FragColor = vec4(c,1.0); }`,
  }));
  scene.add(sky);

  // ── 站台
  const gTex = groundTexture();
  const top = M(new THREE.PlaneGeometry(12, 3.8), felt(0xffffff, { tex: false, map: gTex, rim: 0 }), 0, 0, -0.3, false);
  top.rotation.x = -Math.PI / 2; scene.add(top);
  scene.add(M(new THREE.BoxGeometry(12, 0.5, 0.1), felt(0x6a6f7d), 0, -0.25, 1.55, false));
  scene.add(M(rbox(12, 0.05, 0.08, 0.02), snowM, 0, 0.0, 1.57, false));
  // ── 轨道（前景）
  const bed = M(new THREE.PlaneGeometry(30, 6), felt(0x8e98b3, { rim: 0 }), 0, -0.46, 4.2, false); bed.rotation.x = -Math.PI / 2; scene.add(bed);
  const railM = felt(0x3a3f4d, { rim: 1.4 });
  for (const z of [2.2, 2.92]) scene.add(M(new THREE.BoxGeometry(24, 0.07, 0.05), railM, 0, -0.38, z));
  const slG = new THREE.BoxGeometry(0.16, 0.05, 1.05), slM = felt(0x3b3028);
  for (let x = -8; x <= 8; x += 0.42) scene.add(M(slG, slM, x, -0.44, 2.56));
  for (let i = 0; i < 26; i++) { const m = M(new THREE.SphereGeometry(0.2 + r() * 0.3, 10, 8), snowM, -8 + r() * 16, -0.47, 1.75 + r() * 2.2, false); m.scale.y = 0.12 + r() * 0.1; scene.add(m); }

  // ── 后方：雪地、栅栏、树、远山
  const field = M(new THREE.PlaneGeometry(80, 40), felt(0xaab6d2, { rim: 0 }), 0, -0.06, -21.8, false); field.rotation.x = -Math.PI / 2; scene.add(field);
  const postG = rbox(0.07, 0.62, 0.07, 0.015), capG = new THREE.SphereGeometry(0.06, 10, 8);
  for (let x = -5.6; x <= 5.6; x += 0.56) {
    scene.add(M(postG, woodD, x, 0.31, -1.7));
    const c = M(capG, snowM, x, 0.63, -1.7, false); c.scale.set(1, 0.55, 1); scene.add(c);
  }
  for (const y of [0.22, 0.46]) scene.add(M(rbox(11.4, 0.06, 0.03, 0.01), woodM, 0, y, -1.74));
  scene.add(M(rbox(11.4, 0.035, 0.05, 0.015), snowM, 0, 0.50, -1.74, false));
  const pineM = felt(0x1d3a3c, { rim: 0.9 }), pineS = felt(0xcfd9ee, { rim: 0.3 });
  for (let i = 0; i < 16; i++) {
    const x = -9 + r() * 18, z = -3.0 - r() * 8, h = 1.6 + r() * 1.6, g = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const rr = (0.62 - k * 0.15) * h * 0.42, hh = h * 0.46;
      const c = M(new THREE.ConeGeometry(rr, hh, 9), pineM, 0, h * (0.32 + k * 0.24), 0, false); g.add(c);
      const s = M(new THREE.ConeGeometry(rr * 0.74, hh * 0.52, 9), pineS, 0.02, h * (0.32 + k * 0.24) + hh * 0.26, 0.03, false); g.add(s);
    }
    g.add(M(new THREE.CylinderGeometry(0.06, 0.08, h * 0.25, 6), woodD, 0, h * 0.1, 0, false));
    g.position.set(x, -0.06, z); scene.add(g);
  }
  for (let i = 0; i < 6; i++) { const m = M(new THREE.SphereGeometry(6 + r() * 5, 16, 10), felt(0x55648c, { rim: 0 }), -22 + i * 9 + r() * 3, -2.5, -22 - r() * 8, false); m.scale.y = 0.45; scene.add(m); }
  // 远处的灯（景深里会变成光斑）
  const lights = [[-7.5, 1.1, -9, 0xffc27a, 0.07], [6.5, 0.9, -12, 0xffd9a0, 0.08], [9.5, 1.3, -8, 0xff7a5a, 0.06], [-10.5, 0.8, -14, 0xffe2b0, 0.08], [10.5, 1.5, 2.6, 0x8dffb0, 0.05], [-4.2, 0.7, -11, 0xffc27a, 0.06]];
  for (const [x, y, z, col, rad] of lights) scene.add(M(new THREE.SphereGeometry(rad, 8, 6), glow(col, 3.2), x, y, z, false));

  // ── 小站房（右后方，一扇亮着的窗）
  const house = new THREE.Group(); house.position.set(4.15, 0, -2.75); scene.add(house);
  house.add(M(new THREE.BoxGeometry(2.6, 1.55, 1.6), felt(0x7d6a5c), 0, 0.775, 0));
  const roof = M(new THREE.CylinderGeometry(0.02, 1.25, 0.7, 4, 1), felt(0x4b3b36), 0, 1.9, 0); roof.rotation.y = Math.PI / 4; roof.scale.set(1.35, 1, 0.9); house.add(roof);
  const roofS = M(new THREE.CylinderGeometry(0.02, 1.2, 0.66, 4, 1), snowM, 0, 1.97, 0.02, false); roofS.rotation.y = Math.PI / 4; roofS.scale.set(1.32, 1, 0.9); house.add(roofS);
  const win = M(new THREE.PlaneGeometry(0.5, 0.52), glow(0xffc46a, 2.4), -0.55, 0.92, 0.805, false); house.add(win);
  house.add(M(new THREE.BoxGeometry(0.035, 0.56, 0.03), woodD, -0.55, 0.92, 0.81, false), M(new THREE.BoxGeometry(0.54, 0.035, 0.03), woodD, -0.55, 0.92, 0.81, false));
  house.add(M(rbox(0.62, 0.05, 0.1, 0.02), snowM, -0.55, 0.64, 0.84, false));
  house.add(M(new THREE.BoxGeometry(0.46, 0.95, 0.04), woodD, 0.5, 0.475, 0.81, false));
  const winL = new THREE.PointLight(0xffb060, 1.6, 4.5, 2); winL.position.set(3.6, 0.8, -1.5); scene.add(winL);

  // ── 站牌
  const sign = new THREE.Group(); sign.position.set(1.95, 0, -1.18); scene.add(sign);
  for (const x of [-0.42, 0.42]) sign.add(M(new THREE.CylinderGeometry(0.028, 0.03, 1.5, 10), ironM, x, 0.75, 0));
  const board = M(rbox(1.14, 0.48, 0.05, 0.03), felt(0xefe9da), 0, 1.22, 0.02);
  const face = M(new THREE.PlaneGeometry(1.08, 0.45), felt(0xffffff, { tex: false, map: signTexture(), rim: 0 }), 0, 1.22, 0.047, false);
  sign.add(board, face, M(rbox(1.18, 0.07, 0.11, 0.03), snowM, 0, 1.475, 0.02, false));
  sign.rotation.y = -0.10;

  // ── 路灯：灯杆、鹅颈、灯罩、灯泡、光晕、光锥
  const lamp = new THREE.Group(); scene.add(lamp);
  const lx = LAMP.x, lz = LAMP.z, hx = LAMP.headX, hy = LAMP.headY, hz = LAMP.headZ;
  const curve = new THREE.CatmullRomCurve3([V3(lx, 0, lz), V3(lx, 1.3, lz), V3(lx, 2.05, lz), V3(lx + 0.14, 2.3, lz + 0.08), V3(hx - 0.28, 2.36, hz - 0.08), V3(hx - 0.02, hy + 0.26, hz), V3(hx, hy + 0.1, hz)], false, 'catmullrom', 0.5);
  lamp.add(M(new THREE.TubeGeometry(curve, 64, 0.03, 8), ironM));
  lamp.add(M(new THREE.CylinderGeometry(0.06, 0.085, 0.24, 10), ironM, lx, 0.12, lz));
  { const m = M(new THREE.SphereGeometry(0.2, 12, 8), snowM, lx, 0, lz, false); m.scale.set(1.3, 0.3, 1.1); lamp.add(m); }
  const shade = M(new THREE.ConeGeometry(0.22, 0.13, 20, 1, true), felt(0x2f4a44, { side: THREE.DoubleSide, rim: 1 }), hx, hy + 0.06, hz); lamp.add(shade);
  lamp.add(M(new THREE.SphereGeometry(0.055, 12, 10), glow(0xffd9a0, 5), hx, hy - 0.01, hz, false));
  lamp.add(M(rbox(0.3, 0.04, 0.3, 0.018), snowM, hx, hy + 0.135, hz, false));
  const gt = glowTexture();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, color: 0xffb870, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, fog: false }));
  halo.position.set(hx, hy - 0.03, hz); halo.scale.setScalar(1.1); scene.add(halo);
  const coneH = hy + 0.02, coneR = 1.5;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(coneR, coneH, 40, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uH: { value: coneH } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; varying float vY; void main(){ vY = position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float uH; varying vec3 vN; varying vec3 vV; varying float vY;
      void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float h = (vY + uH)/uH; // 0 底 1 顶
        float a = pow(f, 1.6) * (0.008 + 0.07*pow(h, 2.2)) * smoothstep(0.0, 0.12, h);
        gl_FragColor = vec4(vec3(1.0,0.74,0.42)*a, 1.0); }`,
  }));
  // 光锥斜着罩向站台中央（顶点在灯泡，底面中心在光池中心）
  cone.geometry.translate(0, -coneH / 2, 0);
  cone.position.set(hx, hy, hz);
  { const dir = V3(-0.12 - hx, -hy, 0.0 - hz).normalize(); cone.quaternion.setFromUnitVectors(V3(0, -1, 0), dir); }
  cone.renderOrder = 5; scene.add(cone);

  // ── 长椅
  const bench = new THREE.Group(); bench.position.set(BENCH.x, 0, BENCH.z); scene.add(bench);
  const slat = rbox(BENCH.len, 0.026, 0.088, 0.01);
  for (const z of [-0.105, 0.0, 0.105]) bench.add(M(slat, woodM, 0, BENCH.seatY - 0.013, z));
  for (const [y, z, rx] of [[0.33, -0.175, -0.2], [0.445, -0.2, -0.2]]) { const m = M(slat, woodM, 0, y, z); m.rotation.x = Math.PI / 2 + rx; bench.add(m); }
  for (const x of [-0.5, 0.5]) {
    bench.add(M(rbox(0.035, BENCH.seatY - 0.02, 0.035, 0.008), ironM, x, (BENCH.seatY - 0.02) / 2, 0.12));
    const back = M(rbox(0.035, 0.52, 0.035, 0.008), ironM, x, 0.26, -0.16); back.rotation.x = -0.18; bench.add(back);
    bench.add(M(rbox(0.035, 0.03, 0.34, 0.008), ironM, x, BENCH.seatY - 0.04, -0.01));
    const arm = M(rbox(0.045, 0.03, 0.3, 0.012), ironM, x * 1.26, BENCH.seatY + 0.13, -0.02); bench.add(arm);
    bench.add(M(rbox(0.035, 0.15, 0.035, 0.008), ironM, x * 1.26, BENCH.seatY + 0.06, 0.11));
  }
  // 椅子没人坐的那头积着雪
  const sn1 = M(rbox(0.5, 0.04, 0.3, 0.02), snowM, 0.4, BENCH.seatY + 0.018, 0.0, false); bench.add(sn1);
  const sn2 = M(rbox(0.62, 0.035, 0.06, 0.016), snowM, 0.33, 0.50, -0.215, false); bench.add(sn2);

  // ── 行李箱
  const suit = new THREE.Group(); suit.position.set(0.98, 0, 0.0); suit.rotation.y = -0.22; scene.add(suit);
  const sm = felt(0x8a4b3a, { rim: 0.6 }), strapM = felt(0x4a2a22), brass = felt(0xc9a05a, { rim: 1 });
  suit.add(M(rbox(0.34, 0.25, 0.13, 0.03, 4), sm, 0, 0.135, 0));
  for (const x of [-0.09, 0.09]) suit.add(M(rbox(0.03, 0.262, 0.142, 0.008), strapM, x, 0.135, 0));
  const handle = M(new THREE.TorusGeometry(0.05, 0.011, 8, 16, Math.PI), strapM, 0, 0.262, 0); suit.add(handle);
  for (const x of [-0.155, 0.155]) for (const y of [0.025, 0.245]) suit.add(M(new THREE.SphereGeometry(0.017, 8, 6), brass, x, y, 0.06, false));
  suit.add(M(rbox(0.07, 0.045, 0.01, 0.006), felt(0xe8dcc0), 0.0, 0.17, 0.068, false)); // 行李牌
  S.suitcase = suit;

  // ── 雪堆
  for (let i = 0; i < 18; i++) { const m = M(new THREE.SphereGeometry(0.16 + r() * 0.22, 12, 8), snowM, -5.5 + r() * 11, 0, -1.55 + r() * 0.2, false); m.scale.set(1.4, 0.3 + r() * 0.2, 0.8); scene.add(m); }
  for (const [x, z, sc] of [[1.72, -0.42, 0.9], [0.2, -0.62, 0.7], [-0.1, -1.0, 0.8], [2.4, -1.1, 1.2], [1.5, -1.15, 1.0]]) { const m = M(new THREE.SphereGeometry(0.2 * sc, 12, 8), snowM, x, 0, z, false); m.scale.set(1.3, 0.28, 0.9); scene.add(m); }

  // ── 灯光
  scene.fog = new THREE.FogExp2(0x16203c, 0.05);
  scene.add(new THREE.HemisphereLight(0x5068a8, 0x2a2e48, 0.74));
  const moon = new THREE.DirectionalLight(0x7f9bff, 0.62); moon.position.set(-4, 5, -3.5); scene.add(moon);
  const fill = new THREE.DirectionalLight(0x93a3d8, 0.38); fill.position.set(1.5, 1.6, 6); scene.add(fill);
  const key = new THREE.SpotLight(0xffbe80, 25, 12, 0.34, 0.8, 1.0);
  key.position.set(-0.75, 3.25, 2.7); key.target.position.set(-0.1, 0.25, -0.1); // 作弊：主光比看得见的灯头更靠前，脸才有正面光
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0008; key.shadow.normalBias = 0.028; key.shadow.radius = 6; key.shadow.blurSamples = 12;
  key.shadow.camera.near = 1.5; key.shadow.camera.far = 8;
  scene.add(key, key.target);
  // 灯头本身的位置再给一盏不投影的小灯：头顶、肩膀上的暖色轮廓光
  const kicker = new THREE.PointLight(0xffb060, 2.2, 5, 1.6); kicker.position.set(hx, hy - 0.12, hz); scene.add(kicker);
  // 雪地把灯光反上来（给帽檐下的脸补一点暖光）
  const bounce = new THREE.PointLight(0xffb880, 4.2, 4.5, 1.5); bounce.position.set(-0.1, -0.7, 1.0); // 放在地面以下：只照到下巴、帽檐底，不会在地上留光斑 scene.add(bounce);
  S.lights = { key, moon, fill, bounce };

  // ── 雪：位置是时间的纯函数（在顶点着色器里算）
  const N = 1400, sp = new Float32Array(N * 3), sd = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { sp[i * 3] = r() * 12 - 6; sp[i * 3 + 1] = r() * 4.2; sp[i * 3 + 2] = r() * 9 - 3.5; sd[i * 4] = r(); sd[i * 4 + 1] = r(); sd[i * 4 + 2] = r(); sd[i * 4 + 3] = r(); }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(sd, 4));
  const snowMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { uT: { value: 0 }, uLamp: { value: V3(hx + 0.3, hy, hz + 0.25) }, uScale: { value: 720 }, uFocus: { value: 4 } },
    vertexShader: `attribute vec4 seed; uniform float uT; uniform vec3 uLamp; uniform float uScale; uniform float uFocus; varying float vA; varying vec3 vC;
      void main(){ vec3 p = position;
        float fall = 0.22 + seed.x*0.2;
        p.y = mod(p.y - uT*fall, 4.2);
        p.x += sin(uT*(0.5+seed.y) + seed.z*6.28)*0.09 + uT*0.05; p.x = mod(p.x + 6.0, 12.0) - 6.0;
        p.z += cos(uT*(0.4+seed.w) + seed.x*6.28)*0.07;
        vec4 mv = modelViewMatrix * vec4(p,1.0);
        float d = -mv.z;
        float coc = clamp(abs(d - uFocus)/uFocus, 0.0, 1.5);
        gl_PointSize = uScale * (0.012 + seed.z*0.012) * (1.0 + coc*2.2) / d;
        // 灯光锥里的雪更亮更暖
        vec3 q = p - uLamp; float rad = length(q.xz); float inCone = smoothstep(0.78, 0.25, rad / max(0.05, -q.y)) * step(q.y, 0.0);
        vC = mix(vec3(0.55,0.63,0.85), vec3(1.0,0.82,0.58)*1.9, inCone);
        vA = (0.5 + 0.5*inCone) / (1.0 + coc*coc*3.0) * smoothstep(0.0, 0.25, p.y) * smoothstep(0.4, 0.9, d);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'varying float vA; varying vec3 vC; void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.18, length(c)); gl_FragColor = vec4(vC, a*vA); }',
  });
  const snow = new THREE.Points(sg, snowMat); snow.frustumCulled = false; snow.renderOrder = 6; scene.add(snow);

  S.update = (t, focus, pxScale) => { snowMat.uniforms.uT.value = t; snowMat.uniforms.uFocus.value = focus; snowMat.uniforms.uScale.value = pxScale; };
  return S;
}
