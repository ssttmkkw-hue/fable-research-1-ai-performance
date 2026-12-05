// face.js — 画在 canvas 上的 2D 脸，贴到头部前半球的壳上。
// 所有参数都是连续量：眼睑、瞳孔位置、眉毛高度/角度、嘴角弧度/张开/宽度、腮红。
import * as THREE from 'three';
import { clamp, lerp } from './util.js';

export const FACE_AZ = 150, FACE_POL0 = 35, FACE_POL = 100; // 壳覆盖的方位角/极角范围（度）
const PX = 4; // 每度像素
const W = FACE_AZ * PX, H = FACE_POL * PX;

export const FACE_DEFAULT = {
  blink: 0,       // 0 睁 1 闭
  lid: 0,         // 上眼睑额外下垂（疲惫、低头看）
  squint: 0,      // 下眼睑上抬
  wide: 0,        // 睁大（惊讶）
  gx: 0, gy: 0,   // 瞳孔偏移 -1..1（x 正 = 角色的左侧 = 画面右）
  pupil: 1,
  browH: 0,       // 眉毛整体抬高（+上）
  browA: 0,       // 内端上扬（+ = 担忧/悲伤，- = 皱眉）
  browAsym: 0,    // 单边挑眉（+ = 画面右侧那条更高）
  mouthCurve: 0,  // -1 向下撇 .. +1 微笑
  mouthOpen: 0,   // 0..1
  mouthW: 1,      // 宽度倍率
  mouthX: 0,      // 嘴歪向一侧
  blush: 0.5,
  tear: 0,        // 眼眶泛光
};

export class Face {
  constructor(style) {
    this.style = style;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this._key = '';
  }

  draw(p) {
    const key = Object.values(p).map((v) => v.toFixed(3)).join(',');
    if (key === this._key) return;
    this._key = key;
    const g = this.ctx, st = this.style;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    // 原点放在脸正中（方位 0，极角 90°），单位 = 度
    g.setTransform(PX, 0, 0, PX, W / 2, (90 - FACE_POL0) * PX);
    g.lineCap = 'round'; g.lineJoin = 'round';

    // 腮红
    for (const s of [-1, 1]) {
      const bx = s * st.blushX, by = st.blushY;
      const gr = g.createRadialGradient(bx, by, 0, bx, by, st.blushR);
      gr.addColorStop(0, `rgba(${st.blushRGB},${0.55 * p.blush})`);
      gr.addColorStop(1, `rgba(${st.blushRGB},0)`);
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(bx, by, st.blushR * 1.15, st.blushR * 0.85, 0, 0, Math.PI * 2); g.fill();
    }

    for (const s of [-1, 1]) this._eye(g, s, p);
    for (const s of [-1, 1]) this._brow(g, s, p);
    this._mouth(g, p);
    this.texture.needsUpdate = true;
  }

  _eye(g, s, p) {
    const st = this.style;
    const ex = s * st.eyeX, ey = st.eyeY;
    const rx = st.eyeRx, ry = st.eyeRy * (1 + 0.14 * p.wide);
    // 眼睑位置：0 = 完全睁开（眼睑在椭圆顶之上），1 = 闭合
    let close = clamp(st.lidBase + p.lid * 0.6 - p.wide * 0.25);
    close = lerp(close, 1, clamp(p.blink));
    const lower = clamp(p.squint * 0.45 + st.lowerBase);
    g.save();
    g.translate(ex, ey);
    // 眼白
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    g.save(); g.clip();
    g.fillStyle = st.white; g.fillRect(-rx - 1, -ry - 1, 2 * rx + 2, 2 * ry + 2);
    // 上方内阴影，让眼睛有深度
    const sh = g.createLinearGradient(0, -ry, 0, ry * 0.2);
    sh.addColorStop(0, 'rgba(60,50,80,0.35)'); sh.addColorStop(1, 'rgba(60,50,80,0)');
    g.fillStyle = sh; g.fillRect(-rx - 1, -ry - 1, 2 * rx + 2, 2 * ry + 2);
    // 虹膜 + 瞳孔
    const ir = st.irisR * p.pupil;
    const px = clamp(p.gx, -1, 1) * (rx - ir * 0.55) * 0.95;
    const py = clamp(p.gy, -1, 1) * (ry - ir * 0.6) * 0.9 + st.irisDy;
    g.fillStyle = st.iris; g.beginPath(); g.arc(px, py, ir, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#17110f'; g.beginPath(); g.arc(px, py, ir * 0.62, 0, Math.PI * 2); g.fill();
    // 高光（位置固定在眼眶里，眼神才亮）
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath(); g.arc(px - ir * 0.35, py - ir * 0.42, ir * 0.30, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.beginPath(); g.arc(px + ir * 0.38, py + ir * 0.4, ir * 0.14, 0, Math.PI * 2); g.fill();
    if (p.tear > 0) {
      g.fillStyle = `rgba(200,225,255,${0.55 * p.tear})`;
      g.beginPath(); g.ellipse(0, ry * 0.72, rx * 0.8, ry * 0.3, 0, 0, Math.PI * 2); g.fill();
    }
    // 上眼睑（皮肤色盖下来），边缘弧度随闭合度从拱形变成下垂
    const yEdge = lerp(-ry - 1.5, ry * 0.55, close);
    const curv = lerp(-ry * 0.5, ry * 0.75, close);
    const tilt = s * (st.lidTilt + p.browA * 1.3) * (1 - close); // 外眼角下垂（悲）/上挑
    g.fillStyle = st.lidColor;
    g.beginPath();
    g.moveTo(-rx - 2, -ry - 3); g.lineTo(rx + 2, -ry - 3);
    g.lineTo(rx + 2, yEdge + tilt);
    g.quadraticCurveTo(0, yEdge + curv, -rx - 2, yEdge - tilt);
    g.closePath(); g.fill();
    // 睫毛线
    g.strokeStyle = st.lash; g.lineWidth = st.lashW;
    g.beginPath(); g.moveTo(rx + 2, yEdge + tilt); g.quadraticCurveTo(0, yEdge + curv, -rx - 2, yEdge - tilt); g.stroke();
    // 下眼睑
    if (lower > 0.01) {
      const yl = lerp(ry + 1.5, ry * 0.15, lower);
      g.fillStyle = st.lidColor;
      g.beginPath(); g.moveTo(-rx - 2, ry + 3); g.lineTo(rx + 2, ry + 3); g.lineTo(rx + 2, yl);
      g.quadraticCurveTo(0, yl - ry * 0.45, -rx - 2, yl); g.closePath(); g.fill();
      g.strokeStyle = st.lash; g.lineWidth = st.lashW * 0.5;
      g.beginPath(); g.moveTo(rx + 2, yl); g.quadraticCurveTo(0, yl - ry * 0.45, -rx - 2, yl); g.stroke();
    }
    g.restore();
    // 轮廓：上缘粗、下缘细
    g.strokeStyle = st.lash;
    g.lineWidth = st.lashW * 0.9;
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, Math.PI * 1.03, Math.PI * 1.97); g.stroke();
    g.lineWidth = st.lashW * 0.35;
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, Math.PI * 0.1, Math.PI * 0.9); g.stroke();
    if (st.lashes) { // 外眼角小睫毛
      g.lineWidth = st.lashW * 0.8;
      g.beginPath(); g.moveTo(s * rx * 0.86, -ry * 0.5); g.lineTo(s * (rx + 2.6), -ry * 0.9); g.stroke();
      g.beginPath(); g.moveTo(s * rx * 0.98, -ry * 0.12); g.lineTo(s * (rx + 3.0), -ry * 0.3); g.stroke();
    }
    if (st.bags) { // 眼袋与鱼尾纹
      g.strokeStyle = st.wrinkle; g.lineWidth = 0.7;
      g.beginPath(); g.ellipse(0, ry * 0.5, rx * 1.05, ry * 0.95, 0, Math.PI * 0.2, Math.PI * 0.8); g.stroke();
      g.beginPath(); g.moveTo(s * (rx + 2.5), -1.5); g.lineTo(s * (rx + 6), -3.5); g.stroke();
      g.beginPath(); g.moveTo(s * (rx + 2.8), 1.0); g.lineTo(s * (rx + 6.5), 1.8); g.stroke();
    }
    g.restore();
  }

  _brow(g, s, p) {
    const st = this.style;
    const cx = s * (st.eyeX + st.browDx), cy = st.browY - p.browH * 5.5 - (s > 0 ? 1 : -1) * p.browAsym * 3.0;
    const half = st.browLen / 2;
    const ang = (st.browTilt + p.browA * 0.42) * s; // 内端上扬
    g.save(); g.translate(cx, cy); g.rotate(ang);
    g.strokeStyle = st.brow; g.fillStyle = st.brow;
    // 外端细、内端粗的一笔
    const arch = st.browArch - p.browA * 1.2;
    g.beginPath();
    const inner = -s * half, outer = s * half;
    g.moveTo(inner, st.browW * 0.5);
    g.quadraticCurveTo(0, -arch + st.browW * 0.5, outer, st.browW * 0.2);
    g.lineTo(outer, -st.browW * 0.1);
    g.quadraticCurveTo(0, -arch - st.browW * 0.6, inner, -st.browW * 0.5);
    g.closePath(); g.fill();
    g.lineWidth = st.browW * 0.5; g.stroke();
    g.restore();
  }

  _mouth(g, p) {
    const st = this.style;
    const w = st.mouthW * p.mouthW * (1 - 0.35 * p.mouthOpen * (p.mouthW < 0.8 ? 1 : 0.3));
    const cx = p.mouthX * 3, cy = st.mouthY;
    const k = p.mouthCurve * st.mouthAmp;
    const o = clamp(p.mouthOpen) * st.mouthOpenH;
    const yc = cy - k * 0.6;      // 嘴角
    const ym = cy + k * 0.9;      // 中点（闭嘴时）
    g.save();
    if (o < 0.25) {
      g.strokeStyle = st.mouthLine; g.lineWidth = st.mouthLW;
      g.beginPath(); g.moveTo(cx - w, yc); g.quadraticCurveTo(cx, ym + (ym - yc), cx + w, yc); g.stroke();
    } else {
      g.fillStyle = st.mouthIn;
      g.beginPath();
      g.moveTo(cx - w, yc);
      g.quadraticCurveTo(cx, ym + (ym - yc) - o * 0.7, cx + w, yc);
      g.quadraticCurveTo(cx, ym + (ym - yc) + o * 1.9, cx - w, yc);
      g.closePath(); g.fill();
      g.save(); g.clip();
      g.fillStyle = st.tongue;
      g.beginPath(); g.ellipse(cx, yc + o * 1.25, w * 0.75, o * 0.6, 0, 0, Math.PI * 2); g.fill();
      g.restore();
      g.strokeStyle = st.mouthLine; g.lineWidth = st.mouthLW * 0.85; g.stroke();
    }
    g.restore();
  }
}

// 两个角色的脸部造型参数
export const FACE_STYLES = {
  xiaoman: {
    eyeX: 19.5, eyeY: 5, eyeRx: 9.6, eyeRy: 12.2, irisR: 7.6, irisDy: 0.6,
    white: '#fffaf2', iris: '#5a3a26', lash: '#2a1a16', lashW: 2.3, lashes: true, lidBase: 0.02, lowerBase: 0, lidTilt: 0.4,
    lidColor: '#e9b796',
    brow: '#3a2418', browY: -14.5, browDx: 0.5, browLen: 13, browW: 2.0, browTilt: 0.06, browArch: 2.2,
    mouthY: 26, mouthW: 5.2, mouthAmp: 3.2, mouthOpenH: 5.5, mouthLine: '#7a3a30', mouthLW: 1.5, mouthIn: '#6b2a2a', tongue: '#d9736b',
    blushX: 31, blushY: 19, blushR: 9.5, blushRGB: '238,120,110',
    bags: false, wrinkle: '#b98a70',
  },
  laozhou: {
    eyeX: 18.5, eyeY: 5, eyeRx: 8.6, eyeRy: 8.6, irisR: 5.6, irisDy: 0.5,
    white: '#f6efe2', iris: '#3c2c22', lash: '#2b2220', lashW: 1.9, lashes: false, lidBase: 0.30, lowerBase: 0.12, lidTilt: 1.2,
    lidColor: '#cf9a7a',
    brow: '#e2dfd8', browY: -9.0, browDx: 0.8, browLen: 15.5, browW: 3.9, browTilt: 0.10, browArch: 1.6,
    mouthY: 33.5, mouthW: 5.0, mouthAmp: 2.6, mouthOpenH: 4.2, mouthLine: '#5d2f28', mouthLW: 1.6, mouthIn: '#4f2222', tongue: '#b9635b',
    blushX: 29, blushY: 16, blushR: 10, blushRGB: '205,95,80',
    bags: true, wrinkle: '#9c6b52',
  },
};
