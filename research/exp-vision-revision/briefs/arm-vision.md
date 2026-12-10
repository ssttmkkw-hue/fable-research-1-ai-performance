## 实验条件：看片组（组名 `vision`）

你**可以并且应该看画面**。先看原版，再看你每一轮改完的版本。

- 出联系表（每隔几秒一帧拼成一张图）：
  `node tools/capture.mjs sheet <show> <输出.jpg> <取帧> [列数] [附加参数]`
  - `<show>`：原版用它的 id（如 `gen-flower`）；你的版本用 `exp/<原剧本id>-vision`（对应 `shows/exp/<原剧本id>-vision.json`）
  - `<取帧>`：`every:3`（每 3 秒一帧）、`20-30/12`（20 到 30 秒均匀取 12 帧，用来细看一段动作）、`12.5,13,13.5`（指定时刻）
  - 附加参数 `nosub=1`：不显示字幕（用来检验"关掉字幕能不能看懂"）
  - 例：`node tools/capture.mjs sheet gen-flower /tmp/claude-0/s/144916958495/scratchpad/exp/<原剧本id>-vision/base.jpg every:3 6`
- 图片写到 `/tmp/claude-0/s/144916958495/scratchpad/exp/<原剧本id>-vision/`，用 Read 工具看。
- 每一轮都要：整片看一遍（every:3 左右），再对你怀疑有问题的段落细看连续帧，然后才改。至少有一次用 `nosub=1` 看。
- 记录里的"发现了什么问题"要写明是在哪一秒的画面上看到的。
