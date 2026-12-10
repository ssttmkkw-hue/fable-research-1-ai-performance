# 布景设计师任务说明（通用部分）

你在为一个浏览器里的「AI 戏剧」项目设计一个新布景。项目路径 /home/user/fable-research-1-ai-performance（git 仓库；**不要 commit/push**）。
演员是 2.5D 纸艺木偶（三维骨架摆姿 → Canvas 2D 分层纸片渲染），整场演出是时间 t 的纯函数。剧本是语义 JSON（shows/*.json），由 director/compile.js 编译；布景提供站位标记、可坐位置、台面、灯光、舞台提示（cue）。

## 先读懂
- `sets/platform.js`（现有唯一布景「冬夜小站」，是你的范本：导出对象的全部字段你都要提供同等物）
- `engine/render.js`（布景接口怎么被调用：lighting / drawFar / drawMid? / pieces / drawFront / dof / vignette；远景层会被做景深模糊；演员逐个按灯光合成；`P(world)` 把世界坐标 [x,y,z] 投影为 [sx, sy, scale]）
- `engine/play.js`（env：`env.cue(name)` 返回距该提示已过去的秒数（未触发为 -1）、`env.lightK`（剧本可用 {"light":0..1,"dur":秒} 调整，默认 1）、`env.W/H`）
- `shows/two-tickets.json`（剧本怎么引用标记/座位/提示）、`director/compile.js` 里 `C.target / C.seat / C.surface / C.clampPos` 等对布景字段的用法
- 坐标：x 向右，y 向上，z 朝向观众（z 越大越靠前）；演员可活动区域约 x∈[-3.4,3.2]、z∈[-1.7,1.0]，单位米，成人约 1.6–1.75 m 高。镜头由导演系统按演员位置自动取景（全景宽约 5–6 m，近景宽约 1.5 m），所以布景在全景和近景（近景时背景被虚化放大）下都要好看、有层次。

## 布景对象必须提供
`id, name, desc`（desc 用中文一两句话，会给写剧本的模型看）、`cold`（是否呼白气）、`ground`、`groundColor`、`bounds`、`marks`（至少：center, left, right, far_left, far_right, off_left, off_right, front, back，加上本布景特有的）、`seats`（{名字:{spots:{标记名:[x,z]},face:朝向弧度(0=面向观众),h:座高,depth}}）、`surfaces`（可放东西的台面 {名字:{y:高度,pos:[x,z]}}，必须含 ground）、`looks`（演员可以"看向"的景物三维点，如 window/door/clock/sky）、`cues`（{名字:中文说明}，可为空对象）、`dof, vignette, wide`（全景默认取景 {x,y,w}）、`obstacles`（演员走位要绕开的矩形 {x0,x1,z0,z1}）、`lighting(t,env)`、`drawFar`、`pieces`（需要和演员按 z 互相遮挡的物件：桌椅沙发灯柱等，每件给出 z）、可选 `drawMid`、`drawFront`（前景/雨雪/光晕/雾）。
在 `marks`、`seats`、`surfaces`、`looks`、`cues` 的键名上严格使用下面「本布景要求」里列出的名字（剧本会引用），可以再多加。

## 质量要求（最重要）
- 这是给人看的短剧的舞台，目标是「截图单拿出来也好看」：明确的主光动机（灯/窗/屏幕）、冷暖对比、前中后景层次、适度的大气感（雾/雨/尘/光晕），色彩克制统一；与现有「冬夜小站」是同一世界观的剪纸/绘本风格，但气氛明显不同。
- 演员（尤其是脸）必须在主要表演区清晰可读：不要让背景在演员头部高度出现和肤色/衣服混淆的高对比杂物；主要表演区背后尽量是较暗或较纯的色块。
- 灯光：`lighting()` 返回 {amb:[高光,中间,暗部三色], ambA:[..], keys:[{pos,color,rim,radius,strength}], fill:{color,alpha,dir}, shadow:{color,alpha}}，照范本写；key 光位置要和画面里看得见的光源一致。支持 `env.lightK`；若本布景要求里有灯光类 cue，要让画面和 lighting 同时变化。
- 所有动画（雨、雪、闪烁、窗帘、时钟等）必须是 t 的纯函数（用 engine/math.js 的 hash/fbm1 等），不能用 Math.random / Date。
- 性能：整帧 1280×720 在软件渲染的无头 Chromium 里渲染时间尽量 < 60 ms（范本布景约 25–40 ms）；避免每帧上千次 shadowBlur / 大面积 filter。用 `performance.now()` 在页面里量一下 `window.renderAt` 的耗时并报告。

## 怎么看效果（必须亲眼看图并迭代至少 3 轮）
- Playwright + Chromium 已预装（ESM 脚本里：`import { createRequire } from 'module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');`，不要 npm install playwright）。
- 在 `sets/index.js` 里加一行注册你的布景（只加你那一行 import 和一个键；别人可能同时在加别的布景，所以用 Edit 精确插入、改之前重读文件）。
- 写一个测试剧本 `shows/_settest-<你的布景id>.json`（用现有角色 xiaoman、laozhou；让两人走遍主要标记、坐下、把道具放到台面上、触发每个 cue、调一次 light、并用 shot 指定 wide / two / medium / close 各种景别），然后用 `node tools/compile.mjs shows/_settest-xxx.json -v` 检查编译无错，用 `node tools/capture.mjs sheet _settest-xxx <out.jpg> every:2 5` 之类出联络表（看 tools/capture.mjs 的参数；输出放 /tmp/claude-0/s/144916958495/scratchpad/sets/<id>/），再用 Read 工具看图。也看全分辨率单帧（index.html?show=_settest-xxx&t=12&noui=1 截图）。
- 像苛刻的美术指导一样自评：构图是否平衡、主光是否可信、近景背景是否好看、演员是否被家具挡住、坐下时人和椅子是否对齐（座高、深度）、放在台面上的道具是否真的落在台面上、演员走位是否穿过家具（用 obstacles 解决）、cue 是否明显且时间合理。每轮记录「看到什么问题 → 改了什么」。

## 不要做
不要改 engine/、director/、main.js、index.html、tools/capture.mjs、shows/two-tickets.json、其他人的布景文件。如果你发现引擎确实缺一个你必须要的能力，在报告里写清楚（不要自己改）。测试剧本留着（以 `_settest-` 开头）。

## 交付
`sets/<id>.js`、测试剧本、把 3–4 张代表帧（全景/双人/近景/cue 触发后）存到 `docs/media/sets/<id>/`（JPG，每张 < 300 KB）。最后报告：标记/座位/台面/looks/cues 的完整清单（名字+坐标+一句说明）、每轮迭代发现并修掉的问题、仍存在的缺陷、实测帧耗时。诚实，不要夸大。
