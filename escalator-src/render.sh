#!/bin/bash
cd /home/claude/escalator
npx remotion bundle src/index.ts --out-dir=build >/dev/null 2>&1
mkdir -p chunks
for i in $(seq 0 9); do
  a=$((i*900)); b=$((a+899))
  [ -f chunks/c$i.mp4 ] && continue
  npx remotion render build Escalator chunks/tmp$i.mp4 --frames=$a-$b --gl=swangle --browser-executable=/usr/bin/google-chrome --concurrency=2 --crf=18 --x264-preset=veryfast > chunks/log$i.txt 2>&1 && mv chunks/tmp$i.mp4 chunks/c$i.mp4
done
echo DONE > chunks/ALL_DONE
