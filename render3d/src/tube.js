// tube.js — 每帧在 CPU 上重建顶点的「软管」网格（移植自 research/route-c-toy3d/src/puppet.js 的 Tube / layLimb）。
// 这里的输入不再是自解的 Rig，而是引擎骨架（engine/puppet.js solve() 的世界坐标关节）。
import * as THREE from 'three';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;

export class Tube {
  // colorFn(u 0..1 沿管, a 0..1 绕圈) → [r,g,b] 乘色（顶点色）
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
      for (let i = 0; i < nR; i++) for (let s = 0; s <= nS; s++) { const c = colorFn(i / (nR - 1), (s % nS) / nS), k = (i * (nS + 1) + s) * 3; col[k] = c[0]; col[k + 1] = c[1]; col[k + 2] = c[2]; }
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

// 沿「根-中-末」的有理二次贝塞尔铺管（w 越大越贴近拐角）：肘/膝是圆的，像填充布偶
const _A = V3(), _B = V3(), _C = V3(), _ref = V3(), _t = V3(), _x = V3(), _z = V3();
export function limbPoint(a, e, b, w, u, out) {
  const k0 = (1 - u) * (1 - u), k1 = 2 * w * u * (1 - u), k2 = u * u, d = k0 + k1 + k2;
  return out.set((a.x * k0 + e.x * k1 + b.x * k2) / d, (a.y * k0 + e.y * k1 + b.y * k2) / d, (a.z * k0 + e.z * k1 + b.z * k2) / d);
}
// a/e/b: THREE.Vector3；radii: 沿管的半径表；flat: 截面第二轴的压扁系数
export function layLimb(tube, a, e, b, radii, w = 1.8, refHint = null, flat = 1) {
  const n = tube.nR;
  _ref.copy(refHint || _x.set(1, 0, 0));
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
    tube.ring(i, _A, _x, _z, r, r * flat);
  }
  tube.commit();
}

// 用若干「关键圈」{c:[x,y,z], X:[..], Z:[..], rx, rz} 铺一根管：圈心与半径做 Catmull-Rom，截面轴线性混合后重新正交化。
const _c = V3(), _X = V3(), _Z = V3();
const cr = (p0, p1, p2, p3, u) => { const u2 = u * u, u3 = u2 * u; return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3); };
export function layRings(tube, keys) {
  const n = tube.nR, K = keys.length;
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * (K - 1); const k = Math.min(K - 2, Math.floor(s)), f = s - k;
    const k0 = keys[Math.max(0, k - 1)], k1 = keys[k], k2 = keys[k + 1], k3 = keys[Math.min(K - 1, k + 2)];
    _c.set(cr(k0.c[0], k1.c[0], k2.c[0], k3.c[0], f), cr(k0.c[1], k1.c[1], k2.c[1], k3.c[1], f), cr(k0.c[2], k1.c[2], k2.c[2], k3.c[2], f));
    _X.set(lerp(k1.X[0], k2.X[0], f), lerp(k1.X[1], k2.X[1], f), lerp(k1.X[2], k2.X[2], f)).normalize();
    _Z.set(lerp(k1.Z[0], k2.Z[0], f), lerp(k1.Z[1], k2.Z[1], f), lerp(k1.Z[2], k2.Z[2], f));
    _Z.addScaledVector(_X, -_Z.dot(_X)).normalize();
    // 收口（半径为 0 的端圈）用圆顶轮廓，其余用 Catmull-Rom
    let rx, rz;
    if (k1.rx === 0 && k1.rz === 0) { const e = Math.sqrt(Math.max(0, 1 - (1 - f) * (1 - f))); rx = k2.rx * e; rz = k2.rz * e; }
    else if (k2.rx === 0 && k2.rz === 0) { const e = Math.sqrt(Math.max(0, 1 - f * f)); rx = k1.rx * e; rz = k1.rz * e; }
    else { rx = Math.max(0, cr(k0.rx || k1.rx, k1.rx, k2.rx, k3.rx || k2.rx, f)); rz = Math.max(0, cr(k0.rz || k1.rz, k1.rz, k2.rz, k3.rz || k2.rz, f)); }
    tube.ring(i, _c, _X, _Z, rx, rz);
  }
  tube.commit();
}
