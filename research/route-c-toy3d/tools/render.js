// 确定性逐帧导出：node tools/render.js [fps=24] [outDir] [extraQuery]
// 需要先在本目录起静态服务器：python3 -m http.server 8793
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const fps = +(process.argv[2] || 24), out = process.argv[3] || '/tmp/route-c-frames', extra = process.argv[4] || '';
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await p.goto(`http://localhost:8793/index.html?noui=1&t=0${extra ? '&' + extra : ''}`);
  await p.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  const n = Math.round(15 * fps), t0 = Date.now(); let calls = 0, tris = 0, renderMs = 0;
  for (let i = 0; i < n; i++) {
    const r = await p.evaluate(async (t) => { const a = performance.now(); const info = await window.renderAt(t); return { ...info, ms: performance.now() - a }; }, i / fps);
    calls = Math.max(calls, r.calls); tris = Math.max(tris, r.tris); renderMs += r.ms;
    await p.screenshot({ path: `${out}/f_${String(i).padStart(4, '0')}.png` });
  }
  console.log(JSON.stringify({ frames: n, fps, wallMsPerFrame: Math.round((Date.now() - t0) / n), renderMsPerFrame: Math.round(renderMs / n), maxDrawCalls: calls, maxTriangles: tris }));
  await b.close();
})();
