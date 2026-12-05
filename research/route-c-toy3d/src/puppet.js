// puppet.js — 程序化「毛毡玩偶」演员：
//   Rig    纯数学：把高层控制量（骨盆、脊柱弯曲、手脚目标…）解成世界坐标的姿势
//   Puppet 网格：可弯曲的管状身体/四肢（每帧在 CPU 上重建顶点）+ 头、帽子、围巾等刚性零件
import * as THREE from 'three';
import { felt } from './materials.js';
import { Face, FACE_STYLES, FACE_AZ, FACE_POL0, FACE_POL } from './face.js';
import { ik2, clamp, lerp, V3, deg } from './util.js';

const _v = V3(), _v2 = V3(), _v3 = V3(), _x = V3(), _z = V3(), _t = V3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler();
const _m = new THREE.Matrix4();
const X_AXIS = V3(1, 0, 0), Y_AXIS = V3(0, 1, 0), Z_AXIS = V3(0, 0, 1);

// ───────────────────────────── Tube ─────────────────────────────
export class Tube {
  constructor(nR, nS, material, colorFn = null) {
    this.nR = nR; this.nS = nS;
    const nv = nR * (nS + 1);
    this.pos = new Float32Array(nv * 3);
    this.nor = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const idx = [];
    for (let i = 0; i < nR; i++) for (let s = 0; s <= nS; s++) {
      const k = i * (nS + 1) + s;
      uv[k * 2] = s / nS * 2; uv[k * 2 + 1] = i / (nR - 1) * 1.2;
    }
    for (let i = 0; i < nR - 1; i++) for (let s = 0; s < nS; s++) {
      const a = i * (nS + 1) + s, b = a + 1, c = a + nS + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (colorFn) {
      const col = new Float32Array(nv * 3);
      for (let i = 0; i < nR; i++) for (let s = 0; s <= nS; s++) { const c = colorFn(i, s % nS, nS), k = (i * (nS + 1) + s) * 3; col[k] = c[0]; col[k + 1] = c[1]; col[k + 2] = c[2]; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    g.setIndex(idx);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.centers = []; for (let i = 0; i < nR; i++) this.centers.push(V3());
    this.cs = []; this.sn = [];
    for (let s = 0; s <= nS; s++) { const a = s / nS * Math.PI * 2; this.cs.push(Math.cos(a)); this.sn.push(Math.sin(a)); }
  }
  // 第 i 圈：圆心 c，截面轴 X/Z（单位向量，Z×X = 管的前进方向），半径 rx/rz
  ring(i, c, X, Z, rx, rz) {
    this.centers[i].copy(c);
    const p = this.pos, o = i * (this.nS + 1) * 3;
    for (let s = 0; s <= this.nS; s++) {
      const a = this.cs[s] * rx, b = this.sn[s] * rz, k = o + s * 3;
      p[k] = c.x + X.x * a + Z.x * b; p[k + 1] = c.y + X.y * a + Z.y * b; p[k + 2] = c.z + X.z * a + Z.z * b;
    }
  }
  commit() {
    const { nR, nS, pos: p, nor: n } = this, W = nS + 1;
    for (let i = 0; i < nR; i++) {
      const iu = Math.min(i + 1, nR - 1), id = Math.max(i - 1, 0);
      for (let s = 0; s < nS; s++) {
        const sa = (s + 1) % nS, sb = (s - 1 + nS) % nS;
        const k = (i * W + s) * 3, ka = (i * W + sa) * 3, kb = (i * W + sb) * 3, ku = (iu * W + s) * 3, kd = (id * W + s) * 3;
        const ax = p[ka] - p[kb], ay = p[ka + 1] - p[kb + 1], az = p[ka + 2] - p[kb + 2];
        const sx = p[ku] - p[kd], sy = p[ku + 1] - p[kd + 1], sz = p[ku + 2] - p[kd + 2];
        let nx = sy * az - sz * ay, ny = sz * ax - sx * az, nz = sx * ay - sy * ax;
        let l = Math.hypot(nx, ny, nz);
        if (l < 1e-9) { // 收口的圈：法线沿轴向
          const c = this.centers[i], o = this.centers[i === 0 ? 1 : nR - 2];
          nx = c.x - o.x; ny = c.y - o.y; nz = c.z - o.z; l = Math.hypot(nx, ny, nz) || 1;
        }
        n[k] = nx / l; n[k + 1] = ny / l; n[k + 2] = nz / l;
      }
      const k0 = (i * W) * 3, k1 = (i * W + nS) * 3;
      n[k1] = n[k0]; n[k1 + 1] = n[k0 + 1]; n[k1 + 2] = n[k0 + 2];
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }
}

// 沿「肩-肘-腕」的有理二次贝塞尔铺管（w 越大越贴近拐角），四肢看起来像填充布偶而不是关节积木
const _A = V3(), _B = V3(), _C = V3(), _ref = V3(), _prev = V3();
function limbPoint(a, e, b, w, u, out) {
  const k0 = (1 - u) * (1 - u), k1 = 2 * w * u * (1 - u), k2 = u * u, d = k0 + k1 + k2;
  return out.set((a.x * k0 + e.x * k1 + b.x * k2) / d, (a.y * k0 + e.y * k1 + b.y * k2) / d, (a.z * k0 + e.z * k1 + b.z * k2) / d);
}
function layLimb(tube, a, e, b, radii, w = 1.8, refHint = null) {
  const n = tube.nR;
  _ref.copy(refHint || X_AXIS);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    limbPoint(a, e, b, w, u, _A);
    limbPoint(a, e, b, w, Math.max(0, u - 0.02), _B);
    limbPoint(a, e, b, w, Math.min(1, u + 0.02), _C);
    _t.subVectors(_C, _B).normalize();
    _x.copy(_ref).addScaledVector(_t, -_ref.dot(_t));
    if (_x.lengthSq() < 1e-6) _x.set(0, 0, 1).addScaledVector(_t, -_t.z);
    _x.normalize(); _ref.copy(_x);
    _z.crossVectors(_x, _t);
    const fr = u * (radii.length - 1), i0 = Math.min(radii.length - 2, Math.floor(fr)), f = fr - i0;
    const r = lerp(radii[i0], radii[i0 + 1], f);
    tube.ring(i, _A, _x, _z, r, r);
  }
  tube.commit();
}

// ───────────────────────────── Rig ─────────────────────────────
export class Rig {
  constructor(spec) {
    this.s = spec;
    const prof = spec.body;
    this.j0 = prof.findIndex((r) => r[0] >= 0); // 第一个脊柱圈
    // 脊柱弯曲在各圈的分配（腰和上背多，骨盆和脖根少）
    this.w = prof.map((r) => (r[0] <= 0 || r[0] > spec.neckY + 1e-6 ? 0 : Math.sin(Math.PI * clamp(r[0] / spec.neckY * 0.85 + 0.08))));
    const sum = this.w.reduce((a, b) => a + b, 0);
    this.w = this.w.map((x) => x / sum);
  }

  // 身体主干 + 腿。c: {x,y,z,yaw,pitch,roll,bendF,bendS,twist,stretch,hemTilt,footL,footR}
  solveBody(c) {
    const s = this.s, prof = s.body, n = prof.length;
    const B = { c, ringC: [], ringQ: [], rig: this };
    B.pelvisPos = V3(c.x, c.y, c.z);
    B.pelvisQ = new THREE.Quaternion().setFromEuler(_e.set(c.pitch || 0, c.yaw || 0, c.roll || 0, 'YXZ'));
    B.fwd = V3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
    const st = c.stretch ?? 1;
    const qH = new THREE.Quaternion().copy(B.pelvisQ).multiply(_q.setFromAxisAngle(X_AXIS, -(c.hemTilt || 0)));
    let q = B.pelvisQ.clone(), pos = B.pelvisPos.clone();
    for (let j = 0; j < n; j++) {
      const y = prof[j][0];
      if (y < 0) {
        B.ringC.push(V3(0, y * (1 - 0.35 * clamp((c.hemTilt || 0) / 1.2)), 0).applyQuaternion(qH).add(B.pelvisPos));
        B.ringQ.push(qH.clone());
      } else {
        const yPrev = Math.max(0, j > 0 ? prof[j - 1][0] : 0);
        pos = pos.clone().add(_v.set(0, (y - yPrev) * st, 0).applyQuaternion(q));
        const w = this.w[j];
        if (w > 0) {
          _q.setFromEuler(_e.set((c.bendF || 0) * w, (c.twist || 0) * w, (c.bendS || 0) * w, 'YXZ'));
          q = q.clone().multiply(_q);
        }
        B.ringC.push(pos); B.ringQ.push(q.clone());
      }
    }
    B.chest = this.frameAt(B, s.shoulderY);
    B.neck = this.frameAt(B, s.neckY);
    _e.setFromQuaternion(B.chest.q, 'YXZ'); B.chestYaw = _e.y; B.chestPitch = _e.x;
    // 腿
    B.legs = {};
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? 1 : -1, f = side === 'L' ? c.footL : c.footR;
      const hip = V3(sg * s.hipW, -0.02, 0).applyQuaternion(B.pelvisQ).add(B.pelvisPos);
      const fq = new THREE.Quaternion().setFromEuler(_e.set(f.pitch || 0, f.yaw || 0, 0, 'YXZ'));
      const ankleT = V3(0, s.ankleH, -0.012).applyQuaternion(fq).add(f.pos);
      const pole = V3(sg * 0.18, 0.1, 1).applyQuaternion(_q.setFromAxisAngle(Y_AXIS, lerp(c.yaw, f.yaw || 0, 0.5)));
      const knee = V3(), ankle = V3();
      ik2(hip, ankleT, s.thigh, s.shin, pole, knee, ankle, 1.1);
      // 脚跟着实际踝位置（拉伸不够时脚会离地而不是腿被扯断）
      const footPos = f.pos.clone().add(_v.subVectors(ankle, ankleT));
      B.legs[side] = { hip, knee, ankle, footPos, footQ: fq };
    }
    return B;
  }

  // 身体表面某高度处的坐标系（中心 + 朝向 + 椭圆半径）
  frameAt(B, y) {
    const prof = this.s.body;
    let j = this.j0;
    while (j + 1 < prof.length - 1 && prof[j + 1][0] < y) j++;
    const a = prof[j], b = prof[j + 1];
    const f = clamp((y - a[0]) / (b[0] - a[0]));
    return {
      pos: V3().lerpVectors(B.ringC[j], B.ringC[j + 1], f),
      q: B.ringQ[j].clone().slerp(B.ringQ[j + 1], f),
      rx: lerp(a[1], b[1], f), rz: lerp(a[2], b[2], f),
    };
  }
  // 把局部坐标转到世界：space 'p' 骨盆、'c' 胸、'r' 根（只含朝向，y 从地面起）、'w' 世界
  toWorld(B, space, p, out = V3()) {
    out.set(p[0], p[1], p[2]);
    if (space === 'p') return out.applyQuaternion(B.pelvisQ).add(B.pelvisPos);
    if (space === 'c') return out.applyQuaternion(B.chest.q).add(B.chest.pos);
    if (space === 'r') return out.applyAxisAngle(Y_AXIS, B.c.yaw).add(_v.set(B.c.x, 0, B.c.z));
    return out;
  }

  // 上半身：头、手臂。u: {shL:[up,fwd], shR, headYaw, headPitch, headRoll, headOff:[x,y,z], headSquash, handL:{pos,pole,roll}, handR}
  solveUpper(B, u) {
    const s = this.s, P = { B, arms: {} };
    // 头：世界朝向（由视线层给出），支点在脖根
    const off = u.headOff || [0, 0, 0];
    P.headPivot = V3(off[0], off[1], off[2]).applyQuaternion(B.neck.q).add(B.neck.pos);
    P.headQ = new THREE.Quaternion().setFromEuler(_e.set(u.headPitch || 0, u.headYaw || 0, u.headRoll || 0, 'YXZ'));
    P.headCenter = V3(0, s.headC, 0).applyQuaternion(P.headQ).add(P.headPivot);
    P.headSquash = u.headSquash ?? 1;
    for (const side of ['L', 'R']) {
      const sg = side === 'L' ? 1 : -1, sh = (side === 'L' ? u.shL : u.shR) || [0, 0], h = side === 'L' ? u.handL : u.handR;
      const shoulder = V3(sg * s.shoulderW, sh[0], sh[1]).applyQuaternion(B.chest.q).add(B.chest.pos);
      const el = V3(), wr = V3();
      const pole = h.pole ? h.pole.clone() : V3(sg * 0.6, -0.5, -0.6).applyQuaternion(B.chest.q);
      // h.pos 是「手心」想去的位置：手腕目标要沿前臂方向退回 handOff（迭代两次即可）
      const wt = h.pos.clone().addScaledVector(_v.subVectors(h.pos, shoulder).normalize(), -s.handOff);
      for (let it = 0; it < 2; it++) {
        ik2(shoulder, wt, s.upper, s.fore, pole, el, wr, 1.15);
        wt.copy(h.pos).addScaledVector(_v.subVectors(wr, el).normalize(), -s.handOff);
      }
      ik2(shoulder, wt, s.upper, s.fore, pole, el, wr, 1.15);
      // 手的朝向：沿前臂，拇指大致朝上
      const f = _v.subVectors(wr, el).normalize();
      const up = _v2.copy(h.up || Y_AXIS);
      const hx = _v3.crossVectors(up, f);
      if (hx.lengthSq() < 1e-4) hx.crossVectors(B.fwd, f);
      hx.normalize();
      const hy = V3().crossVectors(f, hx);
      const hq = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(hx, hy, f));
      if (h.roll) hq.multiply(_q.setFromAxisAngle(Z_AXIS, h.roll));
      P.arms[side] = { sh: shoulder, el, wr, q: hq, hand: wr.clone().addScaledVector(f, s.handOff) };
    }
    return P;
  }
}

// ───────────────────────────── 造型规格 ─────────────────────────────
export const SPECS = {
  xiaoman: {
    kind: 'xiaoman',
    standH: 0.335, hipW: 0.068, thigh: 0.16, shin: 0.16, ankleH: 0.05,
    //      y      rx     rz
    body: [[-0.070, 0.000, 0.000], [-0.092, 0.150, 0.132], [-0.070, 0.172, 0.150], [-0.02, 0.160, 0.138],
      [0.0, 0.153, 0.132], [0.05, 0.138, 0.120], [0.10, 0.126, 0.110], [0.15, 0.120, 0.105], [0.20, 0.118, 0.103],
      [0.245, 0.108, 0.096], [0.28, 0.085, 0.080], [0.30, 0.055, 0.055], [0.315, 0.0, 0.0]],
    shoulderY: 0.232, shoulderW: 0.112, neckY: 0.30, headC: 0.165, headR: 0.185,
    upper: 0.155, fore: 0.15, handOff: 0.04,
    armR: [0.058, 0.054, 0.052, 0.056], legR: [0.060, 0.054, 0.048, 0.046],
    col: { coat: 0xe2a63a, coatDark: 0xb87f22, skin: 0xf2c4a2, hair: 0x3a2a24, scarf: 0xc8433a, scarfDark: 0x9e2f2c, leg: 0x2c3350, boot: 0x7a4a2e, mitt: 0xc8433a, cuff: 0xf3ead8, nose: 0xeaa58c },
  },
  laozhou: {
    kind: 'laozhou',
    standH: 0.34, hipW: 0.082, thigh: 0.165, shin: 0.16, ankleH: 0.05,
    body: [[-0.165, 0.000, 0.000], [-0.185, 0.165, 0.150], [-0.160, 0.186, 0.168], [-0.08, 0.190, 0.176],
      [0.0, 0.196, 0.186], [0.05, 0.198, 0.190], [0.10, 0.192, 0.182], [0.15, 0.182, 0.168], [0.20, 0.172, 0.154],
      [0.25, 0.158, 0.140], [0.285, 0.130, 0.118], [0.31, 0.085, 0.085], [0.33, 0.0, 0.0]],
    shoulderY: 0.238, shoulderW: 0.150, neckY: 0.31, headC: 0.155, headR: 0.188,
    upper: 0.172, fore: 0.165, handOff: 0.045,
    armR: [0.066, 0.060, 0.056, 0.058], legR: [0.064, 0.058, 0.052, 0.050],
    col: { coat: 0x5f6652, coatDark: 0x464c3e, skin: 0xd9a180, hair: 0xbdbab3, cap: 0x4a3d33, capDark: 0x382d26, leg: 0x33313a, boot: 0x241f1f, nose: 0xcf7a66, knit: 0x7c3b34 },
  },
};

// ───────────────────────────── Puppet ─────────────────────────────
function mesh(geo, mat, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
const sphere = (r, mat, sx = 1, sy = 1, sz = 1, seg = 20) => { const m = mesh(new THREE.SphereGeometry(r, seg, Math.round(seg * 0.7)), mat); m.scale.set(sx, sy, sz); return m; };

export class Puppet {
  constructor(specName) {
    const s = this.spec = SPECS[specName];
    this.rig = new Rig(s);
    const c = s.col;
    const g = this.group = new THREE.Group();
    const M = this.mat = {
      coat: felt(c.coat), coatDark: felt(c.coatDark), skin: felt(c.skin, { rim: 0.45 }), hair: felt(c.hair, { rim: 0.8 }),
      leg: felt(c.leg), boot: felt(c.boot), nose: felt(c.nose, { rim: 0.3 }),
    };
    // 身体与四肢
    // 身体：顶点色画出门襟和下摆的深色滚边（不用贴图）
    const bodyMat = felt(c.coat); bodyMat.vertexColors = true;
    const nb = s.body.length;
    this.body = new Tube(nb, 32, bodyMat, (i, sd, nS) => {
      const front = Math.min(Math.abs(sd - nS / 4), nS - Math.abs(sd - nS / 4));
      let k = 1;
      if (front < 0.6 && i < nb - 2) k = 0.72;
      if (i <= 2) k = Math.min(k, i === 2 ? 0.74 : 0.6);
      return [k, k, k];
    });
    g.add(this.body.mesh);
    this.armT = { L: new Tube(10, 12, M.coat), R: new Tube(10, 12, M.coat) };
    this.legT = { L: new Tube(9, 12, M.leg), R: new Tube(9, 12, M.leg) };
    this.shoulder = { L: sphere(s.armR[0] * 1.06, M.coat), R: sphere(s.armR[0] * 1.06, M.coat) };
    this.hand = { L: new THREE.Group(), R: new THREE.Group() };
    this.foot = { L: new THREE.Group(), R: new THREE.Group() };
    for (const side of ['L', 'R']) {
      g.add(this.armT[side].mesh, this.legT[side].mesh, this.shoulder[side], this.hand[side], this.foot[side]);
      const sg = side === 'L' ? 1 : -1;
      // 手：连指手套/大手掌（+z 沿前臂方向，+y 拇指侧）
      const hm = s.kind === 'xiaoman' ? (M.mitt ||= felt(c.mitt)) : M.skin;
      const hs = s.kind === 'xiaoman' ? 1 : 1.12;
      const palm = sphere(0.05 * hs, hm, 0.82, 1.0, 1.18); palm.position.z = 0.012;
      const thumb = sphere(0.022 * hs, hm, 1, 1, 1.3, 10); thumb.position.set(-sg * 0.012, 0.042 * hs, 0.012); thumb.rotation.x = -0.5;
      this.hand[side].add(palm, thumb);
      const cuffM = s.kind === 'xiaoman' ? (M.cuff ||= felt(c.cuff)) : M.coatDark;
      const cuff = mesh(new THREE.TorusGeometry(s.armR[3] * 0.98, 0.018, 8, 18), cuffM);
      cuff.position.z = -s.handOff + 0.004; this.hand[side].add(cuff);
      // 脚：圆头靴（+z 脚尖）
      const boot = sphere(0.058, M.boot, 0.95, 0.80, 1.55); boot.position.set(0, 0.040, 0.022);
      const sole = sphere(0.058, M.boot, 1.0, 0.35, 1.6); sole.position.set(0, 0.014, 0.022);
      this.foot[side].add(boot, sole);
      if (s.kind === 'xiaoman') {
        const top = mesh(new THREE.TorusGeometry(0.047, 0.016, 8, 16), M.cuff); top.rotation.x = Math.PI / 2; top.position.set(0, 0.082, -0.012);
        this.foot[side].add(top);
      }
    }
    // 头
    const R = s.headR;
    this.head = new THREE.Group(); g.add(this.head);
    this.headIn = new THREE.Group(); this.headIn.position.y = s.headC; this.head.add(this.headIn);
    const hsx = s.kind === 'laozhou' ? 1.08 : 1.04, hsy = s.kind === 'laozhou' ? 0.95 : 0.96, hsz = 1.0;
    this.headIn.add(sphere(R, M.skin, hsx, hsy, hsz, 56));
    this.face = new Face(FACE_STYLES[s.kind]);
    const fm = felt(0xffffff, { tex: false, map: this.face.texture, transparent: true, rim: 0.0 });
    fm.depthWrite = false; fm.polygonOffset = true; fm.polygonOffsetFactor = -2; fm.polygonOffsetUnits = -2;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(R * 1.004, 48, 32, Math.PI / 2 - deg(FACE_AZ / 2), deg(FACE_AZ), deg(FACE_POL0), deg(FACE_POL)), fm);
    shell.scale.set(hsx, hsy, hsz); shell.receiveShadow = false; shell.renderOrder = 2; // 贴着头皮的壳若接收阴影，会被头自己的阴影（acne）盖黑
    this.headIn.add(shell);
    this.extras = {};
    if (s.kind === 'xiaoman') this._buildXiaoman(M, c, R); else this._buildLaozhou(M, c, R);
  }

  _buildXiaoman(M, c, R) {
    const h = this.headIn, s = this.spec;
    const nose = sphere(R * 0.085, M.nose, 1, 0.9, 1, 12); nose.position.set(0, -R * 0.17, R * 0.985); h.add(nose);
    // 头发：包住整个头的球壳，在片元着色器里按「方位角/仰角的圆角矩形」剪出脸的开口（斜刘海 = 开口上沿是斜的），边缘光滑
    const HAIR_CUT = `bool cutAway(vec3 d){ float az = atan(d.x, d.z); float el = asin(clamp(d.y, -1.0, 1.0));
      vec2 p = vec2(az, el - 0.22*az + 1.02);           // 开口中心在脸的下方很远处，上沿约在仰角 32° 并向一侧倾斜
      vec2 q = abs(p) - (vec2(1.02, 1.56) - 0.42); float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.42;
      return sd < 0.0; }`;
    const hm = felt(c.hair, { rim: 0.8, cut: HAIR_CUT, side: THREE.DoubleSide });
    const cap = sphere(R * 1.05, hm, 1.06, 1.0, 1.04, 56); cap.position.set(0, R * 0.035, -R * 0.03); cap.castShadow = false; h.add(cap); // 阴影通道不认 discard，整球会把脸罩黑
    const tuft = sphere(R * 0.2, M.hair, 1.5, 0.6, 0.8, 12); tuft.position.set(-R * 0.66, R * 0.44, R * 0.70); tuft.rotation.set(-0.4, 0.6, 0.9); h.add(tuft);
    const bun = sphere(R * 0.30, M.hair, 1, 0.9, 1, 16); bun.position.set(0, R * 1.08, -R * 0.36); h.add(bun);
    const tie = mesh(new THREE.TorusGeometry(R * 0.17, R * 0.05, 8, 16), felt(c.scarf)); tie.position.set(0, R * 0.95, -R * 0.30); tie.rotation.x = Math.PI / 2 - 0.5; h.add(tie);
    // 围巾（挂在胸口坐标系上）
    const sc = this.extras.scarf = new THREE.Group(); this.group.add(sc);
    const ms = M.scarf = felt(c.scarf, { rim: 0.7 }), msd = felt(c.scarfDark, { rim: 0.6 });
    const t1 = mesh(new THREE.TorusGeometry(0.098, 0.052, 12, 28), ms); t1.rotation.x = Math.PI / 2; t1.scale.set(1, 1, 0.85);
    const t2 = mesh(new THREE.TorusGeometry(0.088, 0.045, 12, 28), msd); t2.rotation.x = Math.PI / 2 + 0.16; t2.position.set(0.004, 0.04, -0.004); t2.scale.set(1, 1, 0.8);
    const knot = sphere(0.05, ms, 1, 1.1, 0.9, 14); knot.position.set(0.075, -0.012, 0.085);
    sc.add(t1, t2, knot);
    this.extras.tail = new Tube(7, 10, ms); this.group.add(this.extras.tail.mesh);
    this.extras.tailEnd = mesh(new THREE.BoxGeometry(0.085, 0.022, 0.02), msd); this.group.add(this.extras.tailEnd);
    // 牛角扣 + 口袋
    this.extras.buttons = [];
    const bm = felt(0x5a3a24);
    for (const y of [0.06, 0.125, 0.19]) { const b = sphere(0.016, bm, 1.6, 0.8, 0.7, 10); this.group.add(b); this.extras.buttons.push({ m: b, y, a: 0 }); }
    for (const a of [-0.9, 0.9]) { const p = mesh(new THREE.BoxGeometry(0.07, 0.012, 0.02), M.coatDark); this.group.add(p); this.extras.buttons.push({ m: p, y: 0.03, a }); }
  }

  _buildLaozhou(M, c, R) {
    const h = this.headIn;
    const nose = sphere(R * 0.20, M.nose, 1.05, 0.95, 1, 16); nose.position.set(0, -R * 0.22, R * 0.96); h.add(nose);
    for (const sg of [-1, 1]) { const ear = sphere(R * 0.2, M.skin, 0.5, 1, 0.8, 12); ear.position.set(sg * R * 1.06, -R * 0.08, -R * 0.05); h.add(ear); }
    // 花白头发（帽子下面露出一圈）+ 八字胡
    const Z_HAIR_CUT = `bool cutAway(vec3 d){ float az = abs(atan(d.x, d.z)); float el = asin(clamp(d.y, -1.0, 1.0));
      // 只留两鬓和后脑一圈：前方（|方位角| < 1.2）剪掉，下沿在仰角 -0.35 以下也剪掉
      float front = 1.22 - az + 0.25*max(0.0, el); return front > 0.0 || el < -0.42 + 0.12*cos(az*2.0); }`;
    const hair = sphere(R * 1.045, felt(c.hair, { rim: 0.8, cut: Z_HAIR_CUT, side: THREE.DoubleSide }), 1.085, 0.97, 1.03, 48); hair.castShadow = false; h.add(hair);
    this.extras.stache = [];
    for (const sg of [-1, 1]) {
      const piv = new THREE.Group(); piv.position.set(sg * R * 0.04, -R * 0.40, R * 0.93); h.add(piv);
      const m = sphere(R * 0.2, M.hair, 1.45, 0.55, 0.6, 14); m.position.set(sg * R * 0.2, -R * 0.03, -R * 0.02); m.rotation.y = sg * 0.35; piv.add(m);
      piv.rotation.z = -sg * 0.32; this.extras.stache.push({ piv, sg });
    }
    // 鸭舌帽：帽身 + 帽檐 + 顶扣
    const cap = this.extras.cap = new THREE.Group(); h.add(cap);
    const mc = M.cap = felt(c.cap, { rim: 0.7 }), mcd = felt(c.capDark);
    const crown = sphere(R, mc, 1.06, 0.34, 1.10, 28); crown.position.set(0, R * 0.74, -R * 0.02);
    const band = sphere(R, mcd, 0.99, 0.22, 1.0, 28); band.position.set(0, R * 0.62, -R * 0.03);
    const brim = sphere(R, mcd, 0.70, 0.06, 0.40, 24); brim.position.set(0, R * 0.60, R * 0.80); brim.rotation.x = 0.16;
    const btn = sphere(R * 0.08, mcd, 1, 0.6, 1, 10); btn.position.set(0, R * 1.08, -R * 0.02);
    cap.add(crown, band, brim, btn); cap.rotation.x = -0.10;
    // 竖起的大衣领 + 里面的毛衣领
    const col = this.extras.collar = new THREE.Group(); this.group.add(col);
    const t1 = mesh(new THREE.TorusGeometry(0.105, 0.042, 12, 28), M.coatDark); t1.rotation.x = Math.PI / 2 + 0.22; t1.scale.set(1.08, 1, 1.0);
    const t2 = mesh(new THREE.TorusGeometry(0.075, 0.04, 10, 24), felt(c.knit)); t2.rotation.x = Math.PI / 2 + 0.1; t2.position.set(0, 0.035, 0.0);
    col.add(t1, t2);
    this.extras.buttons = [];
    const bm = felt(0x2c2a26);
    for (const y of [0.04, 0.12, 0.20]) { const b = sphere(0.017, bm, 1, 1, 0.5, 10); this.group.add(b); this.extras.buttons.push({ m: b, y, a: 0.10 }); }
    for (const a of [-1.0, 1.0]) { const p = mesh(new THREE.BoxGeometry(0.085, 0.014, 0.022), M.coatDark); this.group.add(p); this.extras.buttons.push({ m: p, y: 0.0, a }); }
  }

  // P: Rig.solveUpper 的结果；fx: {breathe, faceParams, lag:{chestPrev1, chestPrev2}, stache}
  apply(P, fx = {}) {
    const s = this.spec, B = P.B, c = B.c;
    const prof = s.body, sq = 1 / Math.sqrt(c.stretch ?? 1), br = fx.breathe || 0;
    for (let j = 0; j < prof.length; j++) {
      const q = B.ringQ[j];
      _x.copy(X_AXIS).applyQuaternion(q); _z.copy(Z_AXIS).applyQuaternion(q);
      const chestW = clamp(1 - Math.abs(prof[j][0] - s.shoulderY * 0.8) / 0.14);
      const kb = 1 + br * 0.035 * chestW;
      this.body.ring(j, B.ringC[j], _x, _z, prof[j][1] * sq * (1 + br * 0.012 * chestW), prof[j][2] * sq * kb);
    }
    this.body.commit();
    for (const side of ['L', 'R']) {
      const a = P.arms[side], l = B.legs[side];
      layLimb(this.armT[side], a.sh, a.el, a.wr, s.armR, 1.7, _v.copy(Z_AXIS).applyQuaternion(B.chest.q));
      this.shoulder[side].position.copy(a.sh);
      this.hand[side].position.copy(a.hand); this.hand[side].quaternion.copy(a.q);
      layLimb(this.legT[side], l.hip, l.knee, l.ankle, s.legR, 2.2, _v.copy(X_AXIS).applyQuaternion(B.pelvisQ));
      this.foot[side].position.copy(l.footPos); this.foot[side].quaternion.copy(l.footQ);
    }
    this.head.position.copy(P.headPivot); this.head.quaternion.copy(P.headQ);
    const hs = P.headSquash; this.head.scale.set(1 / Math.sqrt(hs), hs, 1 / Math.sqrt(hs));
    if (fx.face) this.face.draw(fx.face);
    // 钉在身体表面的小件
    for (const b of this.extras.buttons) {
      const f = this.rig.frameAt(B, b.y);
      b.m.position.set(Math.sin(b.a) * f.rx * sq, 0, Math.cos(b.a) * f.rz * sq * 1.0).applyQuaternion(f.q).add(f.pos);
      b.m.quaternion.copy(f.q).multiply(_q.setFromAxisAngle(Y_AXIS, b.a));
    }
    if (this.extras.scarf) {
      const sc = this.extras.scarf;
      sc.position.copy(B.neck.pos).add(_v.set(0, -0.012, 0.004).applyQuaternion(B.neck.q));
      // 围巾跟一点头的转动，才不像套在脖子上的轮胎
      sc.quaternion.copy(B.neck.q).slerp(P.headQ, 0.3);
      // 垂下的一截：根部在结上，末端滞后（lag）形成跟随
      const root = _v2.set(0.075, -0.035, 0.09).applyQuaternion(sc.quaternion).add(sc.position).clone();
      const lag = fx.lag || [root, root];
      const L = 0.20, tube = this.extras.tail;
      const tipT = V3().copy(root).add(_v.set(0.01, -L, 0.01)).add(_v3.subVectors(lag[1], root).multiplyScalar(0.9));
      const midT = V3().copy(root).add(_v.set(0.004, -L * 0.5, 0.012)).add(_v3.subVectors(lag[0], root).multiplyScalar(0.6));
      // 不许穿进身体：把中段/末端推到身体前表面之外
      for (const p of [midT, tipT]) {
        const f = this.rig.frameAt(B, clamp(_v.subVectors(p, B.pelvisPos).applyQuaternion(_q.copy(B.pelvisQ).invert()).y, 0.0, 0.28));
        _v.subVectors(p, f.pos).applyQuaternion(_q.copy(f.q).invert());
        const rr = Math.hypot(_v.x / (f.rx + 0.018), _v.z / (f.rz + 0.018));
        if (rr < 1) { _v.x /= rr; _v.z /= rr; p.copy(_v.applyQuaternion(f.q).add(f.pos)); }
      }
      const fl = _v.copy(X_AXIS).applyQuaternion(sc.quaternion).clone();
      for (let i = 0; i < tube.nR; i++) {
        const u = i / (tube.nR - 1);
        limbPoint(root, midT, tipT, 1.0, u, _A); limbPoint(root, midT, tipT, 1.0, Math.min(1, u + 0.03), _C); limbPoint(root, midT, tipT, 1.0, Math.max(0, u - 0.03), _B);
        _t.subVectors(_C, _B).normalize();
        _x.copy(fl).addScaledVector(_t, -fl.dot(_t)).normalize(); _z.crossVectors(_x, _t);
        tube.ring(i, _A, _x, _z, 0.043, 0.016);
        if (i === tube.nR - 1) { this.extras.tailEnd.position.copy(_A); this.extras.tailEnd.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _t, _z)); }
      }
      tube.commit();
    }
    if (this.extras.collar) {
      this.extras.collar.position.copy(B.neck.pos).add(_v.set(0, -0.02, 0.0).applyQuaternion(B.neck.q));
      this.extras.collar.quaternion.copy(B.neck.q);
    }
    if (this.extras.stache) for (const m of this.extras.stache) m.piv.rotation.z = -m.sg * (0.32 + (fx.stache || 0) * 0.3);
  }
}
