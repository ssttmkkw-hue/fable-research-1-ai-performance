#!/usr/bin/env bash
# 声音管线的一次性准备：建 Python 虚拟环境 + 下载语音模型。
#   bash audio/setup.sh            只装必需的（约 600 MB 下载，解压后约 1 GB）
#   bash audio/setup.sh --novoice  只装 numpy/scipy，不下模型（之后只能 --novoice 构建）
#
# 模型和缓存都放在仓库之外：$AUDIO_CACHE（默认见下）。模型不进版本库，生成的 m4a 才进。
# 全部来自 GitHub（k2-fsa/sherpa-onnx 的 release），不需要 huggingface，也不需要任何付费接口。
# 重复运行是安全的：已经有的东西会跳过。
set -euo pipefail

CACHE="${AUDIO_CACHE:-/tmp/claude-0/s/144916958495/scratchpad/audio-work}"
REL="https://github.com/k2-fsa/sherpa-onnx/releases/download"
NOVOICE=0
[ "${1:-}" = "--novoice" ] && NOVOICE=1

command -v ffmpeg >/dev/null || { echo "缺 ffmpeg：混音编码（AAC）、变速（rubberband）、响度复核都要用它" >&2; exit 1; }
command -v node >/dev/null || { echo "缺 node：audio/build.mjs 要用它重新编译演出时间轴" >&2; exit 1; }
PY="${AUDIO_PYTHON_BOOTSTRAP:-python3}"
command -v "$PY" >/dev/null || { echo "缺 python3" >&2; exit 1; }
ffmpeg -hide_banner -filters 2>/dev/null | grep -q rubberband || echo "提示：这个 ffmpeg 没有 rubberband 滤镜，台词变速会退回 atempo（音质略差，功能不受影响）" >&2

mkdir -p "$CACHE/models" "$CACHE/dl"

# ---- 1. Python 环境 ----
if [ ! -x "$CACHE/venv/bin/python" ]; then
  echo "== 建虚拟环境 $CACHE/venv"
  "$PY" -m venv "$CACHE/venv"
fi
if [ "$NOVOICE" = 1 ]; then
  "$CACHE/venv/bin/pip" install -q numpy scipy
else
  "$CACHE/venv/bin/pip" install -q numpy scipy sherpa-onnx
fi
"$CACHE/venv/bin/python" -c "import numpy, scipy; print('numpy', numpy.__version__, 'scipy', scipy.__version__)"

if [ "$NOVOICE" = 1 ]; then
  echo "完成（无语音）。构建：node audio/build.mjs <showId> --novoice"
  exit 0
fi

# ---- 2. 模型 ----
# fetch <release 路径> <解压后的目录名>
fetch() {
  local rel="$1" dir="$2" arc="$CACHE/dl/$(basename "$1")"
  if [ -d "$CACHE/models/$dir" ]; then echo "== 已有 $dir"; return 0; fi
  echo "== 下载 $rel"
  curl -fL --retry 3 --retry-delay 2 -C - -o "$arc" "$REL/$rel"
  echo "== 解压 $dir"
  tar -xjf "$arc" -C "$CACHE/models"
  [ -d "$CACHE/models/$dir" ] || { echo "解压后没有找到 $dir" >&2; exit 1; }
  rm -f "$arc"
}

# 语音合成：Kokoro-82M v1.1-zh（Apache-2.0），103 个音色，其中 zf_*/zm_* 是普通话女/男声
fetch tts-models/kokoro-multi-lang-v1_1.tar.bz2 kokoro-multi-lang-v1_1
# 回听自检用的两个语音识别模型（只用来检查台词念对没有，成品里没有它们的任何输出）
fetch asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2 sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17
fetch asr-models/sherpa-onnx-paraformer-zh-small-2024-03-09.tar.bz2 sherpa-onnx-paraformer-zh-small-2024-03-09

"$CACHE/venv/bin/python" - <<'EOF'
import sherpa_onnx
print('sherpa-onnx', sherpa_onnx.__version__)
EOF

echo
echo "完成。模型在 $CACHE/models"
echo "构建一场：  node audio/build.mjs two-tickets"
echo "构建全部：  node audio/build.mjs --all"
echo "（如果用了别的 AUDIO_CACHE，构建时也要带上同一个环境变量）"
