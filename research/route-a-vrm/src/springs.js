// springs.js — deterministic VRM spring bones (hair / skirt).
// Spring state only ever lives on a fixed 60 Hz grid and is always reached by stepping the same
// closed-form poses, so playing, scrubbing and frame-by-frame capture agree. A jump re-simulates a
// 1.5 s warm-up window from a reset (springs are heavily damped, so this converges to the same state).
const STEP = 1 / 60, WARM = 90;

export class SpringSim {
  constructor(actors) { this.actors = actors; this.k = -1; this.steps = 0; }
  _sync(withLook) {
    for (const a of this.actors) { a.vrm.humanoid.update(); if (withLook) a.vrm.lookAt?.update(0); }
  }
  advanceTo(t, poseAll) {
    const k1 = Math.floor(t / STEP + 1e-6);
    if (k1 < this.k || k1 - this.k > WARM || this.k < 0) {
      const k0 = Math.max(0, k1 - WARM);
      poseAll(k0 * STEP); this._sync(false);
      for (const a of this.actors) { a.vrm.scene.updateMatrixWorld(true); a.vrm.springBoneManager?.reset(); }
      this.k = k0;
    }
    while (this.k < k1) {
      this.k++;
      poseAll(this.k * STEP); this._sync(false);
      for (const a of this.actors) a.vrm.springBoneManager?.update(STEP);
      this.steps++;
    }
    const res = poseAll(t); this._sync(true);
    return res;
  }
}
