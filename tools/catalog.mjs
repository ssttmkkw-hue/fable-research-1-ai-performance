// 从代码里导出"可用资源目录"（布景、角色、道具、手势、情绪、步态），保证给写剧本的人/模型看的清单永远和引擎一致。
//   node tools/catalog.mjs            → Markdown（写进 docs/catalog.md）
//   node tools/catalog.mjs --json     → JSON
import { CAST } from '../engine/cast.js';
import { PERSONAS } from '../engine/persona.js';
import { SETS } from '../sets/index.js';
import { PROPS } from '../engine/props.js';
import { EMO } from '../engine/actor.js';
import { GESTURES, CLIPS } from '../director/clips.js';

// 个性原型的一句话说明（给写剧本的人/模型看；参数在 engine/persona.js）
const PERSONA_DESC = [
  ['plain', '没有个性层：中性站姿，手自然下垂'],
  ['steady', '沉稳寡言的长辈：微驼、背着手、反应慢半拍、点头少而重'],
  ['gentle', '慈祥的老人：驼背、两手叠在身前、慢慢晃、爱点头'],
  ['shy', '腼腆怕生：含胸耸肩、头略低、一只手握着另一条胳膊、看人一眼就躲开'],
  ['bright', '开朗爱笑：挺胸、头微歪、手背在身后、反应快'],
  ['earnest', '认真、心里有事：微微前倾、手垂着、看人很快'],
  ['jolly', '乐呵呵的胖大叔：身子后仰、手搭在肚子上、动作幅度大'],
  ['brisk', '利落的急性子：挺直、叉腰、反应最快'],
  ['cool', '冷静、有距离感：挺直、抱着胳膊、几乎不动、主要用眼睛看人'],
  ['slouch', '吊儿郎当：塌腰、胯往前送、歪头、两手插兜、东张西望'],
  ['child', '小孩：仰头看大人、站不住、踮脚、反应最快'],
];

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
    cast: Object.entries(CAST).map(([id, c]) => ({ look: id, name: c.name, desc: c.desc, voice: c.voice || null, persona: typeof c.persona === 'string' ? c.persona : (c.persona && c.persona.base) || 'plain' })),
    personas: PERSONA_DESC.filter(([k]) => PERSONAS[k]).map(([id, desc]) => ({ id, desc })),
    props: Object.entries(PROPS).map(([id, p]) => ({ type: id, name: p.name, container: !!p.container, big: !!p.big, states: p.states || null })),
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
  for (const x of c.cast) L.push(`- \`${x.look}\` ${x.name}：${x.desc || ''}（自带个性 \`${x.persona}\`）`);
  L.push('', '## 个性 persona', '', '每个造型自带一种个性（体态、习惯手位、闲时小动作、听人说话时的反应快慢）。cast 条目可以写 `"persona": "名字"` 换一种（同一个造型演不同性子的人）；不写就用造型自带的。个性不改变任何台词和动作的时间。', '');
  for (const x of c.personas) L.push(`- \`${x.id}\`：${x.desc}`);
  L.push('', '## 道具 type', '');
  L.push(c.props.map((p) => `\`${p.type}\`${p.name}${p.container ? '（容器，可 open / 从里面 take_out）' : ''}`).join('、'));
  const withState = c.props.filter((p) => p.states); if (withState.length) { L.push('', '道具自身的状态（props 条目的 `state` 给初值；`{"prop_state": id, "set": {…}, "dur": 秒}` 让它渐变）：'); for (const p of withState) L.push(`- \`${p.type}\`：${Object.entries(p.states).map(([k, v]) => `\`${k}\` ${v}`).join('；')}`); }
  L.push('', '## 动作 act', '', c.actions.map((x) => '`' + x + '`').join('、'));
  L.push('', '## 手势 gesture.name', '', c.gestures.map((x) => '`' + x + '`').join('、'));
  L.push('', '## 情绪 emo', '', c.emotions.map((x) => '`' + x + '`').join('、'), '');
  return L.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(process.argv.includes('--json') ? JSON.stringify(catalog(), null, 1) : catalogMarkdown());
