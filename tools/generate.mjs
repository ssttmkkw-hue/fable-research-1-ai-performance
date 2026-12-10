// 从一段自然语言故事生成演出脚本：模型写语义 → 编译器/质检给出反馈 → 模型自己改，直到能演。
//
//   node tools/generate.mjs prompt                         打印给写剧本模型的完整系统提示（格式文档 + 资源目录 + 一个范例）
//   node tools/generate.mjs check shows/x.json [--log f]   打印"模型会收到的反馈"（errors / warnings / 数值质检 / 戏剧性建议）
//   node tools/generate.mjs look shows/x.json [--out dir]  看片：渲染成联系表（默认关字幕），给会看图的模型/人检查画面
//   node tools/generate.mjs new --id x --story "……" [--provider anthropic|file] [--rounds 4] [--drafts dir]
//
// provider：
//   anthropic  真实的模型调用（需要 ANTHROPIC_API_KEY 或 `ant auth login`；需要 `npm i @anthropic-ai/sdk`）。
//   file       不联网：依次读取 --drafts 目录里的 draft-1.json、draft-2.json…… 当作模型每一轮的输出（用于离线复现一次生成过程）。
//
// 这个文件本身不含任何"模板故事"：没有模型就没有输出。生成结果会写上 origin 字段，说明它是谁、怎么写出来的。
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { compile } from '../director/compile.js';
import { normalizeAction } from '../director/clips.js';
import { CAST } from '../engine/cast.js';
import { SETS } from '../sets/index.js';
import { qaShow } from './qa.mjs';
import { catalogMarkdown } from './catalog.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---------- 系统提示 ----------
export function systemPrompt() {
  return [
    '你是一位舞台剧编剧兼导演。你要把用户给的一段故事，写成一份可以直接交给"自动演出系统"的演出脚本（JSON）。',
    '系统里的演员是纸艺木偶：它们会走位、注视、做表情、递接道具；镜头、灯光、字幕由导演程序根据你的脚本自动安排。',
    '你只写语义（谁、对谁、做什么、带着什么情绪），不写时间轴和坐标。下面是脚本格式、可用资源目录和一个完整范例。',
    '',
    read('docs/script-format.md'),
    '',
    catalogMarkdown(),
    '',
    '# 范例（《两张票》，约 110 秒）',
    '',
    '```json', read('shows/two-tickets.json').trim(), '```',
    '',
    '# 输出要求',
    '',
    '- 只输出一个 ```json 代码块，里面是完整脚本；代码块之外最多写三行说明。',
    '- 只使用目录里存在的 set、look、道具 type、动作、手势、情绪、站位标记；不要发明新的。',
    '- 演出时长目标 60–120 秒；至少有一段不靠台词也能看懂。',
    '- 收到"检查结果"后，修改脚本并重新输出完整 JSON（不要只输出差异）。',
  ].join('\n');
}

// ---------- 反馈：编译 + 数值质检 + 可机械检查的"戏剧性建议" ----------
export function dramaLint(S, q) {
  const A = []; const acts = []; for (const b of S.beats || []) for (const x of b.do || []) if (x && x.who) { const n = normalizeAction(x); if (n) acts.push({ ...n, who: x.who }); }
  const dur = q.metrics.dur;
  if (dur < 55) A.push(`全剧只有 ${dur}s，太短（目标 60–120s）：多写行为和停顿，而不是多写台词`);
  if (dur > 125) A.push(`全剧 ${dur}s，太长（目标 60–120s）：删掉重复的拍子`);
  const says = acts.filter((a) => a.act === 'say'); const long = says.filter((a) => String(a.text || a.line || '').replace(/[，。！？…—、\s"“”]/g, '').length > 16);
  if (says.length > 16) A.push(`台词 ${says.length} 句，偏多（建议 8–14 句）：能用动作说的就别用嘴说`);
  if (long.length) A.push(`有 ${long.length} 句台词超过 16 个字，例如「${long[0].text || long[0].line}」：拆短或改成动作`);
  for (const c of S.cast || []) {
    const mine = acts.filter((a) => a.who === c.id); const feels = mine.filter((a) => a.act === 'feel').length;
    if (feels < 3) A.push(`${c.id} 全剧只有 ${feels} 次 feel：情绪没有变化过程（建议 4–6 次，渐变）`);
    const looks = mine.filter((a) => ['look', 'avoid'].includes(a.act)).length; if (looks < 3) A.push(`${c.id} 几乎没有主动的视线动作（${looks} 次）：用"看哪里"来演关系`);
    const g = {}; for (const a of mine) if (a.act === 'gesture') g[a.name] = (g[a.name] || 0) + 1; for (const k in g) if (g[k] > 2) A.push(`${c.id} 的手势 ${k} 用了 ${g[k]} 次：同一个手势全剧不要超过两次`);
    const moves = mine.filter((a) => ['walk', 'step', 'enter', 'exit', 'sit', 'stand', 'turn'].includes(a.act)).length; if (moves < 2) A.push(`${c.id} 几乎没有走位（${moves} 次）：距离的变化就是关系的变化`);
  }
  for (const p of S.props || []) if (!acts.some((a) => a.prop === p.id || a.target === p.id || a.at === p.id)) A.push(`道具 ${p.id} 从头到尾没有人碰它也没有人看它：要么用起来，要么删掉`);
  const waits = (S.beats || []).flatMap((b) => b.do || []).filter((x) => x && x.wait >= 0.8).length; if (!waits) A.push('全剧没有一处 ≥0.8s 的停顿（wait）：转折前后各留一口气');
  const sayT = (q.says || []).reduce((s, x) => s + (x.t1 - x.t0), 0); if (dur && sayT / dur > 0.45) A.push(`说话时间占全剧 ${(100 * sayT / dur).toFixed(0)}%：太"话剧"了，把一部分信息交给行为`);
  return A;
}

export function review(S) {
  const q = qaShow(S); const r = { ok: q.ok, errors: q.errors, warnings: q.warnings, notes: q.notes, issues: q.issues, metrics: q.metrics, advice: [] };
  if (q.ok) { const c = compile(S, { sets: SETS, cast: CAST }); q.says = c.says; r.advice = dramaLint(S, q); r.beats = c.beats.map((b) => `${b.id || '?'} ${b.t0.toFixed(1)}–${b.t1.toFixed(1)}s`); }
  r.clean = r.ok && !r.warnings.length && !r.issues.length;
  return r;
}

export function feedbackText(r) {
  const L = ['检查结果：'];
  if (!r.ok) { L.push('【errors｜脚本无法演出，必须修】', ...r.errors.map((e) => '- ' + e)); return L.join('\n'); }
  L.push(`编译通过：全长 ${r.metrics.dur}s，${r.metrics.actions} 个动作，${r.metrics.shots} 个镜头，${r.metrics.lines} 句台词。`, `各拍时间：${r.beats.join(' · ')}`);
  if (r.warnings.length) L.push('【warnings｜能演但有问题，应当修】', ...r.warnings.map((e) => '- ' + e));
  if (r.issues.length) L.push('【画面质检｜演出来会穿帮，应当修】', ...r.issues.map((e) => '- ' + e));
  if (r.advice.length) L.push('【戏剧性建议｜酌情采纳】', ...r.advice.map((e) => '- ' + e));
  if (r.notes.length) L.push('【notes｜编译器替你做的补救，供参考】', ...r.notes.slice(0, 12).map((e) => '- ' + e));
  if (r.clean && !r.advice.length) L.push('没有发现问题。');
  return L.join('\n');
}

export function extractJSON(text) {
  const m = /```(?:json)?\s*\n([\s\S]*?)```/.exec(text); let s = m ? m[1] : text; const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('输出里没有找到 JSON 对象'); return JSON.parse(s.slice(a, b + 1));
}

// ---------- providers ----------
async function anthropicProvider(opt) {
  let Anthropic; try { ({ default: Anthropic } = await import('@anthropic-ai/sdk')); } catch { throw new Error('需要先安装 SDK：npm i @anthropic-ai/sdk'); }
  const client = new Anthropic(); const model = opt.model || 'claude-opus-5-5'; const system = systemPrompt(); const messages = [];
  return {
    name: 'anthropic', model, live: true,
    async next(userText) {
      messages.push({ role: 'user', content: userText });
      // 系统提示很长且每轮不变 → 缓存；被安全分类器拒绝时由服务端自动换模型重试（fallbacks: "default"）。
      const msg = await client.beta.messages.stream({
        model, max_tokens: 32000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
        thinking: { type: 'adaptive' }, output_config: { effort: opt.effort || 'high' },
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }], messages,
      }).finalMessage();
      if (msg.stop_reason === 'refusal') throw new Error('模型拒绝了这个故事' + (msg.stop_details?.explanation ? '：' + msg.stop_details.explanation : ''));
      if (msg.stop_reason === 'max_tokens') throw new Error('输出被截断（max_tokens）');
      messages.push({ role: 'assistant', content: msg.content });
      return { text: msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'), model: msg.model, usage: msg.usage };
    },
  };
}

function fileProvider(opt) {
  const dir = opt.drafts; if (!dir) throw new Error('file provider 需要 --drafts <目录>（里面放 draft-1.json、draft-2.json……）'); let i = 0;
  return { name: 'file', model: opt.model || null, live: false, async next() { const f = path.join(dir, `draft-${++i}.json`); if (!fs.existsSync(f)) throw new Error(`没有下一稿了（${f}）`); return { text: '```json\n' + fs.readFileSync(f, 'utf8') + '\n```' }; } };
}

// 解析和检查分开兜底：JSON 写错是模型的问题，检查器自己抛异常不是 —— 两者不能混成一句"不是合法的 JSON"
const failed = (msg) => ({ ok: false, clean: false, errors: [msg], warnings: [], issues: [], advice: [], notes: [], metrics: {} });
export function safeReview(parse) {
  let S; try { S = parse(); } catch (e) { return { S: null, r: failed('不是合法的 JSON：' + String(e.message || e)) }; }
  try { return { S, r: review(S) }; } catch (e) { return { S, r: { ...failed('检查器内部出错（不是你的脚本格式问题）：' + String(e.message || e) + '。这是系统缺陷；可以先换一种写法绕开最近改动的那一段，并在回复里说明。'), internal: true } }; }
}

// ---------- 生成循环 ----------
export async function generate({ story, provider, rounds = 4, onRound = () => {} }) {
  const log = []; let S = null, r = null, user = `故事：\n${story}\n\n请写出演出脚本。`;
  for (let i = 1; i <= rounds; i++) {
    const out = await provider.next(user);
    { const sr = safeReview(() => extractJSON(out.text)); if (sr.S) S = sr.S; r = sr.r; }
    const fb = feedbackText(r); log.push({ round: i, model: out.model || provider.model, usage: out.usage || null, ok: r.ok, errors: r.errors.length, warnings: r.warnings.length, issues: r.issues.length, advice: r.advice.length, feedback: fb }); onRound(i, r, fb);
    // 第一稿即使干净也给一次"戏剧性建议"的机会；之后只要能演且没有硬伤就停。
    if (r.clean && (!r.advice.length || i > 1)) break;
    user = fb + '\n\n请据此修改，并重新输出完整的 JSON 脚本。';
  }
  return { script: S, review: r, log };
}

// ---------- CLI ----------
function args(argv) { const o = { _: [] }; for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; } else o._.push(a); } return o; }

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = args(process.argv.slice(2)); const cmd = o._[0];
  if (cmd === 'prompt') console.log(systemPrompt());
  else if (cmd === 'check') {
    const f = o._[1]; let r; const raw = fs.readFileSync(f, 'utf8');
    r = safeReview(() => JSON.parse(raw)).r;
    const fb = feedbackText(r); console.log(fb);
    if (o.log) { const L = fs.existsSync(o.log) ? JSON.parse(fs.readFileSync(o.log, 'utf8')) : []; L.push({ round: L.length + 1, at: new Date().toISOString(), sha: crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10), ok: r.ok, errors: r.errors.length, warnings: r.warnings.length, issues: r.issues.length, advice: r.advice.length, dur: r.metrics.dur ?? null, feedback: fb }); fs.writeFileSync(o.log, JSON.stringify(L, null, 1)); }
    process.exit(r.clean ? 0 : 1);
  } else if (cmd === 'new') {
    const story = o.story || (o['story-file'] && fs.readFileSync(o['story-file'], 'utf8')); if (!story || !o.id) { console.error('用法：generate.mjs new --id <id> --story "……" [--provider anthropic|file]'); process.exit(2); }
    const provider = (o.provider || 'anthropic') === 'file' ? fileProvider(o) : await anthropicProvider(o);
    const g = await generate({ story, provider, rounds: +(o.rounds || 4), onRound: (i, r, fb) => console.error(`\n—— 第 ${i} 轮 ——\n${fb}`) });
    if (!g.script || !g.review.ok) { console.error('\n没有得到能演的脚本。'); process.exit(1); }
    g.script.origin = { by: provider.live ? 'model-api' : 'model-replay', provider: provider.name, model: g.log.at(-1).model, rounds: g.log.length, story, at: new Date().toISOString() };
    const out = path.join(ROOT, 'shows', o.id + '.json'); fs.writeFileSync(out, JSON.stringify(g.script, null, 1)); fs.mkdirSync(path.join(ROOT, 'shows/gen'), { recursive: true }); fs.writeFileSync(path.join(ROOT, 'shows/gen', o.id + '.log.json'), JSON.stringify(g.log, null, 1));
    console.error(`\n已写入 ${path.relative(ROOT, out)}（${g.log.length} 轮，${g.review.metrics.dur}s）。用 node tools/capture.mjs sheet ${o.id} out.jpg every:4 看一遍。`);
  } else if (cmd === 'look') {
    // 看片：把这份剧本渲染成按时间排的联系表（每张 12 帧），给会看图的模型/人检查画面。文字反馈查不出"关键的东西不在画面里"这类问题。
    const f = o._[1]; if (!f) { console.error('用法：generate.mjs look <file> [--out dir] [--every 2.5] [--subs]'); process.exit(2); }
    const { execFileSync } = await import('child_process'); const raw = fs.readFileSync(f, 'utf8'); const S = JSON.parse(raw); const c = compile(S, { sets: SETS, cast: CAST }); if (!c.ok) { console.error('脚本无法演出，先跑 check：\n' + c.log.errors.join('\n')); process.exit(1); }
    const abs = path.resolve(f), showsDir = path.join(ROOT, 'shows'); let id, tmp = null;
    if (abs.startsWith(showsDir + path.sep)) id = path.relative(showsDir, abs).replace(/\.json$/, ''); else { fs.mkdirSync(path.join(showsDir, '_look'), { recursive: true }); tmp = path.join(showsDir, '_look', path.basename(abs)); fs.copyFileSync(abs, tmp); id = '_look/' + path.basename(abs, '.json'); }
    const out = path.resolve(o.out || path.join('look', path.basename(abs, '.json'))); fs.mkdirSync(out, { recursive: true }); const every = +(o.every || 2.5); const ts = []; for (let t = every / 2; t < c.dur; t += every) ts.push(+t.toFixed(2));
    try { for (let i = 0; i * 12 < ts.length; i++) { const part = ts.slice(i * 12, i * 12 + 12); const file = path.join(out, `s${i + 1}.jpg`); execFileSync('node', [path.join(ROOT, 'tools/capture.mjs'), 'sheet', id, file, part.join(','), '4', o.subs ? '' : 'nosub=1'], { stdio: ['ignore', 'ignore', 'inherit'] }); console.log(`${path.relative(process.cwd(), file)}  ${part[0]}–${part.at(-1)}s`); } } finally { if (tmp) { fs.rmSync(tmp); try { fs.rmdirSync(path.dirname(tmp)); } catch {} } }
    console.log(`\n共 ${c.dur.toFixed(1)}s，每 ${every}s 一帧${o.subs ? '' : '（关掉了字幕：看画面自己能不能把戏讲清楚）'}。各拍时间：\n` + c.beats.map((b) => `  ${b.id || '?'} ${b.t0.toFixed(1)}–${b.t1.toFixed(1)}s`).join('\n'));
  } else { console.error('用法：generate.mjs prompt | check <file> [--log f] | look <file> [--out dir] [--every 2.5] [--subs] | new --id x --story "……"'); process.exit(2); }
}
