// props3d.js — 道具：位置/可见度/状态全部来自导演层的道具轨 show.props[id].at(t)。
// 扁的纸质道具（信封、车票…）= 一张受光的贴图卡片，贴图直接调用 engine/props.js 里该道具自己的 draw()（所以二维道具库里的任何道具都能用）；
// 行李箱是真的三维盒子。
import * as THREE from 'three';
import { felt } from './materials.js';
import { rbox } from './set3d.js';
import { PROPS } from '../../engine/props.js';

const PPM = 1500; // 贴图每米像素
class CardProp {
  constructor(type, scene) {
    this.type = type; const D = PROPS[type]; const s = Math.max(0.3, D.size * 1.9); this.size = s;
    const n = Math.min(1024, Math.round(s * PPM)); this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = n; this.ctx = this.canvas.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mat = felt(0xffffff, { tex: false, map: this.tex, transparent: true, side: THREE.DoubleSide, rim: 0.15 }); this.mat.alphaTest = 0.35;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(s, s), this.mat); this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.group = new THREE.Group(); this.group.add(this.mesh); scene.add(this.group); this._key = null;
  }
  draw(state) {
    const key = JSON.stringify(state); if (key === this._key) return; this._key = key;
    const g = this.ctx, n = this.canvas.width; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, n, n);
    g.setTransform(n / this.size, 0, 0, n / this.size, n / 2, n / 2); PROPS[this.type].draw(g, state); this.tex.needsUpdate = true;
  }
  // r: 道具轨的结果；rot2d: 二维版的屏内转角；cam: THREE 相机
  update(r, rot2d, cam) {
    this.group.visible = r.vis > 0.02; if (!this.group.visible) return;
    this.draw(r.state); this.mat.opacity = Math.min(1, r.vis); this.mesh.castShadow = r.vis > 0.5;
    this.group.position.set(r.p[0], r.p[1], r.p[2]);
    this.group.quaternion.copy(cam.quaternion);            // 面向镜头
    this.mesh.rotation.set(-0.38, 0.22, -rot2d, 'ZYX');    // 屏内转角同二维版；再向后仰、侧一点，纸片才吃得到顶上的灯、看得出厚薄
  }
}

class Suitcase {
  constructor(scene) {
    const g = this.group = new THREE.Group(); scene.add(g); this.mats = [];
    const F = (c, o) => { const m = felt(c, o); this.mats.push(m); return m; };
    const body = F(0x6a4532, { rim: 0.6 }), strap = F(0x5e372b), dark = F(0x3a221b), brass = F(0xd7b46a, { rim: 1 });
    const add = (geo, mat, x, y, z, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m; };
    const w = 0.34, h = 0.46, d = 0.15;
    add(rbox(w, h, d, 0.04, 4), body, 0, 0, 0);
    for (const y of [h / 2 - 0.145, h / 2 - 0.315]) add(rbox(w + 0.012, 0.03, d + 0.012, 0.008), strap, 0, y, 0);
    const handle = add(new THREE.TorusGeometry(0.05, 0.012, 8, 16, Math.PI), dark, 0, h / 2 - 0.005, 0);
    for (const x of [-0.095, 0.095]) add(new THREE.BoxGeometry(0.03, 0.05, 0.012), brass, x, h / 2 - 0.085, d / 2 + 0.004, false);
    for (const x of [-0.15, 0.15]) for (const y of [-0.2, 0.2]) add(new THREE.SphereGeometry(0.018, 8, 6), brass, x, y, d / 2 - 0.01, false);
  }
  update(r, yaw) {
    this.group.visible = r.vis > 0.02; if (!this.group.visible) return;
    this.group.position.set(r.p[0], r.p[1], r.p[2]); this.group.rotation.set(0, yaw, 0);
    const tr = r.vis < 0.999; for (const m of this.mats) { if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.opacity = Math.min(1, r.vis); }
  }
}

export class Props3D {
  constructor(scene, show) {
    this.items = {};
    for (const pid in show.props) { const inst = show.props[pid]; this.items[pid] = inst.type === 'suitcase' ? new Suitcase(scene) : new CardProp(inst.type, scene); }
  }
  // poses: {actorId: Actor.pose(t)}；P: engine/render.js makeCamera 的投影（只用来按二维版的规则算手持道具的屏内转角）
  update(t, show, poses, P, cam) {
    for (const pid in show.props) {
      const inst = show.props[pid], it = this.items[pid]; const r = inst.at(t); const D = PROPS[inst.type]; const o = r.owner;
      if (o && o.kind === 'hand' && poses[o.actor].on <= 0.01) r.vis = 0;
      else if (o && o.kind === 'hand') r.vis *= Math.min(1, poses[o.actor].on * 1.5);
      const faceOf = (id) => show.actors[id].tr.face.at(t);
      if (it instanceof Suitcase) {
        // 提着时箱子的宽面顺着人的行进方向（宽面朝外侧），并略向镜头偏一点；放在地上时微微斜着
        const yaw = inst.tr.at(t, (v) => { if (v.kind !== 'hand') return { y: -0.2 }; const f = faceOf(v.actor); let a = f + Math.PI / 2; if (Math.cos(a) < 0) a -= Math.PI; return { y: a * 0.75 }; }).y;
        it.update(r, yaw);
      } else {
        // 手持：屏内转角 = 前臂在画面上的方向 × follow + 基础角（与 engine/play.js 相同）
        const rot = inst.tr.at(t, (v) => {
          if (v.kind !== 'hand' || D.upright) return { r: v.rot || 0 };
          const sk = poses[v.actor].sk; const arm = v.side === 'R' ? sk.armR : sk.armL; const a = P(arm.el), b = P(arm.wr);
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2; const fs = Math.sin(faceOf(v.actor)) >= 0 ? 1 : -1;
          return { r: ang * D.grip.follow + D.grip.rot * fs };
        }).r;
        it.update(r, rot, cam);
      }
    }
  }
}
