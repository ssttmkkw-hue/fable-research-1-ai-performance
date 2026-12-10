// 自动化测试： node --test tests/
// 1) 每部演出都能无错误、无警告地编译；2) 数值质检（脚滑/瞬移/穿人/道具离手/镜头切头/台词重叠）在阈值内；
// 3) 演出是 t 的纯函数（任意顺序取值结果一致）；4) 静态检查能抓住常见的剧本错误；5) 每个手势/动作都能单独执行不抛错。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { compile, checkScript } from '../director/compile.js';
import { CAST } from '../engine/cast.js';
import { SETS } from '../sets/index.js';
import { GESTURES } from '../director/clips.js';
import { qaShow, listShows } from '../tools/qa.mjs';

const env = { sets: SETS, cast: CAST };
const shows = listShows().map((s) => ({ ...s, S: JSON.parse(fs.readFileSync(s.file, 'utf8')) }));

for (const s of shows) {
  test(`演出《${s.title}》编译无错误无警告，数值质检通过`, () => {
    const q = qaShow(s.S);
    assert.equal(q.ok, true, q.errors.join('\n'));
    assert.deepEqual(q.warnings, [], '编译警告');
    const m = q.metrics;
    assert.ok(m.dur >= 55 && m.dur <= 125, `时长 ${m.dur}s 应在 60–120s 左右`);
    assert.ok(m.maxRootSpeed < 4.2, `位置瞬移 ${m.maxRootSpeed}`);
    assert.ok(m.maxHandSpeed < 9, `手速 ${m.maxHandSpeed}`);
    assert.ok(m.maxHeadSpeed < 4.5, `头速 ${m.maxHeadSpeed}`);
    assert.ok(m.maxFootSlideCm < 2.0, `脚滑 ${m.maxFootSlideCm} cm/帧`);
    assert.ok(m.maxPropSpeed < 9, `道具跳变 ${m.maxPropSpeed}`);
    assert.ok(m.minActorGap > 0.2, `演员重叠 ${m.minActorGap}`);
    assert.equal(m.headCutOffFrames, 0, '镜头把对象的头切出画面');
    assert.equal(m.sayOverlaps, 0, '同一人台词重叠');
    assert.deepEqual(q.issues, []);
  });

  test(`演出《${s.title}》是时间的纯函数`, () => {
    const a = compile(s.S, env), b = compile(s.S, env);
    const ts = [3.3, 41.7, 12.1, 77.7, 12.1, 3.3].map((t) => Math.min(t, a.dur - 1));
    const snap = (r, t) => JSON.stringify(r.order.map((id) => { const p = r.actors[id].pose(t); return [p.sk.head, p.sk.armL.wr, p.sk.armR.wr, p.P.footL, p.face]; }).concat([r.cam.at(t)]));
    const A = ts.map((t) => snap(a, t)); const B = ts.slice().reverse().map((t) => snap(b, t)).reverse();
    assert.deepEqual(A, B); assert.equal(A[0], A[5]); assert.equal(A[2], A[4]);
  });
}

test('静态检查：常见剧本错误会被报出来，并带位置', () => {
  const base = () => JSON.parse(JSON.stringify(shows[0].S));
  const errs = (mut) => { const S = base(); mut(S); return checkScript(S, env).errors.join('\n'); };
  assert.match(errs((S) => { S.set = 'nowhere'; }), /布景|set/);
  assert.match(errs((S) => { S.cast[0].look = 'nobody'; }), /look/);
  assert.match(errs((S) => { S.beats[1].do[0].act = 'teleport'; }), /beats\[1\].*teleport/);
  assert.match(errs((S) => { S.beats[2].do[0].who = 'ghost'; }), /beats\[2\].*ghost/);
  assert.match(errs((S) => { S.beats[1].do[0].prop = 'tiket'; }), /tiket/);
  assert.match(errs((S) => { S.props[0].type = 'sword'; }), /sword/);
  assert.equal(checkScript(base(), env).errors.length, 0);
});

test('连续性：手里没有的东西不能递；没有空手不能再拿（给出警告而不是崩溃）', () => {
  const S = { title: 't', set: Object.keys(SETS)[0], cast: [{ id: 'a', look: 'xiaoman', at: 'left' }, { id: 'b', look: 'laozhou', at: 'right' }],
    props: [{ id: 'e', type: 'envelope', holder: 'a' }, { id: 'k', type: 'ticket', holder: 'a', hand: 'L' }, { id: 'c', type: 'cup', at: 'center' }],
    beats: [{ do: [{ who: 'b', act: 'offer', prop: 'e', to: 'a' }, { who: 'a', act: 'pick_up', prop: 'c' }] }] };
  const r = compile(S, env); assert.equal(r.ok, true); assert.ok(r.log.warnings.length >= 2, r.log.warnings.join('|'));
});

test('每个手势都能单独执行', () => {
  for (const g of GESTURES) {
    const S = { title: 'g', set: Object.keys(SETS)[0], cast: [{ id: 'a', look: 'xiaoman', at: 'left' }, { id: 'b', look: 'laozhou', at: 'right' }], props: [{ id: 'c', type: 'cup', holder: 'a' }],
      beats: [{ do: [{ who: 'a', act: 'gesture', name: g, at: 'b' }, { who: 'b', act: 'gesture', name: g, at: 'a' }, { wait: 0.5 }, { who: 'a', act: 'gesture', name: 'lower' }, { who: 'b', act: 'gesture', name: 'relax' }] }] };
    const r = compile(S, env); assert.equal(r.ok, true, g + ': ' + (r.log.errors || []).join());
    for (let t = 0; t < r.dur; t += 0.1) for (const id of r.order) { const p = r.actors[id].pose(t); for (const v of [...p.sk.head, ...p.sk.armL.wr, ...p.sk.armR.wr, ...p.P.footL]) assert.ok(Number.isFinite(v), `${g} 在 t=${t.toFixed(1)} 产生了非有限数`); }
  }
});

test('走位会绕开家具和别的演员', () => {
  const set = SETS.platform_night; const S = { title: 'r', set: 'platform_night', cast: [{ id: 'a', look: 'xiaoman', at: [-1.4, -0.2] }, { id: 'b', look: 'laozhou', at: [-0.6, -0.2] }], props: [],
    beats: [{ do: [{ who: 'a', act: 'walk', to: [1.0, -0.2] }, { who: 'a', act: 'walk', to: [0.6, -1.3] }] }] };
  const r = compile(S, env); assert.equal(r.ok, true);
  let minGap = 9, inBench = 0; const ob = set.obstacles[0];
  for (let t = 0; t < r.dur; t += 1 / 30) { const a = r.actors.a.path.at(t), b = r.actors.b.path.at(t); minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z)); if (a.x > ob.x0 + 0.05 && a.x < ob.x1 - 0.05 && a.z > ob.z0 + 0.05 && a.z < ob.z1 - 0.05) inBench++; }
  assert.ok(minGap > 0.3, `穿过了另一个演员（最近 ${minGap.toFixed(2)} m）`); assert.equal(inBench, 0, '穿过了长椅');
});

// —— 以下几条来自模型生成剧本暴露出的真实缺陷（见 shows/gen/README.md、docs/iteration-log.md）——
test('两个人互相从对方手里抢东西（拉扯）不会让求值打转', () => {
  const S = { title: 'tug', set: 'platform_night', cast: [{ id: 'a', look: 'xiaoman', at: 'left' }, { id: 'b', look: 'laozhou', at: 'center' }], props: [{ id: 's', type: 'suitcase', holder: 'b' }],
    beats: [{ do: [{ who: 'a', act: 'take', prop: 's', manner: 'snatch' }, { who: 'b', act: 'take', prop: 's', manner: 'snatch' }, { who: 'a', act: 'take', prop: 's', manner: 'snatch' }, { wait: 0.5 }] }] };
  const q = qaShow(S); assert.equal(q.ok, true); assert.ok(q.metrics.frames > 30);
});

test('同一个门洞：两个人先后下场会排队，不会叠在门口', () => {
  const S = { title: 'door', set: 'platform_night', cast: [{ id: 'a', look: 'xiaoman', at: [-1.0, -0.4] }, { id: 'b', look: 'laozhou', at: [-0.4, -0.4] }], props: [],
    beats: [{ do: [{ cue: 'train' }, { wait: 9 }, { who: 'a', act: 'exit', to: 'train_door' }, { who: 'b', act: 'exit', to: 'train_door', sync: 'with' }] }] };
  const r = compile(S, env); assert.equal(r.ok, true); let minGap = 9;
  for (let t = 0; t < r.dur; t += 1 / 30) { if (r.actors.a.tr.on.at(t) < 0.99 || r.actors.b.tr.on.at(t) < 0.99) continue; const a = r.actors.a.path.at(t), b = r.actors.b.path.at(t); minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z)); }
  assert.ok(minGap > 0.35, `两人在门口重叠（最近 ${minGap.toFixed(2)} m）`);
});

test('原地转身：转得越多用时越长（半圈不少于 0.8 秒），跑着起步脚不瞬移', () => {
  const S = { title: 'turn', set: 'platform_night', cast: [{ id: 'a', look: 'xiaoman', at: 'center', facing: 'right' }, { id: 'b', look: 'laozhou', at: 'far_left' }], props: [],
    beats: [{ do: [{ who: 'a', act: 'turn', to: 'left' }, { wait: 0.4 }, { who: 'a', act: 'walk', to: 'right', pace: 'run' }, { wait: 0.4 }] }] };
  const q = qaShow(S); assert.equal(q.ok, true); assert.ok(q.metrics.maxFootSlideCm < 2.0, `脚滑 ${q.metrics.maxFootSlideCm}`);
});

test('手里拿着东西时"抱紧"能演出来（不被静默跳过）', () => {
  const S = { title: 'clutch', set: 'platform_night', cast: [{ id: 'a', look: 'laozhou', at: 'center' }, { id: 'b', look: 'xiaoman', at: 'right' }], props: [{ id: 's', type: 'suitcase', holder: 'a' }],
    beats: [{ do: [{ who: 'a', act: 'gesture', name: 'hug_self', hold: 1 }] }] };
  const r = compile(S, env); assert.equal(r.ok, true); const side = r.props.s.at(0.2).owner.side;
  const y0 = r.actors.a.pose(0.1).sk['arm' + side].wr[1], y1 = r.actors.a.pose(1.0).sk['arm' + side].wr[1]; assert.ok(y1 - y0 > 0.12, `拿着箱子的手应当抬到胸前（抬高了 ${(y1 - y0).toFixed(2)} m）`);
});

test('检查器：脚本写错和检查器自己出错分开报告', async () => {
  const { safeReview } = await import('../tools/generate.mjs');
  assert.match(safeReview(() => JSON.parse('{bad')).r.errors[0], /不是合法的 JSON/);
  const boom = safeReview(() => ({ get cast() { throw new Error('boom'); } })).r; assert.equal(boom.internal, true); assert.match(boom.errors[0], /检查器内部出错/);
});

// —— 个性层（engine/persona.js）——
for (const s of shows) {
  test(`个性层不改《${s.title}》的时间线（台词、声音事件、镜头、动作的时刻逐项相同）`, () => {
    const sig = (persona) => { const r = compile(s.S, { ...env, persona }); return JSON.stringify({ dur: r.dur, audio: r.audio, subs: r.subs, says: r.says.map((x) => [x.who, x.t0, x.t1]), shots: r.shots.map((x) => [x.t0, x.t1]), tl: r.timeline.map((x) => [x.who, x.act, x.t0, x.t1]) }); };
    assert.equal(sig(undefined), sig(false));
  });
}
test('个性层：剧本可以给同一个造型换性子；写错名字会被检查器指出', () => {
  const mk = (persona) => ({ title: 'p', set: 'platform_night', cast: [{ id: 'a', look: 'ashu', at: 'center', facing: 'front', persona }, { id: 'b', look: 'xiaoman', at: 'right' }], beats: [{ do: [{ wait: 6 }] }] });
  const hand = (persona) => compile(mk(persona), env).actors.a.pose(4).sk.armR.wr, pelvis = compile(mk('plain'), env).actors.a.pose(4).sk.pelvis;
  assert.ok(hand('plain')[2] - pelvis[2] > -0.05, '中性：手垂在身侧');
  assert.ok(hand('steady')[2] - pelvis[2] < -0.08, '沉稳：手背到身后');
  assert.ok(hand('brisk')[1] - hand('plain')[1] > 0.08, '利落：手叉在腰上（比垂手高）');
  assert.match(checkScript(mk('nope'), env).errors.join('\n'), /persona "nope" 不存在/);
});
test('个性层：坐着、拿着东西的手不摆习惯手位', () => {
  const S = { title: 'p', set: 'platform_night', cast: [{ id: 'a', look: 'laozhou', at: 'center', facing: 'front' }, { id: 'b', look: 'xiaoman', at: 'right' }], props: [{ id: 's', type: 'suitcase', holder: 'a' }], beats: [{ do: [{ wait: 6 }] }] };
  const r = compile(S, env), off = compile(S, { ...env, persona: false });
  for (const side of ['L', 'R']) { const p = r.actors.a.pose(4).sk['arm' + side].wr, q = off.actors.a.pose(4).sk['arm' + side].wr; assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.06, `手里有箱子时两只手都不背到身后（${side}）`); }
});

test('道具状态：花可以是蔫的，也可以在演出中渐变；写错状态名会被检查器指出', () => {
  const mk = (set) => ({ title: 'w', set: 'bus_stop_rain', cast: [{ id: 'a', look: 'dou', at: 'center' }, { id: 'b', look: 'nainai', at: 'right' }], props: [{ id: 'f', type: 'flower', holder: 'a', state: { wilt: 1 } }],
    beats: [{ do: [{ wait: 1 }, { prop_state: 'f', set, dur: 2 }, { wait: 4 }] }] });
  const r = compile(mk({ wilt: 0.2 }), env); assert.equal(r.ok, true);
  assert.equal(r.props.f.at(0.5).state.wilt, 1); assert.ok(Math.abs(r.props.f.at(5).state.wilt - 0.2) < 1e-6); const mid = r.props.f.at(2.3).state.wilt; assert.ok(mid < 1 && mid > 0.2, `渐变中 ${mid}`);
  assert.match(checkScript(mk({ bloom: 1 }), env).errors.join('\n'), /没有状态 "bloom"/);
});

// —— 声音 ——
// 脚步声是从姿态里采样出来的：改了站姿、个性、步态之后，画面上的落地时刻会变，旧的配音就对不上了。
// 这一项只检查“audio/out 里的声音是不是按当前时间轴生成的”，不重新生成。
test('配音与当前时间轴同步（过期时先跑 node audio/build.mjs <id>）', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['audio/build.mjs', '--check', '--all'], { encoding: 'utf8' });
  const stale = (r.stderr + r.stdout).split('\n').filter((l) => /^(STALE|MISS)/.test(l) || /过期|缺失/.test(l));
  assert.equal(r.status, 0, '声音过期或缺失：\n' + stale.join('\n'));
});
