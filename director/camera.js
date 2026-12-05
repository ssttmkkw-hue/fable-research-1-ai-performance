// 镜头规划：每一拍可以指定景别（shot），没指定就按这一拍里发生的事自动选。
// 取景参数由演员在该时间段内的实际位置算出（人走到哪镜头框到哪），所以同一套规则对任何剧本都成立。
// 景别写法："wide" | "full" | "two" | "medium:小满id" | "close:id" | "insert:道具id"，可加 ":push" / ":pull" / ":follow" / ":static"
import { Track } from '../engine/tracks.js';
import { DEG, clamp, lerp, wrapPi } from '../engine/math.js';
import { PROPS } from '../engine/props.js';

export function parseShot(spec) {
  if (!spec) return null; if (typeof spec === 'object') return { type: spec.type || 'two', on: spec.on ? [].concat(spec.on) : null, move: spec.move || null, w: spec.w, dx: spec.dx, dy: spec.dy, trans: spec.trans, dur: spec.dur };
  const parts = String(spec).split(':'); const o = { type: parts[0], on: null, move: null };
  for (const p of parts.slice(1)) { if (['push', 'pull', 'follow', 'static'].includes(p)) o.move = p; else if (p === 'move') o.trans = 'move'; else o.on = (o.on || []).concat(p.split(',')); }
  return o;
}

function onStage(C, t) { const B = C.set.bounds; return Object.keys(C.actors).filter((id) => { const a = C.actors[id]; const p = a.path.at(t); return a.tr.on.at(t) > 0.5 && Math.abs(p.x) < 5.2 && !(B && p.z < B.z0 - 0.7); }); } // 在后墙外（门后）候场的人不算在台上，镜头不为他让位

// 某个时刻、某种景别下的取景
function frameAt(C, sh, t) {
  const set = C.set; const wide = set.wide || { x: 0.2, y: 0.85, w: 6.0 };
  let ids = (sh.on || []).filter((id) => C.actors[id]); const propId = (sh.on || []).find((id) => C.props[id]);
  if (sh.type === 'insert' && propId) { const p = C.props[propId].at(t).p; return { x: p[0] + (sh.dx || 0), y: p[1] + 0.03 + (sh.dy || 0), z: p[2], w: sh.w || 1.05, pitch: 3 * DEG }; }
  if (!ids.length) ids = onStage(C, t); if (!ids.length) ids = Object.keys(C.actors).slice(0, 2);
  const heads = ids.map((id) => C.actors[id].approxHead(t));
  const x0 = Math.min(...heads.map((h) => h[0])), x1 = Math.max(...heads.map((h) => h[0])); const cx = (x0 + x1) / 2, span = x1 - x0;
  const hy = heads.reduce((s, h) => s + h[1], 0) / heads.length, hyMax = Math.max(...heads.map((h) => h[1])); const cz = heads.reduce((s, h) => s + h[2], 0) / heads.length;
  const lead = (k) => { if (ids.length !== 1) return 0; const a = C.actors[ids[0]]; const f = wrapPi(a.tr.face.at(t)); return Math.sin(f) * k; };
  let f;
  switch (sh.type) {
    case 'wide': { const w = Math.max(wide.w, span + 2.8); f = { x: lerp(wide.x, cx, span + 2.8 > wide.w ? 1 : 0.55), y: wide.y, z: 0, w, pitch: 5 * DEG }; break; }
    case 'full': f = { x: cx + lead(0.25), y: 0.72, z: cz, w: Math.max(3.3, span + 2.2), pitch: 5 * DEG }; break;
    case 'two': f = { x: cx, y: hy - 0.36, z: cz, w: clamp(span + 1.8, 2.5, 4.6), pitch: 4 * DEG }; break;
    case 'medium': f = { x: cx + lead(0.22), y: hy - 0.26, z: cz, w: Math.max(2.25, span + 1.5), pitch: 4 * DEG }; break;
    case 'close': f = { x: cx + lead(0.1), y: hyMax - 0.1, z: cz, w: Math.max(1.5, span + 1.05), pitch: 3 * DEG }; break;
    case 'low': f = { x: cx, y: 0.45, z: cz, w: Math.max(2.6, span + 1.6), pitch: 1 * DEG }; break;
    default: f = { x: cx, y: hy - 0.36, z: cz, w: clamp(span + 1.8, 2.5, 4.6), pitch: 4 * DEG };
  }
  // 单人镜头：别让另一个人的半张脸闯进画面 —— 能让开就让开，让不开就干脆把两张脸都框进来
  if (ids.length === 1 && (sh.type === 'close' || sh.type === 'medium') && !sh.w) {
    for (const oid of onStage(C, t)) { if (oid === ids[0]) continue; const oh = C.actors[oid].approxHead(t); const half = f.w / 2; const d = oh[0] - f.x; const need = half + 0.32 - Math.abs(d);
      if (need <= 0) continue; const maxShift = half * 0.42;
      if (need <= maxShift) f.x -= Math.sign(d || 1) * need;
      else { const sx = heads[0][0]; f.x = (sx + oh[0]) / 2; f.w = Math.max(f.w, Math.abs(oh[0] - sx) + 1.15); f.y = Math.max(heads[0][1], oh[1]) - 0.12; } }
  }
  // 画面里有人撑着伞：给伞面留出头顶空间（伞是这场戏的一部分，不能被画框切掉）
  if (sh.type !== 'wide' && sh.type !== 'low' && !sh.w) for (const pid in C.props) { const inst = C.props[pid]; if (!PROPS[inst.type] || !PROPS[inst.type].top) continue; const q = inst.at(t); const o = q.owner;
    if (!o || o.kind !== 'hand' || !ids.includes(o.actor) || q.vis < 0.5 || (inst.state.at(t).open ?? 1) < 0.5) continue;
    const need = q.p[1] + 0.76 - (f.y + f.w * 0.27); if (need > 0) { const k = Math.min(need, 0.45); f.y += k * 0.55; f.w += k * 1.7; } }
  if (sh.w) f.w = sh.w; f.x += sh.dx || 0; f.y += sh.dy || 0;
  return f;
}

// 没有指定景别时的自动选择
function autoShot(C, beat, idx, prev, nBeats) {
  const acts = beat.acts; const whoSet = [...new Set(acts.map((a) => a.who))]; const has = (...n) => acts.find((a) => n.includes(a.act));
  const on = onStage(C, (beat.t0 + beat.t1) / 2);
  if (idx === 0) return { type: 'wide', move: 'push' };
  const mv = acts.find((a) => ['enter', 'exit'].includes(a.act)); if (mv) return { type: 'wide', move: 'static' };
  const hx = has('give', 'offer', 'take', 'touch', 'hug', 'hold_over');
  if (hx) { const o = hx.to || hx.who2 || hx.target; return { type: 'two', on: C.actors[o] ? [hx.who, o] : null, move: 'push' }; }
  const ins = has('inspect', 'take_out', 'open', 'show'); if (ins) return { type: 'medium', on: [ins.who], move: 'push' };
  const strong = acts.find((a) => a.act === 'feel' && (a.level ?? 1) >= 0.8);
  if (whoSet.length === 1) return { type: strong && !has('walk', 'step') ? 'close' : 'medium', on: whoSet, move: 'push' };
  const says = acts.filter((a) => a.act === 'say');
  if (says.length === 1 && prev && prev.type === 'two' && String(says[0].text || '').length >= 7) return { type: 'medium', on: [says[0].who], move: 'static' };
  if (strong && prev && prev.type !== 'close') return { type: 'close', on: [strong.who], move: 'push' };
  if (on.length > 2) return { type: 'full', move: 'static' };
  if (prev && prev.type === 'two' && says.length) { const s = says[says.length - 1]; if (s.to && C.actors[s.to]) return { type: 'medium', on: [s.to], move: 'static' }; }
  return { type: 'two', move: 'static' };
}

export function planCamera(C, beats, dur) {
  const reqs = []; let prev = null;
  beats.forEach((b, i) => { let sh = parseShot(b.shot); const auto = !sh; if (!sh) sh = autoShot(C, b, i, prev, beats.length); reqs.push({ t: b.t0, sh, auto, beat: b.id }); prev = sh; });
  for (const c of C.cuts) reqs.push({ t: c.t, sh: parseShot(c.spec), auto: false });
  reqs.sort((a, b) => a.t - b.t);
  // 太短的自动镜头并入前一个；同景别同对象的相邻镜头合并（不白切）
  const shots = [];
  for (const r of reqs) { const p = shots[shots.length - 1];
    if (p && r.auto && r.t - p.t < 1.6) continue;
    if (p && p.sh.type === r.sh.type && String(p.sh.on) === String(r.sh.on) && r.sh.type !== 'insert' && (r.auto || !r.sh.trans)) { if (r.auto || p.sh.move === r.sh.move) continue; }
    shots.push(r); }
  if (shots.length) shots[0].t = Math.min(shots[0].t, 0);
  const track = new Track(frameAt(C, shots[0].sh, 0.1));
  shots.forEach((s, i) => {
    const t0 = s.t, t1 = i + 1 < shots.length ? shots[i + 1].t : dur; s.t1 = t1; const sh = s.sh; const n = Math.max(2, Math.ceil((t1 - t0) / 0.25));
    // 采样这个镜头期间的取景，判断是否需要跟拍
    const fr = []; for (let k = 0; k <= n; k++) fr.push(frameAt(C, sh, lerp(t0, t1, k / n) ));
    const xs = fr.map((f) => f.x); const drift = Math.max(...xs) - Math.min(...xs); const ws = fr.map((f) => f.w);
    let move = sh.move || (drift > 0.55 ? 'follow' : 'static');
    const zoom = move === 'push' ? 0.9 : move === 'pull' ? 1.12 : 0.975;
    const mk = (f, k) => ({ x: f.x, y: f.y, z: f.z, w: f.w * lerp(1, zoom, k), pitch: f.pitch });
    let f0, f1;
    if (move === 'follow' || (drift > 0.55 && move !== 'static')) {
      // 平滑后的跟拍：对采样做滑动平均，镜头略微落后于人
      const sm = fr.map((f, k) => { let sx = 0, sy = 0, sw = 0, c = 0; for (let j = Math.max(0, k - 3); j <= Math.min(n, k + 2); j++) { sx += fr[j].x; sy += fr[j].y; sw += fr[j].w; c++; } return { ...f, x: sx / c, y: sy / c, w: Math.max(...ws.slice(Math.max(0, k - 4), k + 5)) }; });
      f0 = mk(sm[0], 0); if (sh.trans === 'move' && i > 0) track.to(t0, t0 + (sh.dur ?? 1.2), f0, 'inOut'); else track.set(t0, f0);
      for (let k = 1; k <= n; k++) track.to(lerp(t0, t1, (k - 1) / n), lerp(t0, t1, k / n), mk(sm[k], k / n), 'linear');
    } else {
      // 静止镜头：取景覆盖整个镜头期间的活动范围，带一点极慢的推近
      const xa = Math.min(...xs), xb = Math.max(...xs); const base = { ...fr[0], x: (xa + xb) / 2, y: fr.reduce((s2, f) => s2 + f.y, 0) / fr.length, w: Math.max(...ws) + (xb - xa) };
      f0 = mk(base, 0); f1 = mk(base, 1);
      if (sh.trans === 'move' && i > 0) { const d = Math.min(sh.dur ?? 1.4, t1 - t0); track.to(t0, t0 + d, mk(base, d / (t1 - t0)), 'inOut'); track.to(t0 + d, t1, f1, 'linear'); }
      else { track.set(t0, f0); track.to(t0, t1, f1, 'linear'); }
    }
    s.move = move;
  });
  return { track, shots: shots.map((s) => ({ t0: s.t, t1: s.t1, type: s.sh.type, on: s.sh.on, move: s.move, auto: s.auto })) };
}
