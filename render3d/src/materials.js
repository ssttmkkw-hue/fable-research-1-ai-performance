// materials.js — 毛毡 / 黏土质感：Lambert（半兰伯特包裹）+ 噪点贴图 + 菲涅耳绒边（rim）。改自 research/route-c-toy3d/src/materials.js。
import * as THREE from 'three';

let _feltTex = null;
export function feltTexture() {
  if (_feltTex) return _feltTex;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, S, S);
  // 确定性伪随机（不要用 Math.random，保证每次渲染一致）
  let seed = 1234567;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * S, y = rnd() * S, l = 1 + rnd() * 4, a = rnd() * Math.PI;
    const v = rnd() < 0.5 ? 255 : 150;
    g.strokeStyle = `rgba(${v},${v},${v},${0.10 + rnd() * 0.14})`;
    g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _feltTex = t;
  return t;
}

export const rimUniform = { value: new THREE.Color(0x6f8fe0) };
const WRAP = 0.3;
const LAMBERT_WRAP = THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
  'saturate( dot( geometryNormal, directLight.direction ) )',
  `saturate( ( dot( geometryNormal, directLight.direction ) + ${WRAP.toFixed(2)} ) / ${(1 + WRAP).toFixed(2)} )`);

// rim: 绒边强度
// cut: 可选的 GLSL 片段，定义 float cutSd(vec3 d)（d 为物体空间的单位方向；>0 保留，<0 剪掉），用来在球壳上「剪」出光滑的发际线。
//      边缘用 alpha-to-coverage（场景渲染到 4x MSAA 的 RT）做抗锯齿。
export function felt(color, { rim = 0.55, tex = true, emissive = 0x000000, emissiveIntensity = 1, side = THREE.FrontSide, map = null, transparent = false, cut = null, emissiveMap = null } = {}) {
  const m = new THREE.MeshLambertMaterial({
    color, map: map || (tex ? feltTexture() : null), emissive, emissiveIntensity, side, transparent, emissiveMap,
  });
  m.userData.rim = { value: rim };
  if (cut) m.alphaToCoverage = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = rimUniform;
    sh.uniforms.uRim = m.userData.rim;
    if (cut) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocalP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('uniform vec3 diffuse;', 'uniform vec3 diffuse;\nvarying vec3 vLocalP;\n' + cut).replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        { float sd = cutSd(normalize(vLocalP)); float aa = max(fwidth(sd), 1e-5); float al = clamp(sd / aa + 0.5, 0.0, 1.0); if (al <= 0.0) discard; diffuseColor.a *= al; }`);
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', LAMBERT_WRAP)
      .replace('uniform vec3 diffuse;', 'uniform vec3 diffuse;\nuniform vec3 uRimColor;\nuniform float uRim;')
      .replace('#include <opaque_fragment>', `
        {
          float rimF = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.4);
          float up = saturate(normal.y * 0.6 + 0.6);
          outgoingLight += uRimColor * (diffuseColor.rgb * 0.7 + 0.3) * rimF * up * uRim;
        }
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'felt-rim-wrap' + (cut || '');
  return m;
}

export function glow(color, intensity = 1) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), fog: false });
}
