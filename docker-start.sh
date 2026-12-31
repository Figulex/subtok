#!/bin/sh
# The programs come with the image. The models and your songs live in /data.
set -e
mkdir -p /data/engine /data/videos
for p in whisper onnx ffmpeg; do rm -rf "/data/engine/$p"; ln -s "/opt/subtok/engine/$p" "/data/engine/$p"; done
exec subtok
