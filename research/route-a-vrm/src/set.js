// set.js — night platform: lamp, bench, sign, snow. Deliberately few props; mood comes from light and fog.
import * as THREE from 'three';
import { STAGE, ENV } from './acting.js';

const rnd = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildSet(scene) {
  const set = {};
  const NIGHT = 0x0a1022;
  scene.background = new THREE.Color(NIGHT);
  scene.fog = new THREE.FogExp2(0x0c1428, 0.055);

  // ---------------- sky backdrop (no fog): gradient + far hills + a few village lights
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 40),
    new THREE.MeshBasicMaterial({
      fog: false, depthWrite: false,
      map: canvasTex(512, 256, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, 0, h);
        gr.addColorStop(0, '#050916'); gr.addColorStop(0.55, '#0d1a36'); gr.addColorStop(0.78, '#1b2c50'); gr.addColorStop(1, '#22365c');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
        const r = rnd(7);
        // far hills
        g.fillStyle = '#0a1226';
        g.beginPath(); g.moveTo(0, h);
        for (let x = 0; x <= w; x += 8) g.lineTo(x, h * 0.80 - Math.sin(x * 0.021) * 9 - Math.sin(x * 0.057 + 1) * 5 - r() * 2);
        g.lineTo(w, h); g.fill();
        // village lights
        for (let i = 0; i < 26; i++) {
          const x = r() * w, y = h * (0.845 + r() * 0.05);
          g.fillStyle = `rgba(255,${190 + r() * 40 | 0},${110 + r() * 50 | 0},${0.35 + r() * 0.5})`;
          g.fillRect(x, y, 1.6, 1.3);
        }
      }),
    }),
  );
  sky.position.set(0, 9.5, -42); sky.renderOrder = -10; scene.add(sky);

  // ---------------- platform
  const groundTex = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#5b6170'; g.fillRect(0, 0, w, h);
    const r = rnd(3);
    for (let i = 0; i < 9000; i++) {
      const v = 80 + r() * 50 | 0;
      g.fillStyle = `rgba(${v},${v + 4},${v + 14},0.25)`; g.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 3);
    }
    // paving joints
    g.strokeStyle = 'rgba(30,34,46,0.55)'; g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(0, i * h / 8); g.lineTo(w, i * h / 8); g.stroke(); g.beginPath(); g.moveTo(i * w / 8, 0); g.lineTo(i * w / 8, h); g.stroke(); }
    // thin snow drifts
    for (let i = 0; i < 260; i++) {
      const x = r() * w, y = r() * h, rad = 14 + r() * 60;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(225,232,248,0.42)'); gr.addColorStop(1, 'rgba(225,232,248,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  });
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping; groundTex.repeat.set(6, 2);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(36, 12), new THREE.MeshLambertMaterial({ map: groundTex }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, -3.8); ground.receiveShadow = true; scene.add(ground);
  // yellow tactile strip + platform edge
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(36, 0.3), new THREE.MeshLambertMaterial({ color: 0xa88a2a }));
  strip.rotation.x = -Math.PI / 2; strip.position.set(0, 0.004, 1.72); strip.receiveShadow = true; scene.add(strip);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(36, 0.9, 0.12), new THREE.MeshLambertMaterial({ color: 0x3a3f4c }));
  edge.position.set(0, -0.45, 2.2 + 0.06); scene.add(edge);
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(36, 0.14), new THREE.MeshLambertMaterial({ color: 0xc9d2e6 }));
  cap.rotation.x = -Math.PI / 2; cap.position.set(0, 0.005, 2.13); scene.add(cap);
  // track bed + rails (camera side)
  const bed = new THREE.Mesh(new THREE.PlaneGeometry(36, 6), new THREE.MeshLambertMaterial({ color: 0x262a36 }));
  bed.rotation.x = -Math.PI / 2; bed.position.set(0, -0.9, 5.2); scene.add(bed);
  const railM = new THREE.MeshLambertMaterial({ color: 0x8792aa, emissive: 0x10141f });
  for (const z of [3.1, 4.55]) { const r = new THREE.Mesh(new THREE.BoxGeometry(36, 0.1, 0.07), railM); r.position.set(0, -0.8, z); scene.add(r); }

  // ---------------- back fence + low wall (gives the rim light something to separate from)
  const fenceM = new THREE.MeshLambertMaterial({ color: 0x232838 });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(36, 0.5, 0.15), fenceM); wall.position.set(0, 0.25, -2.6); wall.receiveShadow = true; scene.add(wall);
  const railTop = new THREE.Mesh(new THREE.BoxGeometry(36, 0.05, 0.05), fenceM); railTop.position.set(0, 1.25, -2.6); scene.add(railTop);
  const postG = new THREE.BoxGeometry(0.045, 0.75, 0.045);
  const posts = new THREE.InstancedMesh(postG, fenceM, 120);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 120; i++) { m4.makeTranslation(-18 + i * 0.3, 0.87, -2.6); posts.setMatrixAt(i, m4); }
  scene.add(posts);
  // snow ridge on the wall
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(36, 0.04, 0.17), new THREE.MeshLambertMaterial({ color: 0xb9c4dc })); ridge.position.set(0, 0.52, -2.6); scene.add(ridge);

  // ---------------- bench
  const B = STAGE.bench, bw = B.x1 - B.x0, bx = (B.x0 + B.x1) / 2;
  const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a33 });
  const iron = new THREE.MeshLambertMaterial({ color: 0x1d2029 });
  const bench = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.035, 0.09), wood);
    s.position.set(bx, B.seatY - 0.018, B.zc - B.depth / 2 + 0.05 + i * 0.105); bench.add(s);
  }
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.085, 0.03), wood);
    s.position.set(bx, B.seatY + 0.2 + i * 0.115, B.zc - B.depth / 2 - 0.035 - i * 0.012); s.rotation.x = -0.1; bench.add(s);
  }
  for (const x of [B.x0 + 0.1, B.x1 - 0.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, B.seatY - 0.03, 0.4), iron); leg.position.set(x, (B.seatY - 0.03) / 2, B.zc - 0.01); bench.add(leg);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.52, 0.045), iron); back.position.set(x, B.seatY + 0.24, B.zc - B.depth / 2 - 0.07); back.rotation.x = -0.1; bench.add(back);
  }
  // a little snow on the far end of the bench
  const sn = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.025, 0.36), new THREE.MeshLambertMaterial({ color: 0xd5def0 })); sn.position.set(B.x1 - 0.3, B.seatY + 0.012, B.zc - 0.02); bench.add(sn);
  bench.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(bench);

  // ---------------- suitcase (hers)
  const suit = new THREE.Group();
  const scM = new THREE.MeshLambertMaterial({ color: 0x2f6f73 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.56, 0.23), scM); body.position.y = 0.34; suit.add(body);
  for (const y of [0.2, 0.34, 0.48]) { const rib = new THREE.Mesh(new THREE.BoxGeometry(0.405, 0.012, 0.236), new THREE.MeshLambertMaterial({ color: 0x245659 })); rib.position.y = y; suit.add(rib); }
  const hM = new THREE.MeshLambertMaterial({ color: 0x15171c });
  for (const x of [-0.09, 0.09]) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.3, 0.018), hM); h.position.set(x, 0.76, -0.08); suit.add(h); }
  const hb = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.03), hM); hb.position.set(0, 0.915, -0.08); suit.add(hb);
  for (const x of [-0.16, 0.16]) for (const z of [-0.08, 0.08]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), hM); w.rotation.z = Math.PI / 2; w.position.set(x, 0.03, z); suit.add(w); }
  suit.position.set(STAGE.seatX + 0.52, 0, 0.36); suit.rotation.y = -0.22;
  suit.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(suit);

  // ---------------- station sign
  const sign = new THREE.Group();
  const signTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#e9ecef'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1e3a6e'; g.fillRect(0, h * 0.60, w, h * 0.07);
    g.fillStyle = '#16233f'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 104px "WenQuanYi Zen Hei","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif';
    g.fillText('青 石', w / 2, h * 0.32);
    g.font = '30px "WenQuanYi Zen Hei","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif';
    g.fillText('QINGSHI', w / 2, h * 0.54);
    g.font = '32px "WenQuanYi Zen Hei","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif';
    g.textAlign = 'left'; g.fillText('← 柳河', 28, h * 0.84);
    g.textAlign = 'right'; g.fillText('省城 →', w - 28, h * 0.84);
  });
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.65, 0.05), [iron, iron, iron, iron, new THREE.MeshLambertMaterial({ map: signTex, emissive: 0x20242c }), iron]);
  board.position.y = 1.95; sign.add(board);
  const snowCap = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.04, 0.09), new THREE.MeshLambertMaterial({ color: 0xd5def0 })); snowCap.position.y = 2.29; sign.add(snowCap);
  for (const x of [-0.55, 0.55]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.65, 0.06), iron); p.position.set(x, 0.82, -0.01); sign.add(p); }
  sign.position.set(2.05, 0, -1.55); sign.rotation.y = -0.1;
  sign.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(sign);

  // ---------------- lamp
  const L = STAGE.lamp;
  const lamp = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 3.5, 10), iron); pole.position.y = 1.75; lamp.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.75), iron); arm.position.set(0, 3.45, 0.33); lamp.add(arm);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.16, 16, 1, true), new THREE.MeshLambertMaterial({ color: 0x1b1e26, side: THREE.DoubleSide })); shade.position.set(0, 3.4, 0.68); lamp.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff0c8, fog: false })); bulb.position.set(0, 3.33, 0.68); lamp.add(bulb);
  lamp.position.set(L.x, 0, L.z);
  scene.add(lamp);
  const haloTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,236,190,1)'); gr.addColorStop(0.15, 'rgba(255,214,150,0.55)'); gr.addColorStop(0.45, 'rgba(255,190,120,0.14)'); gr.addColorStop(1, 'rgba(255,180,110,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
  halo.scale.set(2.6, 2.6, 1); halo.position.set(L.x, 3.33, L.z + 0.68); scene.add(halo);
  // light cone (very faint) so the snow reads as lit
  const coneM = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(2.3, 3.4, 24, 1, true), coneM); cone.position.set(L.x, 1.65, L.z + 0.68); scene.add(cone);

  // ---------------- lights
  // practical: the platform lamp (warm, from above/behind, casts the shadows)
  // cheat: a soft warm key from the track side so faces read; cool sky fill; cool rim from upstage
  const hemi = new THREE.HemisphereLight(0x6f8ad6, 0x1d2030, 1.15); scene.add(hemi);
  const key = new THREE.SpotLight(0xffcf96, 16, 14, 1.05, 0.8, 1.5);
  key.position.set(L.x, 3.3, L.z + 0.68); key.target.position.set(L.x + 0.1, 0, 0.5);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0015; key.shadow.normalBias = 0.02; key.shadow.camera.near = 0.5; key.shadow.camera.far = 9;
  scene.add(key, key.target);
  const front = new THREE.SpotLight(0xffe2c0, 15, 14, 0.85, 1.0, 1.1);
  front.position.set(-1.0, 3.3, 4.6); front.target.position.set(-0.4, 1.0, 0.2); scene.add(front, front.target);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 1.3); rim.position.set(-4, 5, -7); scene.add(rim);
  const fill = new THREE.DirectionalLight(0x6f86c0, 0.45); fill.position.set(1.5, 2.0, 8); scene.add(fill);
  set.lights = { hemi, key, rim, fill, front };

  // ---------------- envelope
  const envM = new THREE.MeshLambertMaterial({ color: 0xf4efe2, emissive: 0x8a8474 });
  const env = new THREE.Group();
  const envBody = new THREE.Mesh(new THREE.BoxGeometry(ENV.L, 0.004, ENV.W), envM); env.add(envBody);
  // flap line + a red stamp box so it reads as "an envelope", both faces
  const lineM = new THREE.MeshBasicMaterial({ color: 0xb7ae98 });
  for (const s of [1, -1]) {
    const flap = new THREE.Mesh(new THREE.BoxGeometry(ENV.L * 0.98, 0.0012, 0.004), lineM); flap.position.set(0, s * 0.0026, ENV.W * 0.18); env.add(flap);
    const stamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.0012, 0.03), new THREE.MeshBasicMaterial({ color: 0xa33a32 })); stamp.position.set(-ENV.L * 0.36 * s, s * 0.0026, -ENV.W * 0.26); env.add(stamp);
  }
  env.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(env);
  set.envelope = env;

  // ---------------- snow: every flake is a closed-form function of t
  const N = 900, r = rnd(11);
  const base = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) {
    base[i * 6] = -8 + r() * 16; base[i * 6 + 1] = r() * 6; base[i * 6 + 2] = -5 + r() * 12;
    base[i * 6 + 3] = 0.38 + r() * 0.42; base[i * 6 + 4] = r() * 6.283; base[i * 6 + 5] = 0.5 + r() * 1.3;
  }
  const sg = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const flakeTex = canvasTex(32, 32, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const snow = new THREE.Points(sg, new THREE.PointsMaterial({ map: flakeTex, size: 0.06, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: true }));
  snow.frustumCulled = false; scene.add(snow);
  const lampP = new THREE.Vector3(L.x, 3.3, L.z + 0.68);
  set.update = (t) => {
    for (let i = 0; i < N; i++) {
      const v = base[i * 6 + 3], ph = base[i * 6 + 4], f = base[i * 6 + 5];
      let y = base[i * 6 + 1] - v * t; y = ((y % 6) + 6) % 6;
      let x = base[i * 6] + 0.16 * t + Math.sin(t * f + ph) * 0.12; x = ((x + 8) % 16 + 16) % 16 - 8;
      const z = base[i * 6 + 2] + Math.cos(t * f * 0.7 + ph) * 0.1;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      // warm and bright inside the lamp cone, cold and dim elsewhere
      const dy = lampP.y - y, rad = Math.hypot(x - lampP.x, z - 0.2);
      const inCone = Math.max(0, 1 - rad / (0.35 + dy * 0.85));
      const b = 0.22 + inCone * 0.9;
      col[i * 3] = b * (0.75 + 0.25 * inCone); col[i * 3 + 1] = b * (0.8 + 0.1 * inCone); col[i * 3 + 2] = b * (1.0 - 0.25 * inCone);
    }
    sg.attributes.position.needsUpdate = true; sg.attributes.color.needsUpdate = true;
  };
  return set;
}
