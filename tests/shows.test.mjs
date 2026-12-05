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
