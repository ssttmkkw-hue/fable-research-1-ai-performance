// 纸偶骨架：姿态参数 → 三维关节点（世界坐标）。纯函数。
// 世界坐标：x 向画右，y 向上，z 朝向观众。face=0 面向观众，face=+90° 面向画右。
import { add, sub, mul, cross, norm, dot, len, rotAxis, ik2, addScaled, lerp, clamp, DEG } from './math.js';

// 角色体型（单位≈米，风格化三头半身）
export function makeBody(o = {}) {
  const s = o.scale ?? 1;
  const b = {
    scale: s,
    hipH: 0.535 * s, thigh: 0.255 * s, shin: 0.255 * s, ankle: 0.045 * s,
    spine1: 0.2 * s, spine2: 0.18 * s, neck: 0.04 * s,
    shW: 0.165 * s, hipW: 0.085 * s,
    upper: 0.215 * s, fore: 0.205 * s, hand: 0.052 * s,
    headR: 0.235 * s,
    chestD: 0.12 * s, bellyD: 0.125 * s, // 躯干前后厚度（半径）
    waistW: 0.15 * s, hemW: 0.19 * s, hemD: 0.15 * s, hemLen: 0.22 * s, // 衣摆
    footL: 0.15 * s,
    stance: 0.075 * s,
    ...o.dims,
  };
  return b;
}

// 默认姿态（站立、双手自然下垂）
export function basePose() {
  return {
    x: 0, y: 0, z: 0, face: 0,
    hipDy: 0, hipFwd: 0, hipSide: 0,
    lean: 0, bend: 0, side: 0, twist: 0,
    shrugL: 0, shrugR: 0, chestUp: 0,
    headYaw: 0, headPitch: 0, headRoll: 0, // 相对胸腔
    // 手：相对各自肩膀的局部坐标 [前, 上, 外]（外=远离身体中线）
    handL: [0.03, -0.4, 0.05], handR: [0.03, -0.4, 0.05],
    poleL: [-0.6, -0.2, 0.8], poleR: [-0.6, -0.2, 0.8], // 肘的倾向 [前,上,外]
    handRotL: 0, handRotR: 0, gripL: 0.3, gripR: 0.3,
    // 脚：世界坐标的脚踝位置；null = 自动站在髋下
    footL: null, footR: null, footYawL: null, footYawR: null, heelL: 0, heelR: 0,
    kneeOut: 0.12,
  };
}

export function bodyFrame(face) {
  const f = [Math.sin(face), 0, Math.cos(face)];
  const u = [0, 1, 0];
  const r = [-Math.cos(face), 0, Math.sin(face)]; // 角色的右手侧
  return { f, u, r };
}

const L2W = (o, fr, v) => add(o, add(add(mul(fr.f, v[0]), mul(fr.u, v[1])), mul(fr.r, v[2])));

// 求解骨架
export function solve(body, p) {
  const fr = bodyFrame(p.face);
  const root = [p.x, p.y, p.z];
  const pelvis = L2W(root, fr, [p.hipFwd, body.hipH + p.hipDy, p.hipSide]);
  // 脊柱：先侧倾（side>0 倒向角色右侧）再前倾（lean>0 向前）
  let s1 = rotAxis(fr.u, fr.f, p.side);
  s1 = rotAxis(s1, fr.r, -p.lean);
  const chest = addScaled(pelvis, s1, body.spine1);
  const s2 = rotAxis(s1, fr.r, -p.bend);
  const neck = addScaled(chest, s2, body.spine2 + p.chestUp);
  // 肩线：绕脊柱扭转
  const tw = p.twist;
  const fS = norm(rotAxis(fr.f, fr.u, tw)); // 胸腔的前
  const rS = norm(rotAxis(fr.r, fr.u, tw));
  const chestFr = { f: fS, u: s2, r: rS };
  const shC = addScaled(chest, s2, body.spine2 * 0.72);
  const shR = add(addScaled(shC, rS, body.shW), mul(fr.u, p.shrugR * 0.042 * body.scale));
  const shL = add(addScaled(shC, rS, -body.shW), mul(fr.u, p.shrugL * 0.042 * body.scale));
  const hipR = addScaled(pelvis, fr.r, body.hipW);
  const hipL = addScaled(pelvis, fr.r, -body.hipW);

  // 头：基于胸腔朝向再转
  let hf = rotAxis(fS, [0, 1, 0], p.headYaw);
  let hr = rotAxis(rS, [0, 1, 0], p.headYaw);
  let hu = [0, 1, 0];
  // 头跟随脊柱倾斜的一部分
  hu = norm(add(mul([0, 1, 0], 0.55), mul(s2, 0.45)));
  hr = norm(cross(hf, hu)); hf = norm(cross(hu, hr));
  // pitch：低头为正；roll：向角色右肩歪为正
  const hf2 = rotAxis(hf, hr, -p.headPitch), hu2 = rotAxis(hu, hr, -p.headPitch);
  const hu3 = rotAxis(hu2, hf2, p.headRoll), hr3 = rotAxis(hr, hf2, p.headRoll);
  const headFr = { f: hf2, u: hu3, r: hr3 };
  const neckTop = addScaled(neck, hu, body.neck);
  const head = add(addScaled(neckTop, hu3, body.headR * 0.86), mul(hf2, body.headR * 0.06));

  // 手臂
  const armSolve = (sh, loc, pole, sign) => {
    const k = body.scale;
    const tgt = add(sh, add(add(mul(fS, loc[0] * k), mul(s2, loc[1] * k)), mul(rS, loc[2] * sign * k)));
    const pw = add(add(mul(fS, pole[0]), mul(s2, pole[1])), mul(rS, pole[2] * sign));
    const { mid, end } = ik2(sh, tgt, body.upper, body.fore, pw);
    return { sh, el: mid, wr: end };
  };
  const armR = armSolve(shR, p.handR, p.poleR, 1);
  const armL = armSolve(shL, p.handL, p.poleL, -1);

  // 腿
  const legSolve = (hip, foot, sign, footYaw, heel) => {
    const def = add(add(root, mul(fr.r, sign * body.stance)), [0, body.ankle, 0]);
    const an = foot ? [foot[0], foot[1] + body.ankle, foot[2]] : def;
    const pole = add(fr.f, mul(fr.r, sign * p.kneeOut));
    const { mid, end } = ik2(hip, an, body.thigh, body.shin, pole);
    const fy = footYaw ?? p.face;
    return { hip, kn: mid, an: end, yaw: fy, heel: heel || 0 };
  };
  const legR = legSolve(hipR, p.footR, 1, p.footYawR, p.heelR);
  const legL = legSolve(hipL, p.footL, -1, p.footYawL, p.heelL);

  return { fr, chestFr, headFr, root, pelvis, chest, neck, neckTop, head, shC, shL, shR, hipL, hipR, armL, armR, legL, legR, s1, s2 };
}

// 世界点 → 相对某只肩膀的局部坐标（给"伸手够某个世界点"用）
export function worldToHandLocal(body, sk, side, w) {
  const sh = side === 'R' ? sk.shR : sk.shL; const sign = side === 'R' ? 1 : -1;
  const d = sub(w, sh); const k = body.scale;
  return [dot(d, sk.chestFr.f) / k, dot(d, sk.chestFr.u) / k, (dot(d, sk.chestFr.r) * sign) / k];
}

// 手的世界位置（由局部坐标算，供道具附着）
export function handWorld(sk, side) { return side === 'R' ? sk.armR.wr : sk.armL.wr; }
