// 角色个性（数据）：同一个动作、同一句台词，不同的人"怎么站、手放哪、多快有反应、闲下来干什么"。
// 只叠加在演出之上：不改时间线（台词、走位、镜头、声音事件的时刻都不变），关掉之后与原来逐帧一致。
// 用法：engine/cast.js 的角色条目写 persona: '原型名' 或 { base: '原型名', ...覆盖项 }；
//      剧本 cast 条目也可以写 persona 覆盖造型自带的那一个（同一个造型换一种性子）。

// 中性值：全部取这些值 = 没有个性层
export const PLAIN = {
  // —— 体态（站姿上的常量偏移；坐下时前倾类减半）——
  bend: 0, lean: 0, shrug: 0, chestUp: 0, headPitch: 0, headRoll: 0, hipFwd: 0, knee: 0, stance: 1,
  // —— 生理节律 ——
  blink: 3.4, breath: 1, fidget: 1,
  // —— 习惯手位：站着、手里没东西、剧本没安排手的时候放哪（HAND 预设名）；walk: 走路时也保持；both: 两只手都闲着才摆（背手、叠手这类双手的习惯）——
  rest: { L: 'hang', R: 'hang', walk: false, both: false },
  // —— 闲时小动作：kind = shift 换重心 | still 几乎不动 | sway 慢慢晃 | look 东张西望 | fidget 局促 | bounce 踮脚 ——
  idle: { kind: 'shift', every: 1, amp: 1 },
  // —— 听别人说话：多久才看过去、头转多快、头跟多少（其余交给眼睛）、点头幅度、点头意愿、看一会儿就躲开目光的概率 ——
  listen: { delay: 0.2, headDur: 0.5, headW: 0.7, nod: 1, nodP: 0, breakGaze: 0 },
  // —— 自己说话时身体重音的幅度 ——
  talk: 1,
};

export const PERSONAS = {
  plain: {},
  // 沉稳寡言的老人：微驼、背着手、反应慢半拍、点头少但重
  steady: { bend: 0.12, knee: 0.012, shrug: -0.25, stance: 1.08, blink: 4.6, breath: 1.2, fidget: 0.6,
    rest: { L: 'back', R: 'back', walk: true, both: true }, idle: { kind: 'still', every: 1.7, amp: 0.7 },
    listen: { delay: 0.45, headDur: 0.8, headW: 0.55, nod: 1.35, nodP: -0.1 }, talk: 0.85 },
  // 慈祥的老太太：驼得更明显、两手叠在身前、慢慢晃、爱点头
  gentle: { bend: 0.19, knee: 0.018, shrug: -0.3, headPitch: 0.02, blink: 4.2, fidget: 0.7,
    rest: { L: 'clasp', R: 'clasp', walk: true, both: true }, idle: { kind: 'sway', every: 1.3, amp: 1 },
    listen: { delay: 0.4, headDur: 0.75, headW: 0.75, nod: 1.5, nodP: 0.3 }, talk: 1 },
  // 腼腆：含胸、耸肩、头略低、一只手握着另一条胳膊、听人说话时看一眼就躲开
  shy: { bend: 0.07, shrug: 0.4, headPitch: 0.09, stance: 0.8, blink: 2.6, fidget: 1.5,
    rest: { L: 'hang', R: 'elbow', walk: false, both: true }, idle: { kind: 'fidget', every: 0.9, amp: 1 },
    listen: { delay: 0.3, headDur: 0.55, headW: 0.5, nod: 0.8, nodP: 0, breakGaze: 0.75 }, talk: 0.75 },
  // 开朗爱笑：挺胸、头微歪、手背在身后、反应快、爱点头
  bright: { bend: -0.02, chestUp: 0.006, headRoll: 0.05, blink: 3.0, fidget: 1.1,
    rest: { L: 'back', R: 'back', walk: false, both: true }, idle: { kind: 'sway', every: 0.8, amp: 0.8 },
    listen: { delay: 0.14, headDur: 0.4, headW: 0.85, nod: 1.3, nodP: 0.3 }, talk: 1.2 },
  // 心里有事的认真姑娘：微微前倾、手垂着、看人很快
  earnest: { lean: 0.02, shrug: 0.1, blink: 3.1,
    idle: { kind: 'shift', every: 1, amp: 0.9 }, listen: { delay: 0.16, headDur: 0.42, headW: 0.8, nod: 1, nodP: 0.05 }, talk: 1.05 },
  // 乐呵呵的胖大叔：身子后仰、肚子在前、站得开、手搭在肚子上、动作幅度大
  jolly: { lean: -0.05, hipFwd: 0.02, stance: 1.25, breath: 1.5, blink: 3.6,
    rest: { L: 'belly', R: 'belly', walk: false, both: true }, idle: { kind: 'shift', every: 1, amp: 1.5 },
    listen: { delay: 0.22, headDur: 0.5, headW: 0.75, nod: 1.4, nodP: 0.2 }, talk: 1.3 },
  // 利落：挺直、叉腰、反应最快
  brisk: { bend: -0.03, chestUp: 0.005, stance: 1.1, blink: 3.0, fidget: 0.9,
    rest: { L: 'hip', R: 'hip', walk: false }, idle: { kind: 'shift', every: 0.8, amp: 1 },
    listen: { delay: 0.1, headDur: 0.35, headW: 0.8, nod: 1, nodP: 0 }, talk: 1.25 },
  // 冷静：挺直、几乎不动、抱着胳膊、主要用眼睛看人、很少点头
  cool: { bend: -0.03, chestUp: 0.006, lean: -0.01, shrug: -0.15, blink: 4.4, fidget: 0.5,
    rest: { L: 'foldL', R: 'fold', walk: false, both: true }, idle: { kind: 'still', every: 1.8, amp: 0.6 },
    listen: { delay: 0.35, headDur: 0.6, headW: 0.35, nod: 0.6, nodP: -0.25 }, talk: 0.7 },
  // 吊儿郎当：塌腰驼背、胯往前送、歪着头、两手插兜、东张西望、爱答不理
  slouch: { lean: -0.04, bend: 0.11, hipFwd: 0.03, shrug: -0.2, headRoll: -0.045, stance: 1.2, blink: 3.8, fidget: 1.3,
    rest: { L: 'pocket', R: 'pocket', walk: true }, idle: { kind: 'look', every: 0.9, amp: 1.2 },
    listen: { delay: 0.5, headDur: 0.7, headW: 0.5, nod: 0.7, nodP: -0.2 }, talk: 1 },
  // 小孩：仰着头看大人、站不住、踮脚、反应最快、头跟着转得最多
  child: { chestUp: 0.004, headPitch: -0.05, stance: 1.15, blink: 2.8, breath: 1.3, fidget: 1.8,
    idle: { kind: 'bounce', every: 0.6, amp: 1 }, listen: { delay: 0.08, headDur: 0.3, headW: 0.95, nod: 1.5, nodP: 0.2 }, talk: 1.4 },
};

// 把 "原型名" | { base, ...覆盖 } | undefined 解析成完整的参数表
export function resolvePersona(spec) {
  const one = (s) => (typeof s === 'string' ? PERSONAS[s] || {} : s && typeof s === 'object' ? { ...(PERSONAS[s.base] || {}), ...s } : {});
  const p = one(spec);
  return { ...PLAIN, ...p, rest: { ...PLAIN.rest, ...(p.rest || {}) }, idle: { ...PLAIN.idle, ...(p.idle || {}) }, listen: { ...PLAIN.listen, ...(p.listen || {}) } };
}
export const isPlain = (per) => JSON.stringify(per) === JSON.stringify(resolvePersona(null));
