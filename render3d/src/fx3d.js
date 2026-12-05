// fx3d.js — 附着在演员身上的小特效的三维版：冷天的哈气、雪地脚印。规则与 engine/fx.js 相同，都是 t 的纯函数。
import * as THREE from 'three';
import { GAITS } from '../../engine/actor.js';
import { hash } from '../../engine/math.js';

function puffTexture() {
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

// 脚印的小作弊：镜头俯角只有 5°，平贴地面的脚印会被压成不到一个像素的线；二维版是把它画成 0.34 的扁椭圆。
// 这里把脚印片朝镜头方向掀起一点（整片仍在地面以上），看上去就和二维版一样是一枚枚扁椭圆。
const TILT = 0.3;
export class Fx3D {
  constructor(scene, show) {
    this.show = show;
    // 脚印：贴地的深色小椭圆
    const geo = new THREE.CircleGeometry(1, 14); geo.rotateX(-Math.PI / 2);
    this.prints = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x27305e, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 600);
    this.prints.frustumCulled = false; this.prints.renderOrder = 1; scene.add(this.prints); this._o = new THREE.Object3D();
    // 哈气：一小池子的 sprite
    const tex = puffTexture(); this.puffs = [];
    for (let i = 0; i < 30; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xe6ecff, transparent: true, depthWrite: false, opacity: 0, fog: false })); s.visible = false; s.renderOrder = 7; scene.add(s); this.puffs.push(s); }
    this._poseCache = new Map();
  }
  update(t, poses) {
    const show = this.show, set = show.set; const o = this._o; let n = 0;
    if (set.ground === 'snow') for (const id of show.order) {
      const A = show.actors[id]; const st = A.body.stance; const bounds = set.bounds;
      for (const seg of A.path.segs) {
        if (t < seg.t0) break; const g = GAITS[seg.gait] || {}; const Lc = A.gait.stride * 2 * (g.strideK ?? 1);
        const pa = t >= seg.t1 ? seg.d : A.path.at(t).dist - seg.d0; const yaw = Math.atan2(seg.dx, seg.dz);
        for (const [phi, sign] of [[0, -1], [0.5, 1]]) for (let k = 0; k < 60; k++) {
          const d = (k - phi + 0.7) * Lc; if (d > seg.d + 1e-3 || d > pa - Lc * 0.15) break; if (d < 0) continue;
          const x = seg.x0 + seg.dx * d - seg.dz * sign * st, z = seg.z0 + seg.dz * d + seg.dx * sign * st;
          if (bounds && (x < bounds.x0 - 3.5 || x > bounds.x1 + 3.5)) continue; if (z < -2.2 || z > 1.5 || n >= 600) continue;
          const len = 0.095 * A.body.scale; o.position.set(x, 0.004 + len * Math.sin(TILT), z); o.rotation.set(TILT, yaw, 0); o.scale.set(len * 0.52, 1, len); o.updateMatrix(); this.prints.setMatrixAt(n++, o.matrix);
        }
      }
    }
    this.prints.count = n; this.prints.instanceMatrix.needsUpdate = true;
    let pi = 0;
    if (show.cold) for (const id of show.order) {
      if (poses[id].on <= 0.5) continue; const A = show.actors[id];
      for (const pf of A.puffs) {
        const age = t - pf.t; if (age < 0 || age > 1.9) continue; if (A.tr.on.at(pf.t) < 0.5) continue;
        const ck = id + '@' + pf.t; let st = this._poseCache.get(ck); if (!st) { st = A.pose(pf.t); this._poseCache.set(ck, st); }
        const h = st.sk.head, F = st.sk.headFr; const k = age / 1.9; const e = 1 - (1 - k) * (1 - k);
        const R = A.body.headR; const fw = R * 0.95 + 0.22 * e, dn = R * 0.5;
        const w = [h[0] + F.f[0] * fw - F.u[0] * dn - 0.05 * k, h[1] + F.f[1] * fw * 0.5 - F.u[1] * dn + 0.17 * k, h[2] + F.f[2] * fw - F.u[2] * dn + 0.06];
        const r = (0.045 + 0.15 * e) * Math.sqrt(pf.k); const al = 0.2 * Math.min(1.3, pf.k) * Math.pow(1 - k, 1.4) * Math.min(1, age / 0.1);
        for (let i = 0; i < 3 && pi < this.puffs.length; i++) { const s = this.puffs[pi++];
          s.position.set(w[0] + (hash(pf.t * 7.1 + i) - 0.5) * r * 0.9, w[1] - (hash(pf.t * 3.3 + i * 5) - 0.5) * r * 0.6, w[2]); s.scale.setScalar(r * 2.3); s.material.opacity = al; s.visible = true; }
      }
    }
    for (; pi < this.puffs.length; pi++) this.puffs[pi].visible = false;
  }
}
