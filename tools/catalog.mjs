// 从代码里导出"可用资源目录"（布景、角色、道具、手势、情绪、步态），保证给写剧本的人/模型看的清单永远和引擎一致。
//   node tools/catalog.mjs            → Markdown（写进 docs/catalog.md）
//   node tools/catalog.mjs --json     → JSON
import { CAST } from '../engine/cast.js';
import { SETS } from '../sets/index.js';
import { PROPS } from '../engine/props.js';
import { EMO } from '../engine/actor.js';
import { GESTURES, CLIPS } from '../director/clips.js';

export function catalog() {
  const r2 = (v) => v.map((x) => +(+x).toFixed(2));
  return {
    sets: Object.values(SETS).map((s) => ({
      id: s.id, name: s.name, desc: s.desc, cold: !!s.cold, bounds: s.bounds,
      marks: Object.fromEntries(Object.entries(s.marks || {}).map(([k, v]) => [k, r2(v)])),
      seats: Object.fromEntries(Object.entries(s.seats || {}).map(([k, v]) => [k, Object.keys(v.spots)])),
      surfaces: Object.keys(s.surfaces || {}), looks: Object.keys(s.looks || {}), cues: s.cues || {},
      portals: Object.fromEntries(Object.entries(s.portals || {}).map(([k, v]) => [k, v.desc || ''])),
      light: s.lightDesc || null,
    })),
    cast: Object.entries(CAST).map(([id, c]) => ({ look: id, name: c.name, desc: c.desc, voice: c.voice || null })),
    props: Object.entries(PROPS).map(([id, p]) => ({ type: id, name: p.name, container: !!p.container, big: !!p.big })),
    actions: Object.keys(CLIPS), gestures: GESTURES, emotions: Object.keys(EMO).filter((k) => k !== 'neutral'),
  };
}

export function catalogMarkdown() {
  const c = catalog(); const L = [];
  L.push('# 可用资源目录（自动生成，勿手改）', '', '由 `node tools/catalog.mjs > docs/catalog.md` 生成。', '');
  L.push('## 布景 set', '');
  for (const s of c.sets) {
    L.push(`### \`${s.id}\` ${s.name}`, '', s.desc, '');
    L.push(`- 活动范围：x ${s.bounds.x0}..${s.bounds.x1}，z ${s.bounds.z0}..${s.bounds.z1}（x 向右，z 朝观众；单位米）`);
    L.push(`- 站位标记 marks：${Object.entries(s.marks).map(([k, v]) => `\`${k}\`[${v}]`).join('、')}`);
    if (Object.keys(s.seats).length) L.push(`- 可坐 seats：${Object.entries(s.seats).map(([k, v]) => `\`${k}\`（座位点：${v.map((x) => '`' + x + '`').join('、')}）`).join('；')}`);
    L.push(`- 台面 surfaces（put_down 的 on / 道具初始 on）：${s.surfaces.map((x) => '`' + x + '`').join('、')}`);
    if (s.looks.length) L.push(`- 可注视的景物 looks：${s.looks.map((x) => '`' + x + '`').join('、')}`);
    const cues = Object.entries(s.cues); if (cues.length) L.push(`- 舞台提示 cues：${cues.map(([k, v]) => `\`${k}\`——${v}`).join('；')}`);
    const po = Object.entries(s.portals); if (po.length) L.push(`- 门洞 portals（exit 的 to：走进去并淡出）：${po.map(([k, v]) => `\`${k}\`——${v}`).join('；')}`);
    if (s.light) L.push(`- 灯光：${s.light}`);
    L.push('');
  }
  L.push('## 角色造型 look', '');
  for (const x of c.cast) L.push(`- \`${x.look}\` ${x.name}：${x.desc || ''}`);
  L.push('', '## 道具 type', '');
  L.push(c.props.map((p) => `\`${p.type}\`${p.name}${p.container ? '（容器，可 open / 从里面 take_out）' : ''}`).join('、'));
  L.push('', '## 动作 act', '', c.actions.map((x) => '`' + x + '`').join('、'));
  L.push('', '## 手势 gesture.name', '', c.gestures.map((x) => '`' + x + '`').join('、'));
  L.push('', '## 情绪 emo', '', c.emotions.map((x) => '`' + x + '`').join('、'), '');
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(process.argv.includes('--json') ? JSON.stringify(catalog(), null, 1) : catalogMarkdown());
