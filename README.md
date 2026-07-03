# FlowDictate 🎙

**Local, private dictation for macOS & Windows.** Press a hotkey, speak, press again — your speech is transcribed **on your machine** by [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and pasted at your cursor in whatever app has focus.

- 🔒 **100% local** — audio never leaves your computer, no API key, no cloud, works offline
- 🌍 **Multilingual** — auto-detects the spoken language (German, Dutch, English, and 90+ more) and writes in that language, never translates
- 🧹 **Cleanup** — strips filler words (um, äh, ehm), fixes punctuation
- ⚡ **Fast** — Metal-accelerated on Apple Silicon, transcribes a sentence in well under a second

## Quick start

Requirements: [Node.js](https://nodejs.org) 18+ and git.

### macOS (Apple Silicon or Intel)

```bash
git clone https://github.com/flozitzler/flowdictate
cd flowdictate
./setup-mac.sh        # builds whisper.cpp + downloads the model (needs cmake: brew install cmake)
npm install
npm start
```

### Windows (x64)

```powershell
git clone https://github.com/flozitzler/flowdictate
cd flowdictate
powershell -ExecutionPolicy Bypass -File setup-windows.ps1   # downloads whisper binaries + model
npm install
npm start
```

## Usage

| | macOS | Windows |
|---|---|---|
| Start / stop recording | **⌥⌘** (Option+Command) or ⌘⇧Space | **Ctrl+Shift+Space** |

1. Focus any text field (mail, chat, browser, IDE…).
2. Press the hotkey — a "Listening…" pill appears at the bottom of the screen.
3. Speak in any language.
4. Press the hotkey again — the transcribed, cleaned-up text is pasted at your cursor.

A 🎙 icon in the menu bar / system tray gives you Settings (model, language, hotkey, cleanup) and manual start/stop.

## Permissions

**macOS** prompts on first use:
- *Microphone* — for recording.
- *Accessibility* (System Settings → Privacy & Security → Accessibility → enable *Electron*) — for the simulated ⌘V paste and the ⌥⌘ hotkey. Restart the app after granting.

**Windows**: no special permissions needed.

## Better accuracy

The default model is `ggml-small` (fast, good). For the best quality download `ggml-medium` (~1.5 GB) and point "Model file" at it in Settings:

```bash
curl -L -o models/ggml-medium.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin
```

## How it works

- A hidden Electron renderer captures mic audio as 16 kHz mono WAV — exactly whisper.cpp's input format, no ffmpeg.
- The main process runs `whisper-cli` locally (`-l auto`: detect language, transcribe in that language — translation is never enabled).
- A regex pass strips filler words (EN/DE/NL) and tidies punctuation.
- The text is placed on the clipboard and pasted via a simulated paste keystroke (`osascript` on macOS, PowerShell `SendKeys` on Windows).
- On macOS a tiny compiled helper (`vendor/keymon.m`, CGEventTap) watches for the bare-modifier ⌥⌘ combo, which Electron's globalShortcut API can't register.

## Package as an installer

```bash
npm run build        # macOS: dist/FlowDictate-*.dmg
npx electron-builder --win   # Windows (on a Windows machine): dist/FlowDictate-*.exe
```

## License

MIT
