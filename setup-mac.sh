#!/bin/bash
# FlowDictate setup (macOS, Apple Silicon or Intel) — builds whisper.cpp and downloads the model.
set -e
cd "$(dirname "$0")"

if ! command -v cmake >/dev/null; then
  echo "cmake not found. Install it with:  brew install cmake   (or: pip3 install --user cmake)"
  exit 1
fi

mkdir -p vendor/bin models

if [ ! -f vendor/bin/whisper-cli ]; then
  echo "→ Building whisper.cpp (one-time, ~2 min)…"
  [ -d vendor/whisper.cpp ] || git clone --depth 1 https://github.com/ggml-org/whisper.cpp vendor/whisper.cpp
  cmake -S vendor/whisper.cpp -B vendor/whisper.cpp/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF
  cmake --build vendor/whisper.cpp/build --config Release -j "$(sysctl -n hw.ncpu)"
  cp vendor/whisper.cpp/build/bin/whisper-cli vendor/bin/
fi

if [ ! -f vendor/bin/keymon ]; then
  echo "→ Building keymon (⌥⌘ hotkey helper)…"
  clang -framework Cocoa -framework ApplicationServices -fobjc-arc vendor/keymon.m -o vendor/bin/keymon
fi

if [ ! -f models/ggml-small.bin ]; then
  echo "→ Downloading whisper model (ggml-small, ~465 MB)…"
  curl -L -o models/ggml-small.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin
fi

echo ""
echo "✓ Setup complete. Run:  npm install && npm start"
