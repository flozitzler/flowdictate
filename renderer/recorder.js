// Captures mic audio as 16kHz mono PCM and encodes it as WAV —
// exactly the input format whisper.cpp expects, no ffmpeg needed.
let audioContext = null;
let processor = null;
let source = null;
let stream = null;
let pcmChunks = [];
let recording = false;

function encodeWav(float32, sampleRate) {
  const buffer = new ArrayBuffer(44 + float32.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + float32.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, float32.length * 2, true);
  let off = 44;
  for (let i = 0; i < float32.length; i++, off += 2) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

window.api.on('start-record', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioContext = new AudioContext({ sampleRate: 16000 });
    source = audioContext.createMediaStreamSource(stream);
    processor = audioContext.createScriptProcessor(4096, 1, 1);
    pcmChunks = [];
    recording = true;
    processor.onaudioprocess = (e) => {
      if (recording) pcmChunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    };
    source.connect(processor);
    processor.connect(audioContext.destination);
    window.api.send('record-started');
  } catch (err) {
    window.api.send('record-error', String(err));
  }
});

window.api.on('stop-record', async () => {
  try {
    if (!recording) {
      window.api.send('record-error', 'stop-record received but not recording');
      return;
    }
    recording = false;
    const sampleRate = audioContext.sampleRate;
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    await audioContext.close();
    audioContext = processor = source = stream = null;

    const total = pcmChunks.reduce((n, c) => n + c.length, 0);
    const pcm = new Float32Array(total);
    let off = 0;
    for (const c of pcmChunks) { pcm.set(c, off); off += c.length; }
    pcmChunks = [];

    window.api.send('audio-captured', encodeWav(pcm, sampleRate));
  } catch (err) {
    window.api.send('record-error', String(err));
  }
});
