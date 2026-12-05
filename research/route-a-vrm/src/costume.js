// costume.js — procedural wardrobe on top of stock VRoid sample models.
// The files on disk are never repainted; everything here happens at load time:
//  * recolour hair / cloth through MToon colour factors
//  * "bone-region painting": triangles of the bare-skin primitive that are skinned to arm / leg bones
//    get painted (in UV space) with a cloth colour -> long sleeves, tights, without touching the hands
//  * small rigid props driven by the rig: flat cap (father), scarf (daughter)
import * as THREE from 'three';
import { qYPR } from './rig.js';

const mats = (vrm) => {
  const out = new Set();
  vrm.scene.traverse((o) => { if (o.isMesh) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) out.add(m); });
  return [...out];
};
const setCol = (m, color, shade) => {
  m.color.set(color);
  if (m.shadeColorFactor) m.shadeColorFactor.set(shade ?? color);
};

/** which humanoid bone does each skeleton bone belong to (nearest humanoid ancestor) */
function boneNameMap(vrm) {
  const byNode = new Map();
  for (const name of Object.keys(vrm.humanoid.humanBones)) {
    const n = vrm.humanoid.getRawBoneNode(name);
    if (n) byNode.set(n, name);
  }
  const cache = new Map();
  return (bone) => {
    if (cache.has(bone)) return cache.get(bone);
    let n = bone, name = null;
    while (n) { if (byNode.has(n)) { name = byNode.get(n); break; } n = n.parent; }
    cache.set(bone, name);
    return name;
  };
}

/**
 * paintRegions(vrm, /Body_00_SKIN/, (boneName) => cssColour | null)
 * Repaints the texture of the matching material: every triangle whose 3 vertices are dominated by
 * bones for which `pick` returns a colour is filled with that colour.
 */
export function paintRegions(vrm, matRe, pick) {
  const nameOf = boneNameMap(vrm);
  const done = new Map();
  vrm.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const mat = list.find((m) => matRe.test(m.name) && !m.isOutline && !/Outline/.test(m.name));
    if (!mat || !mat.map || mat.map.userData.painted) return;
    const src = mat.map.image;
    const W = src.width, H = src.height;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    const geo = o.geometry, idx = geo.index.array, uv = geo.attributes.uv, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
    const colOf = (v) => {
      let best = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
      return pick(nameOf(o.skeleton.bones[best]) || '');
    };
    const groups = geo.groups.length ? geo.groups.filter((gr) => list[gr.materialIndex] === mat) : [{ start: 0, count: idx.length }];
    const vcol = new Map();
    const get = (v) => { if (!vcol.has(v)) vcol.set(v, colOf(v)); return vcol.get(v); };
    let n = 0;
    for (const gr of groups) {
      for (let i = gr.start; i < gr.start + gr.count; i += 3) {
        const a = idx[i], b = idx[i + 1], d = idx[i + 2];
        const ca = get(a), cb = get(b), cd = get(d);
        const col = ca && cb && cd ? ca : null;
        if (!col) continue;
        g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 2.5; g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(uv.getX(a) * W, uv.getY(a) * H); g.lineTo(uv.getX(b) * W, uv.getY(b) * H); g.lineTo(uv.getX(d) * W, uv.getY(d) * H);
        g.closePath(); g.fill(); g.stroke(); n++;
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = mat.map.wrapS; tex.wrapT = mat.map.wrapT; tex.anisotropy = 4;
    tex.userData.painted = true;
    for (const m of list) {
      if (!matRe.test(m.name)) continue;
      m.map = tex; if (m.shadeMultiplyTexture) m.shadeMultiplyTexture = tex;
      if (m.uniforms?.map) m.uniforms.map.value = tex;
      if (m.uniforms?.shadeMultiplyTexture) m.uniforms.shadeMultiplyTexture.value = tex;
      m.needsUpdate = true;
    }
    console.log('paintRegions', mat.name, 'triangles painted', n);
  });
}

/** repaint a material's texture with a 2D-canvas callback draw(g, W, H) (UV space, origin top-left) */
export function paintTexture(vrm, matRe, draw) {
  vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const mat = list.find((m) => matRe.test(m.name) && !m.isOutline);
    if (!mat || !mat.map || mat.map.userData.facePainted) return;
    const src = mat.map.image;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0);
    draw(g, c.width, c.height);
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.userData.facePainted = true; tex.userData.painted = true;
    for (const m of list) {
      if (!matRe.test(m.name)) continue;
      m.map = tex; if (m.shadeMultiplyTexture) m.shadeMultiplyTexture = tex;
      if (m.uniforms?.map) m.uniforms.map.value = tex;
      if (m.uniforms?.shadeMultiplyTexture) m.uniforms.shadeMultiplyTexture.value = tex;
      m.needsUpdate = true;
    }
  });
}

/** age lines + grey moustache/stubble for the VRoid face UV layout (front projection, eyes at v~0.535, mouth at v~0.76) */
function ageFace(g, W, H) {
  const P = (u, v) => [u * W, v * H];
  const line = (pts, w, col) => {
    g.strokeStyle = col; g.lineWidth = w * W / 1024; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    const [x0, y0] = P(pts[0][0], pts[0][1]); g.moveTo(x0, y0);
    for (let i = 1; i < pts.length - 1; i++) {
      const [cx, cy] = P(pts[i][0], pts[i][1]);
      const [nx, ny] = P((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
      g.quadraticCurveTo(cx, cy, nx, ny);
    }
    const [xe, ye] = P(pts[pts.length - 1][0], pts[pts.length - 1][1]); g.lineTo(xe, ye);
    g.stroke();
  };
  const both = (pts, w, col) => { line(pts, w, col); line(pts.map(([u, v]) => [1 - u, v]), w, col); };
  const ink = 'rgba(120,72,58,0.62)', soft = 'rgba(140,92,78,0.36)';
  g.filter = `blur(${0.9 * W / 1024}px)`;
  // stubble / grey beard shadow on jaw and upper lip
  const beard = g.createRadialGradient(W * 0.5, H * 0.80, W * 0.03, W * 0.5, H * 0.80, W * 0.21);
  beard.addColorStop(0, 'rgba(150,150,152,0.34)'); beard.addColorStop(0.65, 'rgba(150,150,152,0.22)'); beard.addColorStop(1, 'rgba(150,150,152,0)');
  g.fillStyle = beard; g.fillRect(W * 0.2, H * 0.66, W * 0.6, H * 0.34);
  // sunken cheeks
  for (const u of [0.27, 0.73]) {
    const ch = g.createRadialGradient(W * u, H * 0.70, 0, W * u, H * 0.70, W * 0.10);
    ch.addColorStop(0, 'rgba(150,100,85,0.26)'); ch.addColorStop(1, 'rgba(150,100,85,0)');
    g.fillStyle = ch; g.fillRect(W * (u - 0.12), H * 0.58, W * 0.24, H * 0.24);
  }
  // nasolabial folds, eye bags, crow's feet, forehead, frown lines
  both([[0.452, 0.655], [0.425, 0.70], [0.405, 0.745], [0.398, 0.785]], 4.2, ink);
  both([[0.285, 0.592], [0.33, 0.612], [0.385, 0.605], [0.415, 0.588]], 3.2, ink);
  both([[0.30, 0.625], [0.345, 0.638], [0.385, 0.628]], 2.2, soft);
  both([[0.262, 0.515], [0.235, 0.502], [0.215, 0.495]], 2.6, ink);
  both([[0.26, 0.535], [0.232, 0.538], [0.21, 0.545]], 2.6, ink);
  both([[0.262, 0.553], [0.24, 0.57], [0.225, 0.585]], 2.2, soft);
  line([[0.36, 0.345], [0.43, 0.335], [0.5, 0.34], [0.57, 0.335], [0.64, 0.345]], 3.2, soft);
  line([[0.38, 0.295], [0.44, 0.287], [0.5, 0.29], [0.56, 0.287], [0.62, 0.295]], 2.8, soft);
  both([[0.478, 0.455], [0.474, 0.485], [0.478, 0.51]], 2.6, soft);
  both([[0.425, 0.80], [0.415, 0.83], [0.42, 0.855]], 2.4, soft);       // marionette lines
  // grey moustache
  g.filter = `blur(${1.6 * W / 1024}px)`;
  g.fillStyle = 'rgba(176,176,174,0.9)';
  g.beginPath();
  const m = [[0.5, 0.708], [0.455, 0.712], [0.412, 0.742], [0.402, 0.762], [0.44, 0.748], [0.5, 0.742], [0.56, 0.748], [0.598, 0.762], [0.588, 0.742], [0.545, 0.712]];
  m.forEach(([u, v], i) => { const [x, y] = P(u, v); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.closePath(); g.fill();
  g.filter = 'none';
  g.strokeStyle = 'rgba(120,120,122,0.55)'; g.lineWidth = 1.2 * W / 1024;
  for (let i = 0; i < 26; i++) {
    const u = 0.41 + (i / 25) * 0.18, d = Math.abs(u - 0.5);
    const [x, y] = P(u, 0.714 + d * 0.33), [x2, y2] = P(u + (u < 0.5 ? -0.012 : 0.012), 0.744 + d * 0.2);
    g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
  }
}

const cloth = (color, emissive = 0x000000) => new THREE.MeshLambertMaterial({ color, emissive });

// ------------------------------------------------------------------ 老周
export function dressFather(actor, scene) {
  const { vrm, rig } = actor;
  for (const m of mats(vrm)) {
    if (/HAIR/.test(m.name)) setCol(m, 0xa9a9a6, 0x5d5f68);                 // grey crop
    else if (/Tops/.test(m.name)) setCol(m, 0x8d7d68, 0x4c4238);            // faded khaki shirt + dark vest
    else if (/Bottoms/.test(m.name)) setCol(m, 0x9a8f86, 0x4b4440);
    else if (/Shoes/.test(m.name)) setCol(m, 0x6a5a50, 0x2c2622);
    else if (/FaceBrow/.test(m.name)) setCol(m, 0x8a8782, 0x66635f);
    else if (/SKIN/.test(m.name)) setCol(m, 0xe6d0c0, 0xc0a092);            // weathered skin
    else if (/EyeIris/.test(m.name)) setCol(m, 0x8a7466, 0x6a584e);         // dark brown eyes
  }
  vrm.scene.traverse((o) => { if (o.isMesh && [].concat(o.material).some((m) => /Accessory_Tie/.test(m.name))) o.visible = false; });
  paintTexture(vrm, /Face_00_SKIN/, ageFace);
  // long sleeves in the shirt colour (texture is multiplied by the skin factor above, so paint the inverse)
  paintRegions(vrm, /Body_00_SKIN/, (b) => (/UpperArm|LowerArm|Shoulder|[cC]hest|spine|hips/.test(b) ? '#8f8272' : null));

  // flat cap
  const cap = new THREE.Group();
  const capM = cloth(0x4a4138, 0x0c0a08);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), capM);
  crown.scale.set(0.11, 0.082, 0.127); crown.position.set(0, 0.0, -0.01); crown.rotation.x = 0.16;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.098, 0.03, 20, 1, true), capM);
  band.scale.set(1.03, 1, 1.16); band.position.set(0, -0.012, -0.01);
  const brim = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI, 0, Math.PI), cloth(0x3c342d, 0x0a0806));
  brim.scale.set(0.086, 0.010, 0.07); brim.rotation.set(0.2, 0, 0); brim.position.set(0, -0.012, 0.085);
  cap.add(crown, band, brim);
  cap.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(cap);
  const off = new THREE.Vector3(0, 0.148, 0.012).multiplyScalar(rig.byName.head.rest.y / 1.592);
  return {
    cap,
    update() {
      const h = rig.byName.head;
      cap.position.copy(off).applyQuaternion(h.D).add(h.P);
      cap.quaternion.copy(h.D).multiply(qYPR(0, -0.10, 0));
    },
  };
}

// ------------------------------------------------------------------ 小满
export function dressDaughter(actor, scene) {
  const { vrm, rig } = actor;
  for (const m of mats(vrm)) {
    if (/HAIR_02/.test(m.name)) continue;
    if (/HAIR/.test(m.name)) setCol(m, 0x2b2422, 0x17131a);
    else if (/FaceBrow/.test(m.name)) setCol(m, 0x2b2422, 0x17131a);
    else if (/EyeIris/.test(m.name)) setCol(m, 0xc09a84, 0x9a7a68);
    else if (/Tops/.test(m.name)) setCol(m, 0xf2e9dc, 0xb9a5a8);
    else if (/Bottoms/.test(m.name)) { setCol(m, 0xa59d98, 0x5d555c); if (m.matcapFactor) m.matcapFactor.setScalar(0); if (m.parametricRimColorFactor) m.parametricRimColorFactor.setScalar(0); }
  }
  // the stock skirt has a gold lining that flashes when she sits: repaint every yellowish texel a dark cool grey
  paintTexture(vrm, /Bottoms/, (g, w, h) => {
    const im = g.getImageData(0, 0, w, h), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] - d[i + 2] > 30 && d[i + 1] - d[i + 2] > 10) {
        const l = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * 0.34;
        d[i] = l * 0.95; d[i + 1] = l * 0.9; d[i + 2] = l * 1.08;
      }
    }
    g.putImageData(im, 0, 0);
  });
  // cream sweater sleeves + dark tights
  paintRegions(vrm, /Body_00_SKIN/, (b) => {
    if (/UpperArm|LowerArm|Shoulder|[cC]hest|spine/.test(b)) return '#efe6d8';
    if (/UpperLeg|LowerLeg|Foot|Toes|hips/.test(b)) return '#33303c';
    return null;
  });

  // scarf: a wrap around the neck + a knot + one hanging tail (rigid pieces riding on neck / chest)
  const red = cloth(0xa23a30, 0x1c0705), redD = cloth(0x8c2f28, 0x180504);
  const wrap = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.036, 10, 22), red);
  ring.rotation.x = Math.PI / 2; ring.scale.set(1.0, 1.12, 1.25);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.03, 10, 22), redD);
  ring2.rotation.x = Math.PI / 2 + 0.2; ring2.position.set(0, -0.03, 0.006); ring2.scale.set(1.04, 1.14, 1.1);
  wrap.add(ring, ring2);
  const tail = new THREE.Group();
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), redD); knot.scale.set(1, 0.9, 0.7);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.24, 0.022), red); strip.position.set(0.004, -0.13, 0.0); strip.rotation.z = 0.06;
  const fringe = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.02, 0.012), redD); fringe.position.set(0.011, -0.255, 0.0); fringe.rotation.z = 0.06;
  tail.add(knot, strip, fringe);
  for (const g of [wrap, tail]) { g.traverse((o) => { if (o.isMesh) o.castShadow = true; }); scene.add(g); }
  const k = rig.byName.neck.rest.y / 1.35;
  const q = new THREE.Quaternion();
  return {
    update() {
      const n = rig.byName.neck, c = rig.byName.upperChest;
      q.copy(c.D).slerp(n.D, 0.5);
      wrap.position.set(0, 0.035 * k, 0.004).applyQuaternion(q).add(n.P);
      wrap.quaternion.copy(q);
      tail.position.set(0.045 * k, -0.005, 0.082 * k).applyQuaternion(c.D).add(n.P);
      // the tail hangs: mostly follows the chest but stays closer to vertical
      tail.quaternion.copy(c.D).slerp(qYPR(Math.atan2(2 * (c.D.w * c.D.y + c.D.x * c.D.z), 1 - 2 * (c.D.y * c.D.y + c.D.x * c.D.x)), 0, 0), 0.5);
    },
  };
}
