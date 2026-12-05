// face3d.js — 画在 canvas 上的脸，贴到头部前方一大片球壳上（经纬展开：x=经度 lon，y=纬度 lat）。
// 五官的位置/尺寸直接读 engine/cast.js 的 look（lon/lat/半径，单位=头半径≈球面弧度），
// 表情参数直接吃引擎 Actor.pose(t).face（lid/squint/wide/brow*/smile/open/mouthW/pucker/gaze…）。
// 画眼/眉/嘴的代码改写自 engine/draw.js 的 drawEye/drawBrow/drawMouth（那边没有导出，这里保持同一套参数语义）。
import * as THREE from 'three';

export const LON = 1.85;            // 壳覆盖 ±106° 经度（比路线 C 的 ±75° 宽得多：侧脸时近侧那只眼和腮红还在）
export const LAT1 = 0.95;           // 上沿纬度
const PXR = 256;                    // 每弧度像素
const W = Math.round(2 * LON * PXR), H = 576;
export const LAT0 = LAT1 - H / PXR; // 下沿纬度（约 -1.3）

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function rgba(hex, a) { const n = parseInt(hex.replace('#', ''), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }

// 头部局部坐标：x=角色左侧，y=上，z=脸朝向。lon 向角色左侧为正，lat 向上为正（与 engine/draw.js headDir 一致）
export function headDirLocal(lon, lat, out = new THREE.Vector3()) { const cl = Math.cos(lat); return out.set(cl * Math.sin(lon), Math.sin(lat), cl * Math.cos(lon)); }

export function faceShellGeometry(R, nLon = 56, nLat = 36) {
  const pos = [], nor = [], uv = [], idx = [];
  for (let j = 0; j <= nLat; j++) for (let i = 0; i <= nLon; i++) {
    const u = i / nLon, v = j / nLat; const lon = lerp(-LON, LON, u), lat = lerp(LAT0, LAT1, v);
    const cl = Math.cos(lat), x = cl * Math.sin(lon), y = Math.sin(lat), z = cl * Math.cos(lon);
    pos.push(x * R, y * R, z * R); nor.push(x, y, z); uv.push(u, v);
  }
  for (let j = 0; j < nLat; j++) for (let i = 0; i < nLon; i++) { const a = j * (nLon + 1) + i, b = a + 1, c = a + nLon + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); return g;
}

export class Face3D {
  constructor(look) {
    this.look = look;
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 4; this.texture.generateMipmaps = true;
    this._key = '';
  }
  // 把画布坐标系放到球面 (lon, lat) 处：1 单位 = 1 头半径，y 向下；kx 抵消经纬展开在高纬度的横向压缩
  _at(lon, lat, sx = 1) { const g = this.ctx; g.setTransform((PXR / Math.cos(lat)) * sx, 0, 0, PXR, (lon + LON) * PXR, (LAT1 - lat) * PXR); }

  // f: 引擎的 face；far: {side:±1 远离镜头那一侧, k:0..1 侧转程度} —— 远侧的五官在贴图上加宽一点，抵消透视压缩（二维做法的"借位"）
  draw(f, far = { side: 0, k: 0 }) {
    const key = [f.gaze[0], f.gaze[1], f.lid, f.squint, f.wide, f.lidTilt, f.brow, f.browL, f.browR, f.browAng, f.browPinch, f.smile, f.open, f.mouthW, f.pucker, f.mouthSkew, f.teeth, f.blush, f.lidL, f.lidR, f.smileEye, f.wet, far.side, far.k].map((v) => (v || 0).toFixed(3)).join(',');
    if (key === this._key) return; this._key = key;
    const g = this.ctx, L = this.look;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); g.lineCap = 'round'; g.lineJoin = 'round';
    // 腮红
    for (const s of [-1, 1]) {
      this._at(s * 0.74, -0.36);
      const a = clamp(L.blush * 1.7 + (f.blush || 0) * 0.6);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 0.2); gr.addColorStop(0, rgba(L.blushCol, a)); gr.addColorStop(0.55, rgba(L.blushCol, a * 0.55)); gr.addColorStop(1, rgba(L.blushCol, 0));
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, 0.2, 0.14, 0, 0, TAU); g.fill();
    }
    // 嘴
    this._at(far.side * far.k * -0.05, L.mouth.lat); this._mouth(g, f);
    // 眼与眉
    for (const s of [-1, 1]) {
      const isFar = s === far.side; const wide = isFar ? 1 + 0.45 * far.k : 1 - 0.06 * far.k;
      this._at(s * L.eye.lon + (isFar ? -s * 0.07 * far.k : 0), L.eye.lat, wide);
      this._eye(g, f, s, f.gaze || [0, 0]); this._brow(g, f, s);
    }
    if (L.wrinkle) { this._at(0, 0.36); g.strokeStyle = rgba(L.lineCol, 0.25 + 0.25 * Math.max(0, f.brow)); g.lineWidth = 0.016; g.beginPath(); g.moveTo(-0.2, 0.02); g.quadraticCurveTo(0, -0.02, 0.2, 0.02); g.stroke(); }
    this.texture.needsUpdate = true;
  }

  _eye(g, f, sideSign, gaze) {
    const L = this.look, E = L.eye, rx = E.rx, ry = E.ry * (1 + 0.16 * f.wide);
    const lid = clamp(f.lid + (sideSign < 0 ? f.lidL || 0 : f.lidR || 0)); const squint = clamp(f.squint);
    g.save();
    if (lid > 0.93) {
      g.strokeStyle = L.lash; g.lineWidth = 0.05; g.beginPath(); const k = f.smileEye > 0.5 ? -1 : 1;
      g.moveTo(-rx, 0.02); g.quadraticCurveTo(0, 0.02 + k * ry * 0.55, rx, 0.02); g.stroke(); g.restore(); return;
    }
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.fillStyle = L.sclera; g.fill();
    g.save(); g.clip();
    // 上方内阴影：眼睛有一点深度
    const sh = g.createLinearGradient(0, -ry, 0, ry * 0.3); sh.addColorStop(0, 'rgba(70,50,70,0.32)'); sh.addColorStop(1, 'rgba(70,50,70,0)'); g.fillStyle = sh; g.fillRect(-rx, -ry, 2 * rx, 2 * ry);
    const gx = clamp(gaze[0], -1, 1) * (rx - E.pupil * 0.62), gy = clamp(gaze[1], -1, 1) * (ry - E.pupil * 0.7);
    const pr = E.pupil * (1 + 0.12 * f.wide - 0.05 * squint);
    g.beginPath(); g.arc(gx, gy, pr, 0, TAU); g.fillStyle = L.iris; g.fill();
    g.beginPath(); g.arc(gx, gy, pr * 0.55, 0, TAU); g.fillStyle = L.pupil; g.fill();
    g.beginPath(); g.arc(gx - pr * 0.36, gy - pr * 0.4, pr * 0.32, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.95)'; g.fill();
    g.beginPath(); g.arc(gx + pr * 0.38, gy + pr * 0.42, pr * 0.15, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.6)'; g.fill();
    if (f.wet > 0.05) { g.fillStyle = `rgba(215,232,255,${0.6 * clamp(f.wet)})`; g.beginPath(); g.ellipse(0, ry * 0.78, rx * 0.85, ry * 0.26, 0, 0, TAU); g.fill(); g.fillStyle = `rgba(255,255,255,${0.8 * clamp(f.wet)})`; g.beginPath(); g.arc(gx + pr * 0.1, gy + pr * 0.62, pr * 0.16, 0, TAU); g.fill(); }
    const yl = lerp(-ry * 1.02, ry * 0.95, lid); const tilt = (f.lidTilt || 0) * sideSign;
    g.beginPath(); g.moveTo(-rx * 1.3, -ry * 1.6); g.lineTo(rx * 1.3, -ry * 1.6);
    g.lineTo(rx * 1.3, yl + tilt * ry * 0.5); g.quadraticCurveTo(0, yl - ry * 0.34 * (1 - lid), -rx * 1.3, yl - tilt * ry * 0.5); g.closePath();
    g.fillStyle = L.lid; g.fill();
    if (squint > 0.02) {
      const y2 = lerp(ry * 1.05, ry * 0.25, squint);
      g.beginPath(); g.moveTo(-rx * 1.3, ry * 1.6); g.lineTo(rx * 1.3, ry * 1.6); g.lineTo(rx * 1.3, y2); g.quadraticCurveTo(0, y2 - ry * 0.5, -rx * 1.3, y2); g.closePath(); g.fillStyle = L.lid; g.fill();
      g.strokeStyle = rgba(L.lash, 0.55); g.lineWidth = E.lashW * 0.4; g.beginPath(); g.moveTo(rx * 1.3, y2); g.quadraticCurveTo(0, y2 - ry * 0.5, -rx * 1.3, y2); g.stroke();
    }
    g.restore();
    g.strokeStyle = L.lash; g.lineWidth = E.lashW * 1.15;
    g.beginPath();
    const yy = clamp(yl, -ry, ry); const hw = rx * Math.sqrt(Math.max(0.08, 1 - (yy / ry) ** 2)) * 1.04; const ycen = yl - ry * 0.34 * (1 - lid) * 0.55;
    g.moveTo(-hw, yy - tilt * ry * 0.4); g.quadraticCurveTo(0, Math.max(-ry * 1.02, ycen - ry * 0.12), hw, yy + tilt * ry * 0.4); g.stroke();
    if (E.wing) { g.lineWidth = E.lashW * 0.85; g.beginPath(); g.moveTo(sideSign * hw, yy + sideSign * tilt * ry * 0.4); g.lineTo(sideSign * (hw + 0.05), yy - 0.04 + sideSign * tilt * ry * 0.4); g.stroke(); }
    g.strokeStyle = rgba(L.lineCol, 0.4); g.lineWidth = 0.014; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0.18 * Math.PI, 0.82 * Math.PI); g.stroke();
    if (E.bag) { g.strokeStyle = rgba(L.lineCol, 0.42); g.lineWidth = 0.018; g.beginPath(); g.ellipse(0, ry * 0.5, rx * 1.05, ry * 0.9, 0, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke(); }
    g.restore();
  }

  _brow(g, f, sideSign) {
    const L = this.look, B = L.brow; const inner = -sideSign, outer = sideSign;
    const raise = f.brow + (sideSign < 0 ? f.browL || 0 : f.browR || 0);
    const y0 = -B.y - raise * 0.11; const ang = f.browAng;
    const xi = inner * B.w * 0.55, xo = outer * B.w * 0.62;
    const yi = y0 - ang * 0.1 + (f.browPinch || 0) * 0.02, yo = y0 + ang * 0.045 + B.droop;
    g.strokeStyle = L.browCol; g.lineWidth = B.t * 1.1;
    g.beginPath(); g.moveTo(xi + (f.browPinch || 0) * inner * 0.03, yi);
    g.quadraticCurveTo((xi + xo) / 2, Math.min(yi, yo) - B.arch - Math.max(0, raise) * 0.035, xo, yo); g.stroke();
  }

  _mouth(g, f) {
    const L = this.look, M = L.mouth; const w = M.w * (1 + 0.25 * f.mouthW) * (1 - 0.35 * (f.pucker || 0));
    const s = f.smile, o = clamp(f.open); const cy = -s * 0.07; const mid = s * 0.085; const skew = f.mouthSkew || 0;
    if (o < 0.06) {
      g.strokeStyle = L.mouthCol; g.lineWidth = M.t * 1.15;
      g.beginPath(); g.moveTo(-w, cy - skew * 0.03); g.quadraticCurveTo(0, mid * 2 - cy, w, cy + skew * 0.03); g.stroke();
      if (Math.abs(s) > 0.55) { g.lineWidth = M.t * 0.7; const k = Math.sign(s); g.beginPath(); g.moveTo(-w - 0.012, cy - k * 0.02); g.lineTo(-w + 0.01, cy + k * 0.005); g.moveTo(w + 0.012, cy - k * 0.02); g.lineTo(w - 0.01, cy + k * 0.005); g.stroke(); }
    } else {
      const h = o * M.h;
      g.beginPath(); g.moveTo(-w, cy);
      g.quadraticCurveTo(0, cy + mid * 1.2 - h * 0.35, w, cy);
      g.quadraticCurveTo(w * 0.85, cy + mid * 2 + h * 1.25, 0, cy + mid * 2 + h * 1.3);
      g.quadraticCurveTo(-w * 0.85, cy + mid * 2 + h * 1.25, -w, cy); g.closePath();
      g.fillStyle = L.mouthIn; g.fill();
      g.save(); g.clip();
      g.fillStyle = L.tongue; g.beginPath(); g.ellipse(0, cy + mid * 2 + h * 1.35, w * 0.62, h * 0.55, 0, 0, TAU); g.fill();
      if (f.teeth > 0.1) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(-w, cy - h, w * 2, h * 0.9 + mid * 0.6); }
      g.restore();
      g.strokeStyle = L.mouthCol; g.lineWidth = M.t * 0.7; g.stroke();
    }
  }
}
