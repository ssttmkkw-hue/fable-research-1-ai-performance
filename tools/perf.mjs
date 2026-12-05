// 渲染耗时实测：在无头 Chromium 里对每段演出均匀取若干时刻，量 renderAt 的耗时（1280×720）。
//   node tools/perf.mjs [n=8] > docs/perf.md
// 注意：无头环境是 CPU 软件光栅化，没有 GPU；数字反映的是"最坏情况"，真实浏览器里会快得多（见 docs/perf.md 的说明）。
import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import os from 'os';
import { serve } from './shot.mjs';
import { listShows } from './qa.mjs';
const n = +(process.argv[2] || 8);
const s = await serve(); const port = s.address().port; const b = await chromium.launch(); const rows = [];
for (const sh of listShows()) {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.goto(`http://localhost:${port}/index.html?noui=1&t=0&show=${sh.id}`); await p.waitForFunction(() => document.title === 'ready', null, { timeout: 30000 });
  const r = await p.evaluate(async (n) => {
    const dur = window.DUR; const all = []; const c = document.getElementById('c').getContext('2d');
    for (let i = 0; i < n; i++) { const t = (dur * (i + 0.5)) / n; await window.renderAt(t); let best = 1e9;
      for (let k = 0; k < 4; k++) { const t0 = performance.now(); await window.renderAt(t + k * 0.011); c.getImageData(0, 0, 1, 1); best = Math.min(best, performance.now() - t0); } all.push(best); }
    all.sort((a, b) => a - b); return { dur, min: all[0], med: all[Math.floor(all.length / 2)], max: all[all.length - 1] };
  }, n);
  rows.push({ id: sh.id, title: sh.title, ...r }); await p.close();
}
await b.close(); s.close();
const f = (x) => x.toFixed(0);
console.log(`# 渲染耗时实测\n`);
console.log(`环境：无头 Chromium（CPU 软件光栅化，无 GPU），${os.cpus().length} 核 ${os.cpus()[0].model.trim()}，画布 1280×720。每段演出均匀取 ${n} 个时刻，每个时刻渲染 4 次取最快一次。\n`);
console.log(`| 演出 | 时长 | 最快帧 ms | 中位 ms | 最慢帧 ms | 中位折合 fps |\n|---|---|---|---|---|---|`);
for (const r of rows) console.log(`| ${r.title}（${r.id}） | ${r.dur.toFixed(1)} s | ${f(r.min)} | ${f(r.med)} | ${f(r.max)} | ${(1000 / r.med).toFixed(0)} |`);
