// rig.js — a stateless posing layer over a VRM normalized humanoid.
//
// Everything is expressed in "delta space": for every bone we keep
//   P[b]  world position of the joint
//   D[b]  world rotation *relative to the T-pose* (identity = T-pose facing +Z)
// so poses are authored with IK targets and direction vectors in world space,
// never with per-model Euler angles. `commit()` converts to local quaternions
// on the VRM normalized bones (works for VRM0 and VRM1).
import * as THREE from 'three';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion;
const _m0 = new THREE.Matrix4(), _m1 = new THREE.Matrix4();
const _q0 = new Q4(), _q1 = new Q4(), _q2 = new Q4();
const _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3();
export const X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);

/** Rotation that maps the frame (a0,b0) onto (a1,b1); a is the primary axis. */
export function frameQuat(a0, b0, a1, b1, out = new Q4()) {
  const basis = (a, b, m) => {
    const x = _a.copy(a).normalize();
    const z = _b.crossVectors(x, b).normalize();
    const y = _c.crossVectors(z, x);
    m.makeBasis(x, y, z);
  };
  basis(a0, b0, _m0); _q0.setFromRotationMatrix(_m0);
  basis(a1, b1, _m1); _q1.setFromRotationMatrix(_m1);
  return out.copy(_q1).multiply(_q0.invert());
}
export const qAxis = (axis, ang) => new Q4().setFromAxisAngle(axis, ang);
export const qYaw = (a) => new Q4().setFromAxisAngle(Y, a);
/** yaw (about Y) * pitch (about X, + = forward/nose down) * roll (about Z, + = lean to own right) */
export function qYPR(yaw, pitch = 0, roll = 0) {
  return new Q4().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
}

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'];
function boneTable() {
  const t = [['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['upperChest', 'chest'], ['neck', 'upperChest'], ['head', 'neck']];
  for (const s of ['left', 'right']) {
    t.push([s + 'Shoulder', 'upperChest'], [s + 'UpperArm', s + 'Shoulder'], [s + 'LowerArm', s + 'UpperArm'], [s + 'Hand', s + 'LowerArm']);
    t.push([s + 'UpperLeg', 'hips'], [s + 'LowerLeg', s + 'UpperLeg'], [s + 'Foot', s + 'LowerLeg'], [s + 'Toes', s + 'Foot']);
    for (const f of FINGERS) {
      const segs = f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal'];
      let parent = s + 'Hand';
      for (const g of segs) { t.push([s + f + g, parent]); parent = s + f + g; }
    }
  }
  return t;
}

export class Rig {
  constructor(vrm) {
    this.vrm = vrm;
    const h = vrm.humanoid;
    vrm.scene.updateMatrixWorld(true);
    this.bones = [];
    this.byName = {};
    const have = (n) => !!h.getNormalizedBoneNode(n);
    for (const [name, parent] of boneTable()) {
      if (!have(name)) continue;
      let p = parent;
      // walk up to the nearest existing ancestor
      const parents = Object.fromEntries(boneTable());
      while (p && !have(p)) p = parents[p];
      const node = h.getNormalizedBoneNode(name);
      const rest = node.getWorldPosition(new V3());
      const b = { name, parent: p ? this.byName[p] : null, node, rest, off: new V3(), P: new V3(), D: new Q4(), set: false };
      if (b.parent) b.off.copy(rest).sub(b.parent.rest);
      this.bones.push(b); this.byName[name] = b;
    }
    // rest world orientation shared by all normalized bones (PI flip for VRM0)
    this.qR = this.byName.hips.node.parent.getWorldQuaternion(new Q4());
    this.qRi = this.qR.clone().invert();
    this.sceneInv = new THREE.Matrix4().copy(this.byName.hips.node.parent.matrixWorld).invert();
    const L = (n) => this.byName[n].off.length();
    this.len = {
      upperArm: L('leftLowerArm'), lowerArm: L('leftHand'),
      upperLeg: L('leftLowerLeg'), lowerLeg: L('leftFoot'),
      ankle: this.byName.leftFoot.rest.y, hipsH: this.byName.hips.rest.y,
      hipW: Math.abs(this.byName.leftUpperLeg.rest.x), headH: this.byName.head.rest.y,
    };
    this.len.leg = this.len.upperLeg + this.len.lowerLeg;
    this.len.arm = this.len.upperArm + this.len.lowerArm;
    // face morph table: 'BRW_Sorrow' -> [{mesh, index}]
    this.morphs = {};
    vrm.scene.traverse((o) => {
      if (!o.isMesh || !o.morphTargetDictionary) return;
      for (const [k, i] of Object.entries(o.morphTargetDictionary)) {
        const m = /Fcl_([A-Za-z0-9_]+)$/.exec(k);
        if (!m) continue;
        (this.morphs[m[1]] ||= []).push({ mesh: o, index: i });
      }
    });
    this.gazeObj = new THREE.Object3D();
    if (vrm.lookAt) { vrm.lookAt.target = this.gazeObj; vrm.lookAt.autoUpdate = true; }
  }

  begin() { for (const b of this.bones) b.set = false; }

  _ensure(b) {
    if (b.set) return b;
    const p = this._ensure(b.parent);
    b.D.copy(p.D);
    b.P.copy(b.off).applyQuaternion(p.D).add(p.P);
    b.set = true;
    return b;
  }
  /** root: hips joint world position + world delta rotation */
  root(pos, q) { const b = this.byName.hips; b.P.copy(pos); b.D.copy(q); b.set = true; }
  /** rotation relative to parent, expressed in model axes */
  rot(name, q) {
    const b = this.byName[name]; if (!b) return;
    const p = this._ensure(b.parent);
    b.D.copy(p.D).multiply(q);
    b.P.copy(b.off).applyQuaternion(p.D).add(p.P);
    b.set = true;
  }
  /** absolute world delta rotation */
  world(name, D) {
    const b = this.byName[name]; if (!b) return;
    const p = this._ensure(b.parent);
    b.D.copy(D);
    b.P.copy(b.off).applyQuaternion(p.D).add(p.P);
    b.set = true;
  }
  pos(name, out = new V3()) { return out.copy(this._ensure(this.byName[name]).P); }
  quat(name, out = new Q4()) { return out.copy(this._ensure(this.byName[name]).D); }
  /** point given in a bone's (model-axis) frame -> world */
  toWorld(name, v, out = new V3()) { const b = this._ensure(this.byName[name]); return out.copy(v).applyQuaternion(b.D).add(b.P); }
  dir(name, v, out = new V3()) { const b = this._ensure(this.byName[name]); return out.copy(v).applyQuaternion(b.D); }

  /** distribute bend/twist/side over spine, chest, upperChest */
  spine(bend, twist, side, w = [0.3, 0.35, 0.35]) {
    const names = ['spine', 'chest', 'upperChest'];
    for (let i = 0; i < 3; i++) this.rot(names[i], qYPR(twist * w[i], bend * w[i], side * w[i]));
  }

  /** clavicle: up (shrug, rad), fwd (protract, rad) */
  shoulder(side, up = 0, fwd = 0) {
    const sx = side === 'left' ? 1 : -1;
    this.rot(side + 'Shoulder', new Q4().setFromEuler(new THREE.Euler(0, -sx * fwd, sx * up, 'YZX')));
  }

  /**
   * Two-bone arm IK. wrist: world target. pole: world direction the elbow points to.
   * handD: optional world delta quaternion for the hand; otherwise the hand follows the forearm
   * (handLocal optional local offset). Part of the wrist twist is moved to the forearm.
   */
  arm(side, wrist, pole, handD = null, handLocal = null) {
    const sx = side === 'left' ? 1 : -1;
    const ua = this._ensure(this.byName[side + 'UpperArm']);
    const la = this.byName[side + 'LowerArm'], hd = this.byName[side + 'Hand'];
    const l1 = la.off.length(), l2 = hd.off.length();
    const S = ua.P;
    const dir = _d.copy(wrist).sub(S);
    let dist = dir.length();
    dist = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-3), (l1 + l2) * 0.9995);
    dir.normalize();
    const perp = _e.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).addScaledVector(dir, dir.y);
    perp.normalize();
    const ca = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    const elbow = new V3().copy(S).addScaledVector(dir, l1 * ca).addScaledVector(perp, l1 * sa);
    const W = new V3().copy(S).addScaledVector(dir, dist);
    const n = new V3().crossVectors(dir, perp);
    const d1 = new V3().copy(elbow).sub(S).normalize();
    const d2 = new V3().copy(W).sub(elbow).normalize();
    const back1 = new V3().crossVectors(n, d1), back2 = new V3().crossVectors(n, d2);
    const back0 = new V3(0, 0, -1);
    const a0u = new V3().copy(la.off).normalize(), a0l = new V3().copy(hd.off).normalize();
    this.world(side + 'UpperArm', frameQuat(a0u, back0, d1, back1));
    const Dl = frameQuat(a0l, back0, d2, back2);
    if (handD) {
      // share wrist twist with the forearm (no twist bones in VRoid rigs)
      const rel = _q2.copy(Dl).invert().multiply(handD); // hand relative to forearm, model axes
      const ax = a0l;
      const pr = ax.x * rel.x + ax.y * rel.y + ax.z * rel.z;
      let tw = 2 * Math.atan2(pr, rel.w);
      if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
      tw = Math.max(-2.4, Math.min(2.4, tw));
      Dl.multiply(new Q4().setFromAxisAngle(ax, tw * 0.55));
    }
    this.world(side + 'LowerArm', Dl);
    if (handD) this.world(side + 'Hand', handD);
    else this.rot(side + 'Hand', handLocal || new Q4());
    return { elbow, wrist: W, reach: dist / (l1 + l2), sx };
  }

  /** Two-bone leg IK. ankle: world ankle joint, footD: world delta quat of foot, knee: world dir of knee. */
  leg(side, ankle, footD, knee, toe = 0) {
    const ul = this._ensure(this.byName[side + 'UpperLeg']);
    const ll = this.byName[side + 'LowerLeg'], ft = this.byName[side + 'Foot'];
    const l1 = ll.off.length(), l2 = ft.off.length();
    const H = ul.P;
    const dir = _d.copy(ankle).sub(H);
    let dist = dir.length();
    const over = dist > (l1 + l2) * 0.9995;
    dist = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-3), (l1 + l2) * 0.9995);
    dir.normalize();
    const perp = _e.copy(knee).addScaledVector(dir, -knee.dot(dir));
    if (perp.lengthSq() < 1e-8) perp.set(0, 0, 1);
    perp.normalize();
    const ca = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
    const kn = new V3().copy(H).addScaledVector(dir, l1 * ca).addScaledVector(perp, l1 * sa);
    const A = new V3().copy(H).addScaledVector(dir, dist);
    const n = new V3().crossVectors(dir, perp);
    const d1 = new V3().copy(kn).sub(H).normalize(), d2 = new V3().copy(A).sub(kn).normalize();
    const f1 = new V3().crossVectors(n, d1), f2 = new V3().crossVectors(n, d2);
    const a0u = new V3().copy(ll.off).normalize(), a0l = new V3().copy(ft.off).normalize();
    this.world(side + 'UpperLeg', frameQuat(a0u, Z, d1, f1));
    this.world(side + 'LowerLeg', frameQuat(a0l, Z, d2, f2));
    this.world(side + 'Foot', footD);
    if (toe) this.rot(side + 'Toes', qAxis(X, toe));
    return { knee: kn, over };
  }

  /**
   * Head aim: neck+head turn so the face points at `target` (world), limited relative to the chest.
   * weight 0..1; roll = head tilt (rad, + = towards own right shoulder... see qYPR), nod adds pitch.
   */
  head(target, weight = 1, roll = 0, nod = 0, yawExtra = 0) {
    const uc = this._ensure(this.byName.upperChest || this.byName.chest);
    const hp = this.pos('head');
    hp.y += 0.07;
    const d = _a.copy(target).sub(hp).applyQuaternion(_q0.copy(uc.D).invert());
    let yaw = Math.atan2(d.x, d.z), pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z));
    const lim = (v, a, b) => Math.max(a, Math.min(b, v));
    yaw = lim(yaw * weight, -1.25, 1.25) + yawExtra; pitch = lim(pitch * weight, -0.7, 0.85) + nod;
    this.rot('neck', qYPR(yaw * 0.4, pitch * 0.4, roll * 0.35));
    this.rot('head', qYPR(yaw * 0.6, pitch * 0.6, roll * 0.65));
  }

  /** fingers: c = {thumb:[opp, flex], index, middle, ring, little} curls in rad */
  fingers(side, c) {
    const sx = side === 'left' ? 1 : -1;
    const set = (f, a, spread = 0) => {
      const w = [1, 1.1, 0.75], segs = ['Proximal', 'Intermediate', 'Distal'];
      for (let i = 0; i < 3; i++) {
        const q = new Q4().setFromAxisAngle(Z, -sx * a * w[i]);
        if (i === 0 && spread) q.premultiply(qAxis(Y, sx * spread));
        this.rot(side + f + segs[i], q);
      }
    };
    set('Index', c.index ?? c.curl ?? 0, (c.spread ?? 0) * 1);
    set('Middle', c.middle ?? c.curl ?? 0, 0);
    set('Ring', c.ring ?? c.curl ?? 0, -(c.spread ?? 0) * 0.6);
    set('Little', c.little ?? c.curl ?? 0, -(c.spread ?? 0) * 1.3);
    const [opp, flex] = c.thumb ?? [0.2, 0.2];
    this.rot(side + 'ThumbMetacarpal', new Q4().setFromAxisAngle(X, opp).multiply(qAxis(Y, sx * flex * 0.5)));
    this.rot(side + 'ThumbProximal', qAxis(Y, sx * flex * 0.6));
    this.rot(side + 'ThumbDistal', qAxis(Y, sx * flex * 0.8));
  }

  /** write the pose to the VRM normalized bones */
  commit() {
    for (const b of this.bones) {
      this._ensure(b);
      if (b.parent) {
        _q0.copy(b.parent.D).invert().multiply(b.D);
      } else {
        _q0.copy(b.D);
        b.node.position.copy(b.P).applyMatrix4(this.sceneInv);
      }
      b.node.quaternion.copy(this.qRi).multiply(_q0).multiply(this.qR);
    }
  }

  /** after vrm.update(): apply face morphs (all managed morphs are written every frame) */
  face(w) {
    for (const k in this.morphs) {
      const v = w[k] || 0;
      for (const { mesh, index } of this.morphs[k]) mesh.morphTargetInfluences[index] = v;
    }
  }
}
