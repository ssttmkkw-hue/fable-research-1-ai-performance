#!/usr/bin/env bash
# 把一场演出的声音合进导出的视频：
#   tools/mux.sh <video.mp4> <showId | 某个.m4a> <out.mp4>
# 视频流原样拷贝（不重新编码），音轨用 audio/out/<showId>.m4a（AAC，同样原样拷贝）。
# 声音和画面都从演出时间 0 开始，所以直接对齐即可；两者长度不一致时以较短的为准，并提示相差多少。
# 视频如果不是从演出 0 秒开始录的，用环境变量 AUDIO_OFFSET=<秒> 让声音从该时刻起（例如只录了 30 s 之后的片段）。
set -euo pipefail

if [ $# -ne 3 ]; then
  echo "用法：tools/mux.sh <video.mp4> <showId> <out.mp4>" >&2
  exit 2
fi
VIDEO="$1"; SHOW="$2"; OUT="$3"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "$SHOW" ]; then AUDIO="$SHOW"; else AUDIO="$ROOT/audio/out/$SHOW.m4a"; fi

[ -f "$VIDEO" ] || { echo "找不到视频：$VIDEO" >&2; exit 1; }
[ -f "$AUDIO" ] || { echo "找不到声音：$AUDIO（先运行 node audio/build.mjs $SHOW）" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "缺 ffmpeg" >&2; exit 1; }

dur() { ffprobe -v error -show_entries format=duration -of csv=p=0 "$1"; }
VD="$(dur "$VIDEO")"; AD="$(dur "$AUDIO")"
OFF="${AUDIO_OFFSET:-0}"
awk -v v="$VD" -v a="$AD" -v o="$OFF" 'BEGIN {
  d = v - (a - o);
  printf "视频 %.2f s，声音 %.2f s（起点 %.2f s）\n", v, a, o > "/dev/stderr";
  if (d > 0.5 || d < -0.5) printf "注意：两者相差 %.2f s，成片以较短的为准。时间轴改过的话先重建声音：node audio/build.mjs <showId>\n", d > "/dev/stderr";
}'

mkdir -p "$(dirname "$OUT")"
ffmpeg -hide_banner -loglevel error -y \
  -i "$VIDEO" -ss "$OFF" -i "$AUDIO" \
  -map 0:v:0 -map 1:a:0 -c:v copy -c:a copy \
  -shortest -movflags +faststart "$OUT"
echo "已写出 $OUT（$(dur "$OUT") s）" >&2
