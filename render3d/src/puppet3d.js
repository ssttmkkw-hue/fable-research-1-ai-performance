// puppet3d.js — 毛毡偶：每帧由引擎骨架（engine/puppet.js solve 的世界坐标关节）重建。
// 不做任何 IK / 姿态求解：关节位置、头的朝向、脚的朝向、手型、表情全部来自 Actor.pose(t)。
// 造型（体型尺寸、配色、发型、帽子、围巾、五官位置）全部读 engine/cast.js 的 body / look 数据。
import * as THREE from 'three';
import { felt } from './materials.js';
import { Tube, layLimb, layRings, limbPoint } from './tube.js';
import { Face3D, faceShellGeometry, headDirLocal } from './face3d.js';
import { add, sub, mul, norm, dot, cross, addScaled, lerp, clamp } from '../../engine/math.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V3(), _b = V3(), _c = V3(), _d = V3(), _x = V3(), _y = V3(), _z = V3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const set = (v, a) => v.set(a[0], a[1], a[2]);
const basisQ = (q, x, y, z) => q.setFromRotationMatrix(_m.makeBasis(set(_x, x), set(_y, y), set(_z, z)));

function mesh(geo, mat, cast = true) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; }
const sphere = (r, mat, sx = 1, sy = 1, sz = 1, seg = 20, cast = true) => { const m = mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat, cast); m.scale.set(sx, sy, sz); return m; };

// 发际线：头发 = 整个头皮 −（脸的球冠 − 若干刘海球冠）。数据与二维版 look.hair 的 faceLat/faceA/fringe 相同。
function hairCutGLSL(H, lift = 0) {
  const dir = (lon, lat) => { const cl = Math.cos(lat); return `vec3(${(cl * Math.sin(lon)).toFixed(4)}, ${Math.sin(lat).toFixed(4)}, ${(cl * Math.cos(lon)).toFixed(4)})`; };
  let s = `float cutSd(vec3 d){ float face = acos(clamp(dot(d, ${dir(0, H.faceLat ?? -0.2)}), -1.0, 1.0)) - ${(H.faceA ?? 1.1).toFixed(3)}; float fr = 10.0; float k = 0.10; float h; float c;\n`;
  for (const f of H.fringe || []) s += `  c = acos(clamp(dot(d, ${dir(f.lon, f.lat + (Math.abs(f.lon) < 0.7 ? lift : lift * 0.4))}), -1.0, 1.0)) - ${f.a.toFixed(3)}; h = clamp(0.5 + 0.5 * (fr - c) / k, 0.0, 1.0); fr = mix(fr, c, h) - k * h * (1.0 - h);\n`;
  return s + '  return max(face, -fr); }';
}

export class Puppet3D {
  constructor(A) {
    const b = this.body = A.body, L = this.look = A.look, k = b.scale;
    this.id = A.id;
    const g = this.group = new THREE.Group();
    this.mats = [];
    const F = (color, opt) => { const m = felt(color, opt); this.mats.push(m); return m; };
    const M = this.M = {
      coat: F(L.coat), coatDark: F(L.coatDark), sleeve: F(L.sleeve || L.coat), cuff: F(L.cuff || L.coatDark),
      skin: F(L.skin, { rim: 0.4 }), skinShade: F(L.skinShade, { rim: 0.3 }), pants: F(L.pants), shoe: F(L.shoe, { rim: 0.7 }),
      hair: F(L.hair.color, { rim: 0.8 }), button: F(L.button || L.coatDark),
    };
    // —— 躯干：一根沿 衣摆→胯→腰→胸→肩→颈 的软管；顶点色画门襟和下摆滚边
    const bodyMat = F(L.coat); bodyMat.vertexColors = true;
    this.torso = new Tube(24, 40, bodyMat, (u, a) => {
      let c = 1; const front = Math.min(Math.abs(a - 0.25), 1 - Math.abs(a - 0.25));
      if (L.placket && front < 0.02 && u > 0.1 && u < 0.84) c = 0.7;
      if (u < 0.085 && u > 0.02) c = Math.min(c, 0.8);
      return [c, c, c];
    });
    g.add(this.torso.mesh);
    this.neck = new Tube(4, 10, M.skinShade); g.add(this.neck.mesh);
    // —— 四肢
    this.armT = { L: new Tube(11, 12, M.sleeve), R: new Tube(11, 12, M.sleeve) };
    this.legT = { L: new Tube(10, 12, M.pants), R: new Tube(10, 12, M.pants) };
    this.armR = [0.062, 0.057, 0.051, 0.05].map((r) => r * k * (b.armK ?? 1));
    this.legR = [0.068, 0.06, 0.05, 0.047].map((r) => r * k * (b.legK ?? 1));
    this.sh = { L: sphere(this.armR[0] * 1.08, M.sleeve), R: sphere(this.armR[0] * 1.08, M.sleeve) };
    this.hand = { L: new THREE.Group(), R: new THREE.Group() }; this.handShapes = { L: {}, R: {} };
    this.cuff = { L: mesh(new THREE.TorusGeometry(this.armR[3] * 1.0, 0.017 * k, 8, 18), M.cuff), R: mesh(new THREE.TorusGeometry(this.armR[3] * 1.0, 0.017 * k, 8, 18), M.cuff) };
    this.foot = { L: new THREE.Group(), R: new THREE.Group() };
    const hm = L.glove ? F(L.glove) : M.skin; const hr = b.hand * 1.08;
    for (const side of ['L', 'R']) {
      const ts = side === 'R' ? 1 : -1; // 拇指侧
      g.add(this.armT[side].mesh, this.legT[side].mesh, this.sh[side], this.hand[side], this.cuff[side], this.foot[side]);
      // 手：局部 +z 沿前臂，+y 拇指侧，x 掌心法线。几种手型各建一份，按 shapeL/R 切换。
      const S = this.handShapes[side]; const H = this.hand[side];
      const grp = (name, ...parts) => { const q = new THREE.Group(); for (const p of parts) q.add(p); q.visible = false; H.add(q); S[name] = q; };
      const P = (r, sx, sy, sz, x, y, z, rx = 0, seg = 14) => { const m = sphere(r, hm, sx, sy, sz, seg); m.position.set(x, y, z); m.rotation.x = rx; return m; };
      grp('relaxed', P(hr, 0.8, 0.98, 1.16, 0, 0, 0), P(hr * 0.42, 0.9, 1, 1.35, 0, hr * 0.78, hr * 0.1, -0.5, 10));
      grp('fist', P(hr, 0.95, 1.0, 1.0, 0, 0, 0), P(hr * 0.42, 1, 0.9, 1.2, hr * 0.3, hr * 0.62, hr * 0.25, -0.2, 10));
      grp('open', P(hr, 0.5, 1.08, 1.3, 0, 0, hr * 0.1), P(hr * 0.4, 0.8, 1, 1.5, 0, hr * 0.95, hr * 0.05, -0.9, 10),
        ...[-0.5, -0.17, 0.17, 0.5].map((a) => P(hr * 0.26, 0.9, 1, 2.3, 0, Math.sin(a) * hr * 0.9, hr * 1.25 * Math.cos(a), -a * 0.8, 8)));
      grp('flat', P(hr, 0.42, 1.0, 1.55, 0, 0, hr * 0.3), P(hr * 0.4, 0.8, 1, 1.4, 0, hr * 0.85, hr * 0.2, -0.7, 10));
      grp('point', P(hr, 0.9, 0.98, 1.0, 0, 0, 0), P(hr * 0.27, 1, 1, 3.0, 0, hr * 0.25, hr * 1.2, 0, 8), P(hr * 0.4, 1, 0.9, 1.2, hr * 0.3, hr * 0.6, hr * 0.2, -0.2, 10));
      // 脚：圆头靴（+z 脚尖）
      const boot = sphere(0.056 * k, M.shoe, 0.95, 0.8, 1.5); boot.position.set(0, 0.043 * k, 0.034 * k);
      const sole = sphere(0.056 * k, M.shoe, 1.0, 0.36, 1.56); sole.position.set(0, 0.016 * k, 0.034 * k);
      this.foot[side].add(boot, sole);
    }
    // 扣子
    this.buttons = []; if (L.buttons) for (const u of [0.3, 0.62]) { const m = sphere(0.014 * k, M.button, 1, 1, 1, 10); g.add(m); this.buttons.push({ m, u }); }

    // —— 头
    const R = this.R = b.headR;
    const head = this.head = new THREE.Group(); g.add(head);
    head.add(sphere(R, M.skin, 1, 1, 1, 56));
    const faceG = this.faceG = new THREE.Group(); head.add(faceG);
    this.face = new Face3D(L);
    const fm = felt(0xffffff, { tex: false, map: this.face.texture, transparent: true, rim: 0, emissive: 0xffffff, emissiveMap: this.face.texture, emissiveIntensity: 0.1 });
    fm.depthWrite = false; fm.polygonOffset = true; fm.polygonOffsetFactor = -2; fm.polygonOffsetUnits = -2; this.faceMat = fm;
    const shell = new THREE.Mesh(faceShellGeometry(R * 1.006), fm); shell.receiveShadow = false; shell.renderOrder = 2; faceG.add(shell);
    // 鼻子（略突出球面）
    const N = L.nose; const noseM = F(new THREE.Color(N.color || L.skinShade).lerp(new THREE.Color(L.skin), 0.45), { rim: 0.3 });
    const nose = sphere(N.rx * R * 1.15, noseM, 1, N.ry / N.rx, 0.9, 14); headDirLocal(0, N.lat, nose.position).multiplyScalar(R * (1 + N.out * 0.45)); faceG.add(nose);
    // 胡子：两片
    this.stache = [];
    if (L.mustache) { const U = L.mustache; const sm = F(U.color, { rim: 0.6 });
      for (const sg of [-1, 1]) { const piv = new THREE.Group(); headDirLocal(sg * 0.03, U.lat + 0.05, piv.position).multiplyScalar(R * 0.99); faceG.add(piv);
        const m = sphere(U.w * R * 0.62, sm, 1.5, 0.58, 0.55, 14); m.position.set(sg * U.w * R * 0.55, -0.01 * R, -0.01 * R); m.rotation.y = sg * 0.3; piv.add(m); piv.rotation.z = -sg * 0.3; this.stache.push({ piv, sg }); } }
    // 头发：罩住头的球壳 + 着色器剪出发际线；后脑/波波头的体积用椭球
    const H = L.hair;
    const hairShellM = F(H.scalp || H.color, { rim: 0.8, cut: hairCutGLSL(H, L.cap ? 0 : 0.1), side: THREE.DoubleSide });
    const hairShell = sphere(R * 1.035, hairShellM, 1, 1, 1, 56, false); head.add(hairShell);
    for (const bk of H.back || []) { const low = (bk.u || 0) < -0.2;
      const m = sphere(R, M.hair, bk.rx * 1.03, bk.ry, low ? 0.72 : 1.0, 28); m.position.set(-(bk.s || 0) * R, bk.u * R, (bk.f - (low ? 0.1 : 0)) * R); head.add(m); }
    for (const l of H.locks || []) { const m = sphere(R, M.hair, l.w * 1.15, l.h, 0.1, 14); headDirLocal(l.lon, l.lat, m.position).multiplyScalar(R * 1.0); m.position.y -= l.h * 0.45 * R; m.rotation.y = l.lon; head.add(m); }
    if (L.ears) for (const sg of [-1, 1]) { const ear = sphere(R * 0.17, M.skin, 0.5, 1, 0.8, 12); headDirLocal(sg * 1.5, -0.1, ear.position).multiplyScalar(R * 1.0); head.add(ear); }
    // 鸭舌帽：帽身 + 帽带 + 帽檐 + 顶扣（略向后戴，眉眼露在外面）
    if (L.cap) { const C = L.cap; const cap = new THREE.Group(); head.add(cap); const mc = F(C.color, { rim: 0.7 }), mb = F(C.brim, { rim: 0.6 });
      const crown = sphere(R, mc, 1.1, 0.4, 1.14, 28); crown.position.set(0, R * 0.7, -R * 0.02);
      const band = sphere(R, mb, 1.015, 0.24, 1.02, 28); band.position.set(0, R * 0.56, -R * 0.03);
      const brim = sphere(R, mb, C.brimW * 1.35, 0.055, 0.42, 24); brim.position.set(0, R * 0.52, R * 0.84); brim.rotation.x = 0.2;
      cap.add(crown, band, brim); if (C.button) { const btn = sphere(R * 0.08, mb, 1, 0.6, 1, 10); btn.position.set(0, R * 1.09, -R * 0.02); cap.add(btn); }
      cap.rotation.x = -0.1; }
    // —— 围巾 / 衣领（挂在胸腔坐标系上）
    if (L.scarf) { const S = L.scarf; const ms = F(S.color, { rim: 0.7 }), md = F(S.dark, { rim: 0.6 });
      const sc = this.scarf = new THREE.Group(); g.add(sc);
      const t1 = mesh(new THREE.TorusGeometry(0.112 * k, 0.06 * k, 12, 28), ms); t1.rotation.x = Math.PI / 2; t1.scale.set(1.05, 0.95, 0.95);
      const t2 = mesh(new THREE.TorusGeometry(0.1 * k, 0.052 * k, 12, 28), md); t2.rotation.x = Math.PI / 2 + 0.16; t2.position.set(0.004, 0.05 * k, -0.008); t2.scale.set(1, 0.9, 0.8);
      const knot = sphere(0.05 * k, ms, 1, 1.1, 0.9, 14); knot.position.set(0.05 * k, -0.012, 0.1 * k);
      sc.add(t1, t2, knot);
      this.tail = new Tube(8, 10, ms); g.add(this.tail.mesh);
      this.tailEnd = mesh(new THREE.BoxGeometry(0.09 * k, 0.02, 0.02), md); g.add(this.tailEnd); }
    if (L.collar) { const mc = F(L.collar); const t = mesh(new THREE.TorusGeometry(0.092 * k, 0.036 * k, 10, 26), mc); t.rotation.x = Math.PI / 2 + 0.2; t.scale.set(1.1, 1, 1); this.collar = new THREE.Group(); this.collar.add(t); g.add(this.collar); }
    this.mats.push(fm);
  }

  setFade(on) {
    const tr = on < 0.999;
    for (const m of this.mats) { if (m === this.faceMat) { m.opacity = on; continue; } if (m.alphaToCoverage) { m.opacity = on; continue; } if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.opacity = on; }
    this.group.traverse((o) => { if (o.isMesh && o.userData.cast === undefined) o.userData.cast = o.castShadow; if (o.isMesh) o.castShadow = o.userData.cast && on > 0.5; });
  }

  // st: Actor.pose(t)；x: {lag:[vx,vy,vz] 胸口速度, wind, camPos:[x,y,z]}
  update(st, x = {}) {
    const sk = st.sk, b = this.body, L = this.look, k = b.scale, T = L.torso || {};
    this.group.visible = st.on > 0.01; if (!this.group.visible) return;
    this.setFade(clamp(st.on));
    const fr = sk.fr, cf = sk.chestFr; const left = mul(fr.r, -1), cleft = mul(cf.r, -1);
    // —— 躯干关键圈（尺寸同 engine/draw.js torsoRings）
    const tdL = norm(sub(sk.legL.kn, sk.legL.hip)), tdR = norm(sub(sk.legR.kn, sk.legR.hip));
    const sit = clamp(st.P._sit || 0); // 坐着时下摆顺着大腿铺开、并且要厚到盖得住大腿，否则深色的裤腿会从大衣里戳出来
    const td = norm(add(add(tdL, tdR), [0, -0.6 * (1 - 0.3 * sit), 0])); const hemLen = Math.max(0.03, b.hemLen * (T.hemLen ?? 1));
    const hc = addScaled(sk.pelvis, td, hemLen); const spread = Math.abs(dot(sub(sk.legL.kn, sk.legR.kn), fr.f));
    const zHem = norm(cross(left, mul(td, -1))); const zPel = norm(add(zHem, fr.f));
    const waistC = addScaled(sk.pelvis, sk.s1, b.spine1 * 0.4), chestC = addScaled(sk.chest, sk.s2, b.spine2 * 0.25);
    const dH = Math.max(b.hemD * (T.hemDK ?? 1) + spread * 0.35, sit * 0.135 * k), dW = b.bellyD * (T.bellyK ?? 1), dC = b.chestD * (T.chestDK ?? 1);
    const keys = [
      { c: addScaled(hc, td, 0.012), X: left, Z: zHem, rx: 0, rz: 0 },
      { c: hc, X: left, Z: zHem, rx: Math.max(b.hemW * (T.hemK ?? 1), sit * (b.hipW + 0.085 * k)), rz: dH },
      { c: sk.pelvis, X: left, Z: zPel, rx: (b.hipW + 0.075 * k) * (T.hipK ?? 1), rz: b.bellyD * (T.hipDK ?? 1) },
      { c: waistC, X: left, Z: fr.f, rx: b.waistW * (T.waistK ?? 1), rz: dW },
      { c: chestC, X: cleft, Z: cf.f, rx: b.shW * (T.chestK ?? 1), rz: dC },
      { c: sk.shC, X: cleft, Z: cf.f, rx: b.shW * (T.shK ?? 0.98) * 0.97, rz: b.chestD * 0.84 },
      { c: sk.neck, X: cleft, Z: cf.f, rx: 0.07 * k, rz: 0.064 * k },
      { c: addScaled(sk.neck, sk.s2, 0.02 * k), X: cleft, Z: cf.f, rx: 0, rz: 0 },
    ];
    layRings(this.torso, keys);
    // 脖子
    set(_a, sk.neck); set(_c, addScaled(sk.neckTop, sk.headFr.u, b.headR * 0.3)); _b.lerpVectors(_a, _c, 0.5);
    layLimb(this.neck, _a, _b, _c, [0.047 * k, 0.045 * k], 1, set(_d, cleft));
    // —— 四肢
    for (const side of ['L', 'R']) {
      const arm = side === 'L' ? sk.armL : sk.armR, leg = side === 'L' ? sk.legL : sk.legR; const ts = side === 'R' ? 1 : -1;
      set(_a, arm.sh); set(_b, arm.el); set(_c, arm.wr);
      layLimb(this.armT[side], _a, _b, _c, this.armR, 1.7, set(_d, cf.f));
      this.sh[side].position.copy(_a);
      // 手：沿前臂方向，拇指大致朝上（手垂着时朝前）
      const fd = norm(sub(arm.wr, arm.el)); let up = [0, 1, 0]; if (Math.abs(fd[1]) > 0.8) up = cf.f;
      let hx = cross(up, fd); if (Math.hypot(...hx) < 1e-3) hx = cf.r; hx = norm(hx); const hy = cross(fd, hx);
      const H = this.hand[side]; set(H.position, addScaled(arm.wr, fd, b.hand * 0.72)); basisQ(H.quaternion, hx, hy, fd);
      const shape = (side === 'L' ? st.shapeL : st.shapeR) || 'relaxed'; const S = this.handShapes[side]; const use = S[shape] ? shape : 'relaxed';
      for (const n in S) S[n].visible = n === use;
      const cu = this.cuff[side]; set(cu.position, addScaled(arm.wr, fd, -0.012 * k)); cu.quaternion.copy(H.quaternion);
      set(_a, leg.hip); set(_b, leg.kn); set(_c, leg.an);
      layLimb(this.legT[side], _a, _b, _c, this.legR, 2.0, set(_d, left));
      const F = this.foot[side]; F.position.set(leg.an[0], leg.an[1] - b.ankle + (leg.heel || 0) * 0.02 * k, leg.an[2]); F.rotation.set((leg.heel || 0) * 0.55, leg.yaw, 0, 'YXZ');
    }
    // 扣子：沿门襟（胸前→腰前→摆前）的二次曲线
    if (this.buttons.length) {
      const a = addScaled(addScaled(sk.chest, sk.s2, b.spine2 * 0.6), cf.f, dC * 0.99), m = addScaled(waistC, fr.f, dW * 1.0), c = addScaled(hc, zHem, dH * 0.98);
      for (const bt of this.buttons) { const u = bt.u; const p = add(add(mul(a, (1 - u) * (1 - u)), mul(m, 2 * u * (1 - u))), mul(c, u * u)); set(bt.m.position, add(p, mul(fr.r, 0.03 * k))); bt.m.visible = !(st.P._sit > 0.3 && u > 0.5); }
    }
    // —— 头：位置 sk.head，朝向 sk.headFr
    const hf = sk.headFr; const hl = mul(hf.r, -1);
    set(this.head.position, sk.head); basisQ(this.head.quaternion, hl, hf.u, hf.f);
    // 五官"借位"：贴着五官的壳比头骨的真实朝向更偏向镜头一点（头是球，壳在球上滑，不改变轮廓）
    const cam = x.camPos || [sk.head[0], sk.head[1], sk.head[2] + 13]; const tc = sub(cam, sk.head);
    let yawRel = Math.atan2(hf.f[0], hf.f[2]) - Math.atan2(tc[0], tc[2]); yawRel = Math.atan2(Math.sin(yawRel), Math.cos(yawRel));
    const facing = Math.cos(yawRel); const cheatK = L.cheat3d ?? 0.3;
    this.faceG.rotation.y = -cheatK * yawRel * clamp(facing * 2 + 1);
    this.face.draw(st.face, { side: yawRel > 0 ? 1 : -1, k: clamp((Math.abs(yawRel) - 0.3) / 0.6) });
    for (const s of this.stache) s.piv.rotation.z = -s.sg * (0.3 + (st.face.smile || 0) * 0.25) ;
    // —— 围巾
    if (this.scarf) {
      const sc = this.scarf; set(sc.position, addScaled(sk.neck, sk.s2, 0.02 * k)); basisQ(_q, cleft, sk.s2, cf.f); sc.quaternion.copy(_q).slerp(this.head.quaternion, 0.25);
      const lag = x.lag || [0, 0, 0]; const wind = x.wind || 0; const tl = L.scarf.tail * k;
      const off = 0.03 * k;
      const root = add(addScaled(sk.neck, cf.f, b.chestD * 0.8 + 0.02), mul(cleft, 0.05 * k));
      const mid = add(add(addScaled(chestC, cf.f, dC + off), mul(cleft, 0.055 * k)), [-lag[0] * 0.03, 0, -lag[2] * 0.02]);
      const wy = clamp((tl - b.spine2 * 0.9) / (b.spine1 * 0.6 + 1e-3));
      const endBase = [lerp(chestC[0], waistC[0], wy), lerp(chestC[1], waistC[1], wy), lerp(chestC[2], waistC[2], wy)];
      const end = add(add(addScaled(endBase, fr.f, lerp(dC, dW, wy) + off * 1.3), mul(left, 0.06 * k)), [-lag[0] * 0.09 + wind * 0.012, Math.abs(lag[0]) * 0.02, -lag[2] * 0.05]);
      set(_a, root); set(_b, mid); set(_c, end); const tube = this.tail; const fl = set(_d, cleft).clone();
      const A2 = V3(), B2 = V3(), C2 = V3(), tt = V3(), xx = V3(), zz = V3();
      for (let i = 0; i < tube.nR; i++) { const u = i / (tube.nR - 1);
        limbPoint(_a, _b, _c, 1.0, u, A2); limbPoint(_a, _b, _c, 1.0, Math.min(1, u + 0.03), C2); limbPoint(_a, _b, _c, 1.0, Math.max(0, u - 0.03), B2);
        tt.subVectors(C2, B2).normalize(); xx.copy(fl).addScaledVector(tt, -fl.dot(tt)).normalize(); zz.crossVectors(xx, tt);
        tube.ring(i, A2, xx, zz, 0.046 * k, 0.017 * k);
        if (i === tube.nR - 1) { this.tailEnd.position.copy(A2); this.tailEnd.quaternion.setFromRotationMatrix(_m.makeBasis(xx, tt, zz)); } }
      tube.commit();
    }
    if (this.collar) { set(this.collar.position, addScaled(sk.neck, sk.s2, -0.012 * k)); basisQ(this.collar.quaternion, cleft, sk.s2, cf.f); }
  }
}
