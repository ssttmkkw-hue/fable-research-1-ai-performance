// export_scene.mjs — 把 index3d.html 在某一时刻 t 的三维场景（引擎数据驱动的那一帧）原样倒出来给 Blender 用。
//
//   node research/route-e-blender/export_scene.mjs <show> <outDir> <t1,t2,...>
//
// 每个时刻写一个目录 <outDir>/t<秒>/：
//   scene.json   清单：相机、灯、每个网格的标签/材质/在 geo.bin 里的偏移、雪花、哈气、脚印、演员骨架与 look
//   geo.bin      所有网格的世界坐标顶点/法线/UV/顶点色/索引（Float32 / Uint32，小端）
//   tex_*.png    用到的画布贴图（脸、站牌、地面、车窗、纸质道具）；face_<id>_eyes.png 是只画眼睛的遮罩
//
// 为什么不用 GLTFExporter：毛毡材质是 onBeforeCompile 的着色器、头发的发际线是片元着色器里剪出来的、
// 雪是顶点着色器里算位置的 Points —— glTF 一样都带不走。这里直接读 three.js 的 BufferGeometry，
// 发际线在导出时按同一个 cutSd() 公式把三角形真的剪开，雪花位置按同一个公式在 JS 里算一遍。
// 没有改 render3d/ 或 engine/ 里的任何文件。
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import fs from 'fs'; import path from 'path';
import { serve } from '../../tools/shot.mjs';

const [, , showId = 'two-tickets', outDir, tArg] = process.argv;
if (!outDir || !tArg) { console.log('usage: node export_scene.mjs <show> <outDir> <t1,t2,...>'); process.exit(1); }
const times = tArg.split(',').map(Number);

const s = await serve(); const port = s.address().port;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('PAGEERR', e.message));
await p.goto(`http://localhost:${port}/index3d.html?noui=1&t=0&show=${showId}&nosub=1&notitle=1`);
await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 });

// ---- 在页面里执行：渲染 t，然后遍历场景 ----
const dump = async (t) => {
  const THREE = window.THREE, world = window.world, show = window.show;
  // 记下每张脸最后一次 draw 的参数，之后好单独画一张"只有眼睛"的遮罩
  for (const id of show.order) { const f = world.puppets[id].face; if (!f._orig) { f._orig = f.draw; f.draw = function (a, far) { this._last = [a, far]; return this._orig(a, far); }; } f._key = ''; }
  const info = await window.renderAt(t, { nosub: true });
  const scene = world.scene; scene.updateMatrixWorld(true);

  // —— 标签：演员身上的每个网格属于哪个部件
  const tag = new Map(); const owner = new Map();
  const T = (o, name) => { if (o) o.traverse((c) => { if (!tag.has(c)) tag.set(c, name); }); };
  for (const id of show.order) {
    const P = world.puppets[id]; P.group.traverse((c) => owner.set(c, id));
    T(P.torso.mesh, 'torso'); T(P.neck.mesh, 'neck');
    for (const sd of ['L', 'R']) { T(P.armT[sd].mesh, 'arm'); T(P.legT[sd].mesh, 'leg'); T(P.sh[sd], 'arm'); T(P.cuff[sd], 'cuff'); T(P.hand[sd], 'hand'); T(P.foot[sd], 'boot'); }
    for (const bt of P.buttons) T(bt.m, 'button');
    if (P.scarf) { T(P.scarf, 'scarf'); T(P.tail.mesh, 'scarf'); T(P.tailEnd, 'scarf'); }
    if (P.collar) T(P.collar, 'collar');
    for (const st of P.stache) T(st.piv, 'mustache');
    P.faceG.children.forEach((c) => { if (c.material === P.faceMat) T(c, 'face'); else if (!tag.has(c)) T(c, 'nose'); });
    let first = true;
    for (const c of P.head.children) {
      if (c === P.faceG) continue;
      if (c.isGroup) { c.children.forEach((m, i) => T(m, ['capCrown', 'capBand', 'capBrim', 'capButton'][i] || 'cap')); continue; }
      if (c.material.alphaToCoverage) T(c, 'hairShell');
      else if (c.material === P.M.hair) T(c, 'hair');
      else if (first) { T(c, 'skull'); first = false; } else T(c, 'ear');
    }
  }
  for (const pid in world.props.items) { const it = world.props.items[pid]; it.group.traverse((c) => { owner.set(c, 'prop:' + pid); tag.set(c, show.props[pid].type); }); }
  tag.set(world.fx.prints, 'footprint');

  // —— 贴图：画布 → PNG
  const texIds = new Map(); const textures = {};
  const texOf = (tx) => { if (!tx || !tx.image || !tx.image.toDataURL) return null; if (!texIds.has(tx)) { const id = 'tex_' + texIds.size; texIds.set(tx, id); textures[id] = tx.image.toDataURL('image/png'); } return texIds.get(tx); };
  let feltTex = null; // 毛毡噪点贴图不导出（Blender 里用程序纹理），只标记
  const visible = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };

  // —— 发际线：与 puppet3d.js hairCutGLSL 相同的公式
  const cutFn = (H, lift) => {
    const dir = (lon, lat) => { const cl = Math.cos(lat); return [cl * Math.sin(lon), Math.sin(lat), cl * Math.cos(lon)]; };
    const fd = dir(0, H.faceLat ?? -0.2), fa = H.faceA ?? 1.1;
    const fr = (H.fringe || []).map((f) => ({ d: dir(f.lon, f.lat + (Math.abs(f.lon) < 0.7 ? lift : lift * 0.4)), a: f.a }));
    const ac = (d, e) => Math.acos(Math.max(-1, Math.min(1, d[0] * e[0] + d[1] * e[1] + d[2] * e[2])));
    return (d) => { const face = ac(d, fd) - fa; let v = 10; const k = 0.1; for (const f of fr) { const c = ac(d, f.d) - f.a; const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (v - c) / k)); v = v + (c - v) * h - k * h * (1 - h); } return Math.max(face, -v); };
  };

  const chunks = []; let off = 0;
  const push = (arr) => { const o = { off, n: arr.length }; chunks.push(arr); off += arr.byteLength; return o; };
  const meshes = []; const sprites = []; const v = new THREE.Vector3(), nm = new THREE.Matrix3(), mw = new THREE.Matrix4();
  const matInfo = (m) => {
    const c = m.color || new THREE.Color(1, 1, 1);
    const kind = m.isShaderMaterial ? 'shader' : m.isMeshBasicMaterial ? 'basic' : m.isMeshLambertMaterial ? 'felt' : m.type;
    return { kind, color: [c.r, c.g, c.b], hex: c.getHexString ? c.getHexString() : '', opacity: m.opacity ?? 1, transparent: !!m.transparent, additive: m.blending === THREE.AdditiveBlending,
      map: texOf(m.map), vcol: !!m.vertexColors, rim: m.userData && m.userData.rim ? m.userData.rim.value : 0, alphaTest: m.alphaTest || 0, double: m.side === THREE.DoubleSide, cut: !!m.alphaToCoverage };
  };
  scene.traverse((o) => {
    if (!visible(o)) return;
    if (o.isSprite) { const wp = o.getWorldPosition(new THREE.Vector3()); const c = o.material.color; sprites.push({ p: wp.toArray(), s: o.getWorldScale(new THREE.Vector3()).x, opacity: o.material.opacity, color: [c.r, c.g, c.b], additive: o.material.blending === THREE.AdditiveBlending }); return; }
    if (!o.isMesh) return;
    const m = o.material; if ((m.opacity ?? 1) < 0.02) return;
    const g = o.geometry; const pa = g.attributes.position; if (!pa) return;
    const na = g.attributes.normal, ua = g.attributes.uv, ca = g.attributes.color;
    let idx = g.index ? Array.from(g.index.array) : Array.from({ length: pa.count }, (_, i) => i);
    const inst = o.isInstancedMesh ? o.count : 1; if (inst === 0) return;
    const nv = pa.count; let pos = new Float32Array(nv * 3 * inst), nor = new Float32Array(nv * 3 * inst), uv = ua ? new Float32Array(nv * 2 * inst) : null, col = ca ? new Float32Array(nv * 3 * inst) : null;
    let index = new Uint32Array(idx.length * inst);
    const who = owner.get(o) || 'set'; const name = tag.get(o) || '';
    let local = null; // 发壳需要物体空间的方向来算 cutSd
    for (let k = 0; k < inst; k++) {
      mw.copy(o.matrixWorld); if (o.isInstancedMesh) { const im = new THREE.Matrix4(); o.getMatrixAt(k, im); mw.multiply(im); }
      nm.getNormalMatrix(mw);
      for (let i = 0; i < nv; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(mw); pos.set([v.x, v.y, v.z], (k * nv + i) * 3);
        if (na) { v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (k * nv + i) * 3); }
        if (uv) uv.set([ua.getX(i), ua.getY(i)], (k * nv + i) * 2);
        if (col) col.set([ca.getX(i), ca.getY(i), ca.getZ(i)], (k * nv + i) * 3);
      }
      for (let i = 0; i < idx.length; i++) index[k * idx.length + i] = idx[i] + k * nv;
    }
    if (m.alphaToCoverage && who !== 'set') { // 发壳：把三角形沿 cutSd = 0 真的剪开
      const L = show.actors[who].look; const f = cutFn(L.hair, L.cap ? 0 : 0.1);
      const sd = new Float32Array(nv); for (let i = 0; i < nv; i++) { v.fromBufferAttribute(pa, i).normalize(); sd[i] = f([v.x, v.y, v.z]); }
      const P = Array.from(pos), N = Array.from(nor), out = []; const cache = new Map();
      const mid = (a, c) => { const key = a < c ? a + '_' + c : c + '_' + a; if (cache.has(key)) return cache.get(key); const u = sd[a] / (sd[a] - sd[c]); const id = P.length / 3; for (let j = 0; j < 3; j++) { P.push(P[a * 3 + j] + (P[c * 3 + j] - P[a * 3 + j]) * u); N.push(N[a * 3 + j] + (N[c * 3 + j] - N[a * 3 + j]) * u); } cache.set(key, id); return id; };
      for (let i = 0; i < index.length; i += 3) { const tri = [index[i], index[i + 1], index[i + 2]]; const poly = [];
        for (let j = 0; j < 3; j++) { const a = tri[j], c = tri[(j + 1) % 3]; if (sd[a] > 0) poly.push(a); if ((sd[a] > 0) !== (sd[c] > 0)) poly.push(mid(a, c)); }
        for (let j = 1; j + 1 < poly.length; j++) out.push(poly[0], poly[j], poly[j + 1]); }
      pos = new Float32Array(P); nor = new Float32Array(N); index = new Uint32Array(out); uv = null; col = null;
    }
    const rec = { owner: who, tag: name, mat: matInfo(m), nv: pos.length / 3, pos: push(pos), nor: push(nor), idx: push(index), cast: !!o.castShadow };
    if (uv) rec.uv = push(uv); if (col) rec.col = push(col);
    if (o.isInstancedMesh) rec.instances = inst;
    meshes.push(rec);
  });

  // —— 雪花：与 set3d.js 顶点着色器相同的公式
  const snow = []; scene.traverse((o) => { if (!o.isPoints) return; const u = o.material.uniforms, sd = o.geometry.attributes.seed; const uT = u.uT.value, camX = u.uCamX.value, wind = u.uWind.value; const mod = (a, n) => a - n * Math.floor(a / n);
    for (let i = 0; i < sd.count; i++) { const sx = sd.getX(i), sy = sd.getY(i), sz = sd.getZ(i), sw = sd.getW(i); const sp = 0.45 + sz * 0.5, top = 6;
      const y = top - mod(uT * sp + sw * top, top), z = -9 + 16 * sy; const x0 = (sx - 0.5) * 18 + Math.sin(uT * (0.4 + sz) + sw * 9) * 0.25 + uT * 0.12 + wind * (0.6 + sz);
      snow.push([mod(x0 + 9, 18) - 9 + camX, y, z, 0.024 + sz * 0.024]); } });

  // —— 灯
  const lights = []; scene.traverse((o) => { if (!o.isLight) return; const c = o.color; const L = { type: o.type, color: [c.r, c.g, c.b], intensity: o.intensity, p: o.getWorldPosition(new THREE.Vector3()).toArray(), cast: !!o.castShadow };
    if (o.target) L.target = o.target.getWorldPosition(new THREE.Vector3()).toArray(); if (o.isSpotLight) { L.angle = o.angle; L.penumbra = o.penumbra; } if (o.distance !== undefined) { L.distance = o.distance; L.decay = o.decay; }
    if (o.isHemisphereLight) { const gc = o.groundColor; L.ground = [gc.r, gc.g, gc.b]; } lights.push(L); });
  for (const k in world.set.lights) { const o = world.set.lights[k]; const L = lights.find((l) => l.type === o.type && l.intensity === o.intensity && l.p[0] === o.getWorldPosition(new THREE.Vector3()).x); if (L) L.name = k; }

  // —— 相机（与 main3d.js render() 相同的算法）
  const cam = show.cam.at(t); const dist = cam.dist ?? 13; let camera = null; scene.traverse(() => {});
  const pitch = cam.pitch ?? (5 * Math.PI) / 180; const W = 1280, H = 720; const f = (W * dist) / cam.w;
  const pos = [cam.x, cam.y + Math.sin(pitch) * dist, (cam.z || 0) + Math.cos(pitch) * dist];
  camera = { pos, look: [cam.x, cam.y, cam.z || 0], fovY: (2 * Math.atan(H / 2 / f) * 180) / Math.PI, focus: dist, w: cam.w, apertureJS: Math.min(340, Math.max(40, 62 * Math.pow(5.3 / cam.w, 1.25))) };

  // —— 演员：骨架、头的坐标系、look（给 Blender 里想按数据加东西的人用）
  const actors = {}; const faces = {};
  for (const id of show.order) { const A = show.actors[id], st = A.pose(t), P = world.puppets[id];
    actors[id] = { on: st.on, sk: JSON.parse(JSON.stringify(st.sk)), headR: A.body.headR, scale: A.body.scale, look: JSON.parse(JSON.stringify(A.look)), face: JSON.parse(JSON.stringify(st.face)), emo: st.emo, faceCheatY: P.faceG.rotation.y };
    faces[id] = P.face.canvas.toDataURL('image/png');
    // 只画眼睛的遮罩：新建一个同类的 Face3D，把嘴/眉/腮红/皱纹关掉
    const F2 = new P.face.constructor({ ...A.look, blush: 0, wrinkle: false }); F2._mouth = () => {}; F2._brow = () => {};
    const [fa, far] = P.face._last || [st.face, { side: 0, k: 0 }]; F2.draw({ ...fa, blush: 0 }, far); faces[id + '_eyes'] = F2.canvas.toDataURL('image/png');
    const fm = meshes.find((m) => m.owner === id && m.tag === 'face'); if (fm) fm.mat.map = 'face_' + id;
  }
  // —— 脚印（真实位置，Blender 里可以做成真的坑）
  const prints = []; { const pr = world.fx.prints, im = new THREE.Matrix4(), pp = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3(); for (let i = 0; i < pr.count; i++) { pr.getMatrixAt(i, im); im.decompose(pp, qq, ss); const e = new THREE.Euler().setFromQuaternion(qq, 'YXZ'); prints.push([pp.x, pp.z, e.y, ss.x, ss.z]); } }
  const env = { lightK: show.light.at(t), train: 'train' in show.cues ? t - show.cues.train : -1, trainLeave: 'train_leave' in show.cues ? t - show.cues.train_leave : -1 };

  const total = off; const buf = new Uint8Array(total); let o2 = 0; for (const c of chunks) { buf.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), o2); o2 += c.byteLength; }
  let bin = ''; const CH = 0x8000; for (let i = 0; i < buf.length; i += CH) bin += String.fromCharCode.apply(null, buf.subarray(i, i + CH));
  return { manifest: { t, show: show.script.title || '', dur: show.dur, info, camera, lights, meshes, sprites, snow, actors, prints, env }, bin: btoa(bin), textures, faces, frame: document.getElementById('c').toDataURL('image/png') };
};

for (const t of times) {
  const r = await p.evaluate(dump, t);
  const dir = path.join(outDir, 't' + t); fs.mkdirSync(dir, { recursive: true });
  const png = (d) => Buffer.from(d.split(',')[1], 'base64');
  for (const id in r.textures) fs.writeFileSync(path.join(dir, id + '.png'), png(r.textures[id]));
  for (const id in r.faces) fs.writeFileSync(path.join(dir, 'face_' + id + '.png'), png(r.faces[id]));
  fs.writeFileSync(path.join(dir, 'three.png'), png(r.frame));
  fs.writeFileSync(path.join(dir, 'geo.bin'), Buffer.from(r.bin, 'base64'));
  fs.writeFileSync(path.join(dir, 'scene.json'), JSON.stringify(r.manifest));
  const tris = r.manifest.meshes.reduce((a, m) => a + m.idx.n / 3, 0);
  console.log(`t=${t}: ${r.manifest.meshes.length} meshes, ${tris} tris, ${r.manifest.lights.length} lights, ${r.manifest.snow.length} flakes, ${r.manifest.sprites.length} sprites, ${r.manifest.prints.length} prints, geo.bin ${(fs.statSync(path.join(dir, 'geo.bin')).size / 1e6).toFixed(1)} MB`);
}
await b.close(); s.close();
