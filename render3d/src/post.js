// post.js — 后期：景深（微缩摄影感）→ 泛光 → 调色 / 暗角 / 颗粒 / 色调映射。全部是确定性的。
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const DOF_FRAG = `
precision highp float;
varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uPx; uniform float uNear; uniform float uFar;
uniform float uFocus; uniform float uAperture; uniform float uMaxCoc;
float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; float z = d*2.0-1.0; return 2.0*uNear*uFar/(uFar+uNear - z*(uFar-uNear)); }
float cocOf(float z){ return clamp(abs(1.0/uFocus - 1.0/z) * uAperture, 0.0, uMaxCoc); }
void main(){
  float zc = viewZ(vUv); float cc = cocOf(zc);
  vec3 acc = texture2D(tColor, vUv).rgb; float wsum = 1.0;
  const int N = 28; float ga = 2.39996323;
  for (int i = 1; i <= N; i++){
    float fi = float(i); float r = sqrt(fi/float(N)) * uMaxCoc; float a = fi*ga;
    vec2 o = vec2(cos(a), sin(a)) * r * uPx; vec2 uv = vUv + o;
    float z = viewZ(uv); float c = cocOf(z);
    // 背景的虚不许渗到比它近的清晰物体上
    if (z > zc) c = min(c, cc*1.5 + 0.5);
    float w = smoothstep(r - 1.0, r + 1.0, c);
    acc += texture2D(tColor, uv).rgb * w; wsum += w;
  }
  gl_FragColor = vec4(acc/wsum, 1.0);
}`;

const BRIGHT_FRAG = `
precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uPx; uniform float uThresh;
void main(){ vec3 c = vec3(0.0);
  for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) c += texture2D(tColor, vUv + vec2(float(x),float(y))*uPx*1.5).rgb;
  c /= 9.0; float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uThresh, uThresh*2.2, l);
  gl_FragColor = vec4(min(c, vec3(8.0)), 1.0); }`;

const BLUR_FRAG = `
precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uDir;
void main(){ vec3 c = texture2D(tColor, vUv).rgb * 0.1964825501511404;
  c += (texture2D(tColor, vUv + uDir*1.411764705882353).rgb + texture2D(tColor, vUv - uDir*1.411764705882353).rgb) * 0.2969069646728344;
  c += (texture2D(tColor, vUv + uDir*3.2941176470588234).rgb + texture2D(tColor, vUv - uDir*3.2941176470588234).rgb) * 0.09447039785044732;
  c += (texture2D(tColor, vUv + uDir*5.176470588235294).rgb + texture2D(tColor, vUv - uDir*5.176470588235294).rgb) * 0.010381362401148057;
  gl_FragColor = vec4(c, 1.0); }`;

const FINAL_FRAG = `
precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tBloom; uniform sampler2D tBloom2;
uniform float uSat; uniform float uBloom; uniform float uExposure; uniform float uTime; uniform float uVignette; uniform float uFade;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  c += (texture2D(tBloom, vUv).rgb * 0.6 + texture2D(tBloom2, vUv).rgb * 0.7) * uBloom;
  c *= uExposure;
  // 暗角
  vec2 q = vUv - 0.5; float v = smoothstep(0.85, 0.25, length(q*vec2(1.0, 0.82)));
  c *= mix(1.0 - uVignette, 1.0, v);
  c = aces(c);
  // 调色：暗部偏蓝青，亮部偏暖
  float l = dot(c, vec3(0.299,0.587,0.114));
  c = mix(c, c*vec3(0.90,0.98,1.12), (1.0-l)*0.5);
  c = mix(c, c*vec3(1.06,1.0,0.92), l*0.5);
  c = mix(vec3(l), c, uSat);
  c = pow(c, vec3(1.0/2.2));
  // 胶片颗粒（以帧时间为种子，确定性）
  float g = hash(gl_FragCoord.xy + floor(uTime*24.0)*17.0) - 0.5;
  c += g * 0.028;
  c *= uFade;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer, w, h) {
    this.r = renderer; this.w = w; this.h = h;
    const mk = (W, H, opts = {}) => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...opts });
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
    this.rtScene.depthTexture = new THREE.DepthTexture(w, h); this.rtScene.depthTexture.type = THREE.UnsignedIntType;
    this.rtDof = mk(w, h);
    const w4 = Math.round(w / 4), h4 = Math.round(h / 4), w8 = Math.round(w / 8), h8 = Math.round(h / 8);
    this.rtA = mk(w4, h4); this.rtB = mk(w4, h4); this.rtC = mk(w8, h8); this.rtD = mk(w8, h8);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    const sm = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.mDof = sm(DOF_FRAG, { tColor: { value: null }, tDepth: { value: null }, uPx: { value: new THREE.Vector2(1 / w, 1 / h) }, uNear: { value: 0.1 }, uFar: { value: 100 }, uFocus: { value: 4 }, uAperture: { value: 30 }, uMaxCoc: { value: 9 } });
    this.mBright = sm(BRIGHT_FRAG, { tColor: { value: null }, uPx: { value: new THREE.Vector2(1 / w, 1 / h) }, uThresh: { value: 1.0 } });
    this.mBlur = sm(BLUR_FRAG, { tColor: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.mFinal = sm(FINAL_FRAG, { tColor: { value: null }, tBloom: { value: null }, tBloom2: { value: null }, uBloom: { value: 0.55 }, uExposure: { value: 1.0 }, uTime: { value: 0 }, uVignette: { value: 0.5 }, uFade: { value: 1 }, uSat: { value: 1 } });
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
  }
  _pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  render(scene, camera, o) {
    const r = this.r;
    r.setRenderTarget(this.rtScene); r.clear(); r.render(scene, camera);
    const d = this.mDof.uniforms;
    d.tColor.value = this.rtScene.texture; d.tDepth.value = this.rtScene.depthTexture; d.uNear.value = camera.near; d.uFar.value = camera.far;
    d.uFocus.value = o.focus; d.uAperture.value = o.aperture; d.uMaxCoc.value = o.maxCoc ?? 9;
    this._pass(this.mDof, this.rtDof);
    this.mBright.uniforms.tColor.value = this.rtDof.texture; this.mBright.uniforms.uThresh.value = o.bloomThresh ?? 1.0;
    this._pass(this.mBright, this.rtA);
    const b = this.mBlur.uniforms;
    b.tColor.value = this.rtA.texture; b.uDir.value.set(1 / this.rtA.width, 0); this._pass(this.mBlur, this.rtB);
    b.tColor.value = this.rtB.texture; b.uDir.value.set(0, 1 / this.rtA.height); this._pass(this.mBlur, this.rtA);
    b.tColor.value = this.rtA.texture; b.uDir.value.set(1 / this.rtC.width, 0); this._pass(this.mBlur, this.rtD);
    b.tColor.value = this.rtD.texture; b.uDir.value.set(0, 1 / this.rtC.height); this._pass(this.mBlur, this.rtC);
    const f = this.mFinal.uniforms;
    f.tColor.value = this.rtDof.texture; f.tBloom.value = this.rtA.texture; f.tBloom2.value = this.rtC.texture;
    f.uBloom.value = o.bloom ?? 0.55; f.uExposure.value = o.exposure ?? 1; f.uTime.value = o.t; f.uVignette.value = o.vignette ?? 0.5; f.uFade.value = o.fade ?? 1; f.uSat.value = o.sat ?? 1.0;
    this._pass(this.mFinal, null);
  }
}
