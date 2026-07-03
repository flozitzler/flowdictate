const {
  app,
  Tray,
  Menu,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  clipboard,
  nativeImage,
  systemPreferences,
  screen,
} = require('electron');
const { exec, execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Store = require('electron-store');

// Binaries live in vendor/bin (dev, populated by setup script) or Resources/bin (packaged).
const IS_MAC = process.platform === 'darwin';
const RESOURCES = app.isPackaged ? process.resourcesPath : __dirname;
const BIN_DIR = app.isPackaged ? path.join(RESOURCES, 'bin') : path.join(__dirname, 'vendor', 'bin');
const DEFAULT_WHISPER_BIN = path.join(BIN_DIR, IS_MAC ? 'whisper-cli' : 'whisper-cli.exe');
const DEFAULT_MODEL = path.join(RESOURCES, 'models', 'ggml-small.bin');
const KEYMON_BIN = path.join(BIN_DIR, 'keymon');

const store = new Store({
  defaults: {
    whisperBin: DEFAULT_WHISPER_BIN,
    modelPath: DEFAULT_MODEL,
    language: 'auto',
    hotkey: 'CommandOrControl+Shift+Space',
    cleanupEnabled: true,
  },
});

let tray = null;
let recorderWin = null;
let overlayWin = null;
let settingsWin = null;
let state = 'idle'; // 'idle' | 'recording' | 'processing'
let overlayHideTimer = null;

// ---------- windows ----------

function createRecorderWindow() {
  recorderWin = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  recorderWin.loadFile('renderer/recorder.html');
}

function createOverlayWindow() {
  overlayWin = new BrowserWindow({
    width: 240,
    height: 52,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.loadFile('overlay/overlay.html');
  positionOverlay();
}

function positionOverlay() {
  const { workArea } = screen.getPrimaryDisplay();
  const [w, h] = overlayWin.getSize();
  overlayWin.setPosition(
    Math.round(workArea.x + (workArea.width - w) / 2),
    Math.round(workArea.y + workArea.height - h - 60)
  );
}

function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  settingsWin = new BrowserWindow({
    width: 440,
    height: 560,
    title: 'FlowDictate Settings',
    resizable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.loadFile('settings/settings.html');
}

// ---------- overlay helpers ----------

function showOverlay(text) {
  if (!overlayWin || overlayWin.isDestroyed()) return;
  clearTimeout(overlayHideTimer);
  positionOverlay();
  overlayWin.webContents.send('overlay-state', text);
  overlayWin.showInactive(); // never steal focus from the target app
}

function flashOverlay(text, ms = 1400) {
  showOverlay(text);
  clearTimeout(overlayHideTimer);
  overlayHideTimer = setTimeout(() => {
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide();
  }, ms);
}

function hideOverlay() {
  clearTimeout(overlayHideTimer);
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide();
}

// ---------- tray ----------

function setTrayStatus(label) {
  if (!tray) return;
  tray.setToolTip(`FlowDictate — ${label}`);
  if (IS_MAC) tray.setTitle(state === 'recording' ? '🔴' : '🎙');
  rebuildTrayMenu(label);
}

function rebuildTrayMenu(label) {
  const menu = Menu.buildFromTemplate([
    { label: `Status: ${label}`, enabled: false },
    { type: 'separator' },
    {
      label: state === 'recording' ? 'Stop Recording' : 'Start Recording',
      enabled: state !== 'processing',
      click: () => toggleRecording(),
    },
    { label: 'Settings…', click: () => openSettingsWindow() },
    { type: 'separator' },
    { label: 'Quit FlowDictate', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

// ---------- recording flow ----------

async function toggleRecording() {
  if (state === 'processing') return; // ignore hotkey while pipeline runs

  if (state === 'idle') {
    const setupError = checkLocalSetup();
    if (setupError) {
      console.error(setupError);
      flashOverlay('Setup incomplete — open Settings', 2200);
      openSettingsWindow();
      return;
    }
    const granted = IS_MAC ? await systemPreferences.askForMediaAccess('microphone') : true;
    if (!granted) {
      flashOverlay('Microphone access denied', 2200);
      return;
    }
    state = 'recording';
    setTrayStatus('Listening…');
    showOverlay('Listening…');
    recorderWin.webContents.send('start-record');
  } else if (state === 'recording') {
    state = 'processing';
    setTrayStatus('Transcribing…');
    showOverlay('Transcribing…');
    recorderWin.webContents.send('stop-record');
  }
}

function resetToIdle(message) {
  state = 'idle';
  setTrayStatus('Idle');
  if (message) flashOverlay(message, 2200);
  else hideOverlay();
}

ipcMain.on('record-error', (_e, err) => {
  console.error('Recorder error:', err);
  resetToIdle('Mic error — check permissions');
});

ipcMain.on('audio-captured', async (_e, audioBytes) => {
  try {
    const transcript = await transcribeLocal(audioBytes);
    if (!transcript || !transcript.trim()) {
      resetToIdle('Heard nothing');
      return;
    }
    let finalText = transcript.trim();
    if (store.get('cleanupEnabled')) {
      finalText = cleanupLocal(finalText);
    }
    showOverlay('Pasting…');
    await pasteText(finalText);
    state = 'idle';
    setTrayStatus('Idle');
    flashOverlay('Pasted ✓');
  } catch (err) {
    console.error('Pipeline error:', err);
    resetToIdle('Error — see console / settings');
  }
});

// ---------- pipeline (fully local) ----------

function checkLocalSetup() {
  const bin = store.get('whisperBin');
  const model = store.get('modelPath');
  if (!fs.existsSync(bin)) return `whisper-cli not found at ${bin}`;
  if (!fs.existsSync(model)) return `Model not found at ${model}`;
  return null;
}

function transcribeLocal(wavBytes) {
  const bin = store.get('whisperBin');
  const model = store.get('modelPath');
  const language = (store.get('language') || 'auto').trim() || 'auto';
  const wavPath = path.join(os.tmpdir(), `flowdictate-${Date.now()}.wav`);
  fs.writeFileSync(wavPath, Buffer.from(wavBytes));

  return new Promise((resolve, reject) => {
    execFile(
      bin,
      ['-m', model, '-f', wavPath, '-l', language, '-nt', '--no-prints'],
      { timeout: 120000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        fs.unlink(wavPath, () => {});
        if (err) reject(new Error(`whisper-cli failed: ${stderr || err.message}`));
        else resolve(stdout.trim());
      }
    );
  });
}

// Local cleanup: strip filler words (EN + DE + NL) and tidy whitespace/punctuation.
function cleanupLocal(text) {
  let t = text;
  // whisper sometimes emits bracketed noise annotations
  t = t.replace(/\[[^\]]*\]|\([^)]*\)/g, (m) =>
    /music|noise|applause|laugh|blank|inaudible/i.test(m) ? '' : m
  );
  const fillers = /(?:^|\s)(?:um+|uh+|uhm|erm|eh+m?|hmm+|äh+|ähm+|öhm+|mhm)(?=[\s,.!?]|$)/gi;
  t = t.replace(fillers, '');
  t = t.replace(/\s+([,.!?;:])/g, '$1'); // no space before punctuation
  t = t.replace(/([,.!?;:]){2,}/g, '$1'); // collapse doubled punctuation
  t = t.replace(/\s{2,}/g, ' ').trim();
  if (t && /[a-zäöü]/.test(t[0])) t = t[0].toUpperCase() + t.slice(1);
  return t;
}

function pasteText(text) {
  clipboard.writeText(text);
  const cmd = IS_MAC
    ? `osascript -e 'tell application "System Events" to keystroke "v" using command down'`
    : `powershell -NoProfile -Command "$w = New-Object -ComObject wscript.shell; $w.SendKeys('^v')"`;
  return new Promise((resolve, reject) => {
    exec(cmd, (err, _stdout, stderr) => {
      if (err) {
        const hint = IS_MAC ? 'grant Accessibility permission?' : 'SendKeys failed';
        reject(new Error(`paste failed (${hint}): ${stderr || err.message}`));
      } else resolve();
    });
  });
}

// ---------- settings IPC ----------

ipcMain.handle('get-settings', () => store.store);

ipcMain.handle('save-settings', (_e, settings) => {
  const oldHotkey = store.get('hotkey');
  store.set(settings);
  if (settings.hotkey && settings.hotkey !== oldHotkey) {
    registerHotkey();
  }
  return { ok: true, hotkey: store.get('hotkey'), setupError: checkLocalSetup() };
});

// ---------- key monitor (native helper) ----------
// Option+Command together toggles recording. Bare modifier combos can't be
// globalShortcuts, so a tiny compiled helper (vendor/keymon) watches them.

let keymonProc = null;
let keymonRestarts = 0;

function startKeymon() {
  if (!IS_MAC) return; // Windows/Linux: Ctrl+Shift+Space via globalShortcut
  const bin = KEYMON_BIN;
  if (!fs.existsSync(bin)) {
    console.warn('keymon helper missing — ⌥⌘ disabled, hotkey still works');
    return;
  }
  keymonProc = spawn(bin);
  keymonProc.stdout.setEncoding('utf8');
  keymonProc.stdout.on('data', (chunk) => {
    for (const line of chunk.split('\n')) {
      const msg = line.trim();
      if (msg === 'toggle') toggleRecording();
      if (msg === 'no-ax') {
        console.warn('keymon: Accessibility permission missing — retrying in 15s');
        flashOverlay('Grant Accessibility for ⌥⌘ keys', 3000);
      }
    }
  });
  keymonProc.on('exit', (code) => {
    keymonProc = null;
    if (code === 2) {
      setTimeout(startKeymon, 15000); // waiting for Accessibility grant
    } else if (code !== 0 && keymonRestarts < 3) {
      keymonRestarts++;
      setTimeout(startKeymon, 1000);
    }
  });
}

// ---------- hotkey ----------

function registerHotkey() {
  globalShortcut.unregisterAll();
  const accelerator = store.get('hotkey') || 'CommandOrControl+Shift+Space';
  const ok = globalShortcut.register(accelerator, toggleRecording);
  if (!ok) {
    console.error(`Failed to register hotkey "${accelerator}", falling back to default`);
    store.set('hotkey', 'CommandOrControl+Shift+Space');
    globalShortcut.register('CommandOrControl+Shift+Space', toggleRecording);
  }
}

// ---------- app lifecycle ----------

app.whenReady().then(() => {
  if (app.dock) app.dock.hide();

  if (IS_MAC) {
    tray = new Tray(nativeImage.createEmpty());
  } else {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
  }
  setTrayStatus('Idle');

  createRecorderWindow();
  createOverlayWindow();
  registerHotkey();
  startKeymon();

  const setupError = checkLocalSetup();
  if (setupError) {
    console.error(setupError);
    openSettingsWindow();
  }
});

app.on('window-all-closed', () => {
  // Menu-bar app: keep running with no windows.
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (keymonProc) keymonProc.kill();
});
