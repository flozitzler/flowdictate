const fields = ['whisperBin', 'modelPath', 'language', 'hotkey'];

async function load() {
  const s = await window.api.getSettings();
  for (const f of fields) {
    document.getElementById(f).value = s[f] ?? '';
  }
  document.getElementById('cleanupEnabled').checked = !!s.cleanupEnabled;
}

document.getElementById('save').addEventListener('click', async () => {
  const settings = {};
  for (const f of fields) {
    settings[f] = document.getElementById(f).value.trim();
  }
  settings.cleanupEnabled = document.getElementById('cleanupEnabled').checked;
  if (!settings.hotkey) settings.hotkey = 'CommandOrControl+Shift+Space';

  const result = await window.api.saveSettings(settings);
  const status = document.getElementById('status');
  // Hotkey registration may have fallen back to the default if invalid.
  document.getElementById('hotkey').value = result.hotkey;
  status.textContent = result.setupError ? result.setupError : 'Saved ✓';
  status.style.color = result.setupError ? '#d93025' : '#34a853';
  setTimeout(() => (status.textContent = ''), 1800);
});

load();
