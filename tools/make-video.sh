#!/bin/sh
# デモを MP4 に書き出す（60秒ずつ描画して途中から再開可能 → 音声を合成 → 1本に結合 → 共有用に1分ずつのパートにも分割）
# 使い方: sh tools/make-video.sh <オフライン版HTML> <出力フォルダ> [画質=video] [fps=24]
# 環境変数 MAX_NEW=n で、1回の実行で新しく書き出す区間を n 個までにできる（実行時間に上限がある環境向け。続きは同じコマンドの再実行で）
set -e
HTML=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); OUT=$2; Q=${3:-video}; FPS=${4:-24}
NAME=$(basename "$HTML" .html); NAME=${NAME%-offline}
TOOL=$(cd "$(dirname "$0")" && pwd)/render-video.mjs; FF=${FFMPEG:-ffmpeg}
W=$OUT/work-$NAME; mkdir -p "$W"
T_END=$(PRINT_T_END=1 node "$TOOL" "$HTML" "$W/x.mp4" "$FPS" "$Q" | tail -1)
SEGS=$(( (T_END + 59) / 60 )); : > "$W/list.txt"
i=0; NEW=0
while [ $i -lt $SEGS ]; do
  S=$((i * 60)); E=$((S + 60)); [ $E -gt $T_END ] && E=$T_END
  SEG=$(printf "%s/seg%02d.mp4" "$W" $i)
  if [ ! -f "$SEG.ok" ] && [ -n "$MAX_NEW" ] && [ $NEW -ge $MAX_NEW ]; then echo "$NAME: ここで一旦終了（$S 秒から再開できます）"; exit 0; fi
  if [ ! -f "$SEG.ok" ]; then NEW=$((NEW + 1)); node "$TOOL" "$HTML" "$SEG" "$FPS" "$Q" $S $E > "$SEG.log" 2>&1 && touch "$SEG.ok"; echo "$NAME: $E/$T_END 秒まで完了"; fi
  echo "file '$(basename "$SEG")'" >> "$W/list.txt"; i=$((i + 1))
done
[ -f "$W/audio.wav" ] || AUDIO_ONLY=1 node "$TOOL" "$HTML" "$W/audio.wav" "$FPS" "$Q" > "$W/audio.log" 2>&1
"$FF" -y -loglevel error -f concat -safe 0 -i "$W/list.txt" -i "$W/audio.wav" -map 0:v -map 1:a -c:v copy -af "volume=10dB,alimiter=limit=0.95" -c:a aac -b:a 128k -shortest -movflags +faststart "$OUT/$NAME.mp4"
# 共有用の1分パート（最後が15秒未満になる場合は直前のパートにまとめる）
TIMES=""; c=60; while [ $c -lt $((T_END - 15)) ]; do TIMES="$TIMES${TIMES:+,}$c"; c=$((c + 60)); done
if [ -n "$TIMES" ]; then "$FF" -y -loglevel error -i "$OUT/$NAME.mp4" -map 0 -c copy -f segment -segment_times "$TIMES" -reset_timestamps 1 -segment_format_options movflags=+faststart "$OUT/${NAME}_part%02d.mp4"; fi
ls -la "$OUT"
