// fx.js — breath mist in the cold air. Each puff is anchored where the mouth was at its start time
// (sampled once at load from the closed-form pose) and then evolves as a function of (t - t0).
import * as THREE from 'three';

export function makeBreath(scene, events) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(235,240,255,0.9)'); gr.addColorStop(0.4, 'rgba(225,232,250,0.35)'); gr.addColorStop(1, 'rgba(220,228,250,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const puffs = events.map((e) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0, fog: false }));
    s.visible = false; scene.add(s);
    return { e, s };
  });
  return {
    update(t) {
      for (const { e, s } of puffs) {
        const u = (t - e.t) / e.life;
        if (u <= 0 || u >= 1) { s.visible = false; continue; }
        s.visible = true;
        const out = 1 - Math.pow(1 - u, 2.2);
        s.position.copy(e.pos).addScaledVector(e.dir, 0.05 + e.reach * out);
        s.position.y += 0.07 * u * u; s.position.x += 0.05 * u;          // rises, drifts with the snow
        const sc = e.size * (0.25 + 0.75 * out);
        s.scale.set(sc * 1.25, sc, 1);
        s.material.opacity = e.strength * Math.min(1, u / 0.12) * Math.pow(1 - u, 1.6);
      }
    },
  };
}
