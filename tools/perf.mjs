// 渲染耗时实测：在无头 Chromium 里对每段演出均匀取若干时刻，量 renderAt 的耗时（1280×720）。
//   node tools/perf.mjs [n=8] > docs/perf.md
// 注意：无头环境是 CPU 软件光栅化，没有 GPU；数字只代表这种环境。真实 GPU 上的帧率没有条件实测。
// 第二张表是"真的按播放键"的实测：播放器会按帧耗时自动升降内部分辨率，看 10 秒墙上时间里演出走了多少秒、画了多少帧。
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
const live = [];
for (const sh of listShows()) {
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await p.goto(`http://localhost:${port}/index.html?show=${sh.id}`); await p.waitForFunction(() => document.title === 'ready', null, { timeout: 30000 });
  await p.evaluate(() => { const s = document.getElementById('snd'); if (s && s.checked) s.click(); }); // 关掉声音：用墙上时钟推进，才能量出画面自己跟不跟得上
  await p.keyboard.press('Space'); await p.waitForTimeout(6000); // 先让自适应分辨率稳定下来
  const m = () => p.evaluate(() => ({ n: window.perf.n, w: document.getElementById('c').width, T: +document.getElementById('seek').value, now: performance.now() }));
  const a = await m(); await p.waitForTimeout(10000); const z = await m();
  live.push({ id: sh.id, title: sh.title, wall: (z.now - a.now) / 1000, adv: z.T - a.T, fps: (z.n - a.n) / ((z.now - a.now) / 1000), w: z.w }); await p.close();
}
await b.close(); s.close();
const f = (x) => x.toFixed(0);
console.log(`# 渲染耗时实测\n`);
console.log(`环境：无头 Chromium（CPU 软件光栅化，无 GPU），${os.cpus().length} 核 ${os.cpus()[0].model.trim()}，画布 1280×720。每段演出均匀取 ${n} 个时刻，每个时刻渲染 4 次取最快一次。\n`);
console.log(`| 演出 | 时长 | 最快帧 ms | 中位 ms | 最慢帧 ms | 中位折合 fps |\n|---|---|---|---|---|---|`);
for (const r of rows) console.log(`| ${r.title}（${r.id}） | ${r.dur.toFixed(1)} s | ${f(r.min)} | ${f(r.med)} | ${f(r.max)} | ${(1000 / r.med).toFixed(0)} |`);
console.log(`\n## 按下播放键之后（自适应分辨率）\n`);
console.log(`同一环境。播放器发现连续多帧超过 36 ms 就把内部分辨率降一档（1 → 0.8 → 0.66 → 0.5，画面仍铺满 1280×720），连续很快再升回去。下表是播放 6 秒之后的 10 秒：\n`);
console.log(`| 演出 | 内部分辨率 | 实际帧率 | 10 秒里演出走了 |\n|---|---|---|---|`);
for (const r of live) console.log(`| ${r.title}（${r.id}） | ${r.w}×${Math.round(r.w * 9 / 16)} | ${r.fps.toFixed(0)} fps | ${(r.adv / r.wall * 10).toFixed(1)} s |`);
console.log(`\n"演出走了"小于 10 秒表示画面跟不上、演出被拖慢（有声音时画面改为追随音频时钟，表现为掉帧而不是变慢）。`);
console.log(`\n**没有测的**：真实 GPU / 普通笔记本上的帧率。这台开发机没有 GPU，上面所有数字都是 CPU 软件光栅化的结果。`);
