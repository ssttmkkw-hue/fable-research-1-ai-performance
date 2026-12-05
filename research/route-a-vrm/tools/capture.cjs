// Deterministic capture: node tools/capture.cjs [fps=30] [outDir] [url]
// Renders every frame with window.renderAt(t) (pure function of time), screenshots it, then encodes with ffmpeg.
// Requires: a static server for this folder (python3 -m http.server 8731), playwright, ffmpeg.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execSync } = require('child_process');
(async () => {
  const fps = +(process.argv[2] || 30);
  const outDir = process.argv[3] || '/tmp/route-a-frames';
  const url = process.argv[4] || 'http://localhost:8731/index.html?noui=1&t=0';
  const DUR = 15, N = Math.round(DUR * fps);
  fs.mkdirSync(outDir, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  p.on('pageerror', (e) => console.log('[err]', e.message));
  await p.goto(url);
  await p.waitForFunction('window.ready === true', null, { timeout: 180000 });
  const t0 = Date.now();
  let pose = 0;
  for (let i = 0; i < N; i++) {
    const st = await p.evaluate((t) => window.renderAt(t), i / fps);
    pose += st.pose;
    await p.screenshot({ path: path.join(outDir, 'f' + String(i).padStart(4, '0') + '.png') });
    if (i % 60 === 0) console.log('frame', i, '/', N, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  }
  console.log('captured', N, 'frames in', ((Date.now() - t0) / 1000).toFixed(1), 's; mean pose+spring cpu', (pose / N).toFixed(2), 'ms');
  await b.close();
  const out = path.resolve(__dirname, '..', 'audition.mp4');
  execSync(`ffmpeg -y -loglevel error -framerate ${fps} -i ${path.join(outDir, 'f%04d.png')} -c:v libx264 -pix_fmt yuv420p -crf 18 -preset slow -movflags +faststart ${out}`);
  console.log('wrote', out);
})();
