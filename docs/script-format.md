# 演出脚本格式（给人看，也直接作为写剧本模型的提示词）

一份演出脚本是一个 JSON 文件（`shows/<id>.json`）。**你只写语义：谁、对谁、做什么、带着什么情绪、大概什么时候。**
时间（每个动作多长、几时开始）、空间（走到哪、够不够得着、会不会撞到家具）、连续性（道具在谁手里、人是坐是站）、
没写出来的表演（听的人看着说的人、点头、重心转移、眨眼、呼吸）、镜头（景别、取景、推拉）都由导演编译器负责。

可用的布景、站位标记、角色造型、道具、手势、情绪清单见 [`catalog.md`](catalog.md)（由代码自动导出，以它为准）。

## 1. 骨架

```jsonc
{
  "title": "两张票",                 // 片名（开场浮现）
  "subtitle": "雾溪站 · 冬夜",        // 可选，片名下的小字
  "logline": "一句话故事",           // 可选，不上屏
  "set": "platform_night",           // 布景 id
  "light": 1,                        // 可选：灯光初值 0..1（各布景含义见目录，例如客厅 0=关灯）
  "cast": [ /* 演员与开场状态 */ ],
  "props": [ /* 道具与开场归属 */ ],
  "beats": [ /* 一拍一拍的戏 */ ],
  "tail": 2                          // 可选：最后一拍结束后再停几秒才淡出
}
```

### cast —— 演员

```jsonc
{ "id": "xiaoman",          // 剧本里引用的名字（英文小写）
  "look": "xiaoman",        // 造型（见目录）。同一造型可用不同 id/name 出演不同角色
  "name": "小满",            // 可选：中文名
  "at": "bench",            // 开场位置：站位标记名 / [x, z] / "off_left"、"off_right"（在画外，等 enter）
  "sit": true,              // 可选：开场坐着（at 必须是座位点）
  "facing": "left",         // 可选：朝向。"front"|"left"|"right"|"back"|"left_front"|"right_front"|另一个演员 id|标记名|角度（度，0=面向观众，正=朝右）
  "mood": { "guilty": 0.6, "tense": 0.4 },   // 可选：开场情绪（可混合，0..1）
  "attention": "far_left",  // 可选：开场在看什么（写法同 look 的 at）
  "pose": "hands_behind"    // 可选：开场保持的手势（如 hands_behind / cross_arms / hands_in_pockets）,
  "persona": "shy"          // 可选：换一种个性（见目录"个性 persona"）；不写用造型自带的。只影响怎么站、手放哪、多快有反应，不改时间线
}
```

### props —— 道具

```jsonc
{ "id": "envelope", "type": "envelope", "holder": "laozhou", "hand": "R", "hidden": "behind" }  // 拿在手里并背在身后
{ "id": "ticket2",  "type": "ticket",   "holder": "xiaoman", "in": "pocket" }                    // 揣在口袋里（看不见，直到 take_out）
{ "id": "suitcase", "type": "suitcase", "at": [1.62, -0.3] }                                     // 放在地上某处（也可写标记名）
{ "id": "cake",     "type": "cake",     "on": "table" }                                          // 放在某个台面上
{ "id": "photo",    "type": "photo",    "in": "casket" }                                         // 装在另一件道具（容器）里
{ "id": "umb",      "type": "umbrella", "holder": "ashu", "state": { "open": 1 } }               // 带初始状态（撑开的伞）
{ "id": "flower",   "type": "flower",   "holder": "dou", "state": { "wilt": 1 } }                 // 蔫了的花（道具有哪些状态见目录"道具"）
```

道具永远只在一个地方：某人的某只手 / 某人的口袋 / 世界里某个位置 / 某个容器里。编译器跟踪它，
所以"手里没有的东西不能递"、"两只手都占着就不能再拿"这类错误会被报出来。

## 2. beats —— 戏是一拍一拍的

```jsonc
{ "id": "confess",
  "note": "沉默。他叹了口气，把信封递过去",   // 这一拍在演什么（给人看，也给配乐做依据）
  "shot": "close:laozhou",                    // 可选：这一拍开始时的镜头；不写则自动选
  "gap": 0.5,                                 // 可选：这一拍开始前额外的停顿（秒）
  "hold": 0.9,                                // 可选：这一拍结束后的停顿（默认 0.35）
  "do": [ /* 动作列表 */ ] }
```

一拍 = 一个戏剧节拍（一次进场、一句试探、一次发现、一次沉默……）。60–120 秒的短剧通常 10–16 拍。

### 时间规则（重要）

`do` 里的动作**默认一个接一个**发生，但每个演员的身体分成几个互不干扰的通道：
`loco` 走位、`hands` 手、`gaze` 视线、`emo` 情绪、`voice` 说话。不占同一通道的事可以同时做。

- 不写任何时间字段：接在**上一条**动作之后（对话有自然的抢话/停顿：别人说完你接话会留约 0.2 秒；反应类动作会略早）。
- `"sync": "with"`：和上一条动作**同时开始**（"他递出信封的**同时**她看向信封"）。
- `"sync": "mid"`：在上一条动作进行到一半时开始。
- `"delay": 0.5`：在以上基础上再晚 0.5 秒（可以是负数：抢在前一条结束前）。
- `"t": 2.0`：直接指定从这一拍开始后的第几秒（尽量少用）。
- `look` / `feel` / `avoid` / `turn` / `drop` / `release` 不"阻塞"：它们发起后，下一条动作马上可以开始。
  所以紧跟在它们后面的 `{"wait": 1.5}` 是从它们**开始**时起算的；想让人"看完再停一会儿"，把 wait 写长一点。
- 没有 `who` 的条目是舞台指令：`{"wait": 1.2}` 所有人停顿（沉默是表演的一部分）、`{"cue": "train"}` 触发布景提示、
  `{"shot": "two:push"}` 在这一刻切镜头、`{"light": 1, "dur": 0.15}` 调灯、`{"prop_state": "flower", "set": {"wilt": 0.2}, "dur": 2}` 让道具自身的状态在 dur 秒内渐变（不占时间；比如花又精神了一点）、`{"sfx": "whistle"}` 音效（可加 `who` 表示声音从谁那儿来；脚步、放下、递接、开伞、布景提示自带声音，一般不用写）、`{"music": "warm"}` 配乐标记（配乐按每一拍的 note 和情绪自动生成，这只是额外提示）。

## 3. 动作（`"act"`）

每个动作都是 `{ "who": 演员id, "act": 动作名, ...参数 }`。

### 视线与情绪（表演的核心，尽量多写）

| act | 参数 | 说明 |
|---|---|---|
| `look` | `at`: 演员id / `演员id.handR`·`.handL`·`.feet`·`.chest` / 道具id / 布景 looks 名 / 标记名 / `"down"` `"up"` `"left"` `"right"` `"far"` `"away"` `"audience"` `"hands"`；`manner`: `normal`·`glance`（瞥一眼就回来）·`sneak`（只动眼睛偷看）·`slow`·`quick`·`stare`；`turn`: true 时连身体一起转；`hold`: glance 停留的秒数 | 眼睛先到，头随后，必要时身体跟。之后一直看着，直到下一次 look/avoid。看自己手里的东西写 `"hands"` 或那件道具的 id 都可以 |
| `avoid` | `from`: 演员id | 躲开对方的目光（看地面、偏开头） |
| `feel` | `emo`: `{ "guilty": 1, "resigned": 0.5 }` 或 `"sad"`；`level`；`speed`: `slow`·`quick` | 情绪改变脸**和**身体姿态（肩、背、头）；是渐变的，会一直保持到下一次 feel |
| `say` | `text`；`to`: 对谁说；`tone`: `normal`·`soft`·`whisper`·`loud`·`shout`·`hesitant`·`shaky`·`quick`·`cold`；`emo`: 说这句时顺带换的情绪 | 台词要短、口语。`……` 和标点会变成停顿。对方会自动看着说话的人并在句读处给小反应 |

### 走位

| act | 参数 | 说明 |
|---|---|---|
| `enter` | `to`: 标记 / `[x,z]` / `"near:演员id"` / `"left_of:id"` `"right_of:id"` `"behind:id"`；`pace`；`facing` | 从画外走进来（cast 的 at 须是 off_left/off_right） |
| `walk` | 同上 | `pace`: `slow`·`normal`·`brisk`·`run`·`hesitant`（走到一半犹豫一下）·`sneak`·`heavy`·`light`·`old` |
| `step` | `dir`: `toward`·`away`·`left`·`right`·`back`；`of`: 相对谁；`dist`: 米（默认 0.3）；`pace` | 小步的靠近/后退——关系变化最常用的写法 |
| `turn` | `to`: 演员id / `"left"` `"right"` `"front"` `"back"` / `"away"`（配 `from`: 背对某人） | 转身 |
| `sit` / `stand` | `on`: 座位名或座位点 | |
| `exit` | `to`: `"off_left"`·`"off_right"` 或布景的门洞名（如 `"train_door"`：走进去并淡出）；`pace` | 门洞只有一人宽：两个人先后 `exit` 同一个门，后一个会自动等前一个先进。车/门要先用 `cue` 叫来并等它停稳（它会一直等到你触发离开的 cue） |

### 手与道具

| act | 参数 | 说明 |
|---|---|---|
| `take_out` | `prop`；`hesitate`: 秒（手已经伸进口袋、停住这么久才掏出来——悬念用）；`high` | 从自己口袋掏出，或从容器（盒子等）里取出 |
| `pocket` / `hide` | `prop`；hide 的 `where`: `"behind"` | 揣进口袋 / 藏到身后 |
| `show` | `prop` | 举起来给对方看（保持举着，直到下一个用这只手的动作） |
| `inspect` | `prop`；`dur`；`both`: false 只用一只手（默认双手捧着） | 拿到眼前细看/读。藏在身后的东西会先拿到身前 |
| `offer` | `prop`；`to`；`manner`: `slow`·`quick` | 递出去并**保持**，等对方来拿 |
| `take` | `prop`；`hesitate`: 手伸到一半停住的秒数；`manner`: `slow`·`snatch` | 从对方手里/递出的手上/桌上/地上拿。够不着会自动上前。对方没递、你直接 `snatch` = 抢；对方再 `take` 回去 = 拉扯 |
| `give` | `prop`；`to` | 递+对方接，一步到位 |
| `put_down` | `prop`；`on`: 台面名（默认地上）；`toward`: 演员id（放在台面上靠近那个人的一侧） | 矮的台面会自动弯腰 |
| `pick_up` | `prop` | 走过去拿起（大件如行李箱会拎着） |
| `open` / `close` | `prop` | 信封、伞、木盒；放在台面上的盒子可以直接伸手打开 |
| `hold_over` | `prop`；`who2` | 把伞举到对方头顶 |
| `drop` | `prop` | 失手掉落 |
| `touch` | `who2`；`part`: `shoulder`·`arm`·`sleeve`·`hand`·`head`；`hold`: 秒；`keep`: true 一直不放 | 拍肩、拉袖子、牵手。够不着会自动上前；`keep` 时手会一直跟着对方，但两人走开超过一臂就该先 `release` |
| `release` | | 松开 touch/hug |
| `hug` | `who2`；`hold` | |
| `gesture` | `name`（见目录）；`hold`；`amount`；`times`（点头、摇头、鞠躬等可重复的次数）；`hand`: `L`·`R`；部分手势有 `at` | 见下。单手手势自动用空着的那只手；两只手都占着时会被跳过 |

常用手势：点头 `nod`、摇头 `shake`、歪头 `tilt`、叹气 `sigh`、耸肩 `shrug`、挠头 `scratch_head`、搓手 `rub_hands`、
哈气暖手 `breathe_on_hands`、探身看 `peek`（配 `at`）、指 `point`（配 `at`）、指自己 `point_self`、捂嘴 `cover_mouth`、抹泪 `wipe_eye`、
吓一跳 `startle`、僵住 `freeze`、发抖 `tremble`/`shiver`、抱臂 `cross_arms`、叉腰 `hands_on_hips`、背手 `hands_behind`、
垂头 `hang_head`、挺直 `straighten`、泄气 `slump`、笑 `laugh`/`chuckle`、鼓掌 `clap`、跳 `jump`、跺脚 `stomp`、招手 `wave`/`beckon`、
"停" `stop_hand`、"给我" `demand`、侧耳听 `listen`、打喷嚏 `sneeze`、蹲下躲藏 `duck`（`depth`: 0.4 露出头、0.7 整个人缩到沙发/桌子后面；保持到 `rise` 或 `pop_up`）、蹲着时探出半个头看一眼 `peek_over`、
把手里的东西抱紧在胸前 `clutch`（`hold` 秒，或 `keep`: true）、举起手里的东西 `raise`（保持到 `lower`）、抡下 `swing`、把东西顶在头上 `cover_head`（保持到 `lower`）。
保持类手势（cross_arms、hands_behind、hands_in_pockets、hands_on_hips、raise、cover_head）用 `relax` 或 `lower` 结束。

## 4. 镜头（`shot`）

`"wide"` 全景 · `"full"` 全身 · `"two"` 双人 · `"medium:演员id"` 中景 · `"close:演员id"` 近景 · `"insert:道具id"` 道具特写 · `"low"` 低机位，
可加 `:push`（缓推）`:pull`（缓拉）`:follow`（跟拍）`:static`。不写就由导演自动选（进出场用全景、递接/触碰用双人、强情绪用近景……）。
建议只在关键拍指定：开场建立环境用 wide；重要的"发现"给发现者 close；道具第一次重要亮相给 insert；沉默的一拍给承受者 close:push。

## 5. 写出"值得看"的戏的规则

1. **先写行为，再写台词。** 每一拍先问：不开声音、不看字幕，观众能不能从动作看懂发生了什么？台词总量要少（60–120 秒通常 8–14 句，每句不超过 12 个字）。
2. **不说话的人也在演。** 给听的人写 `look` / `feel` / `step` / 小手势。自动倾听只是保底。
3. **情绪要变，而且要渐变。** 每个角色全剧至少 4–6 次 `feel`，混合情绪（`{"hurt":0.6,"warm":0.3}`）比单一情绪好。
4. **用视线讲故事。** 偷看（`sneak`）、躲开（`avoid`）、瞥一眼（`glance`）、盯住（`stare`）、看向远处、看手里的东西——"谁在看哪里"比台词更能说明关系。
5. **道具要有来龙去脉。** 重要道具先"埋"（让观众先看到它），再"用"。递交要有犹豫或抢夺，不要一递就接。
6. **允许沉默。** 用 `{"wait": 1.2}` 和 `hold`。转折前后各留一口气。
7. **距离就是关系。** 用 `step toward/away`、`turn away`、`touch` 表达靠近与疏远；不要让两个人从头到尾站在原地。
8. **不要重复通用动作。** 同一个手势全剧不超过两次；不要连续点头、不停挥手。
9. **结构：** 起因 → 冲突/隐瞒 → 被行为（而不是台词）揭穿 → 沉默与情绪变化 → 明确的反转 → 一个用画面收束的结尾。

## 5.5 导演会替你做的事（不用写，也别对着干）

- **绕行**：走位会自动绕开家具和别的演员；隔着家具去碰/递东西时，会自动绕到对方身边。
- **不挡人**：不会让一个人停在另一个人的正前方或正后方（观众看会叠在一起）；肩并肩至少隔 0.68 米。
  想要"躲在某人/某物后面"，用 `"behind:演员id"` 或布景里的专用标记（如 `behind_sofa`）。
- **借位**：演员的脸不会完全背对观众；注视目标在身后时会侧身回头。**所以不要把人安排在"看的东西在自己正后方"的位置**
  （例如站在茶几和观众之间去看茶几上的东西）——站到它的侧面。
- **倾听**：对方说话时会自动看过去、在句读处给小反应。你写的 `look`/`avoid` 优先。
- **镜头**：不写就自动选；人在走动的长段落用 `wide` 或 `two`，不要用 `close`。
- **举着的东西**（撑开的伞）递交时会保持举着。

## 6. 检查与报错

`node tools/compile.mjs shows/x.json -v` 会打印每拍时间、镜头表、完整时间线，以及：

- **errors**（脚本无法演出：未知演员/动作/道具/布景、缺少必填字段……）——带位置，例如 `beats[3](notice).do[4] 引用了不存在的道具 "tiket"`；
- **warnings**（能演但有问题：手里没有这件东西、没有空手、够不着、注视目标无法解析……）；
- **notes**（编译器替你做的补救：坐着够不着所以自动起身上前……）。

把 errors/warnings 原样喂回给写剧本的模型，它就能自己改。`tools/generate.mjs` 实现了这个循环。
