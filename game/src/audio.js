// Sound, synthesised live with WebAudio — no audio files, no network.
// Thuds, creaks, blasts and chimes are all built from oscillators and
// filtered noise, and the context only starts after a user gesture, so the
// autoplay policy never blocks the game. Everything is guarded: if audio is
// unavailable the game plays silent.
export function createAudio() {
  const audio = {
    context: null,
    master: null,
    muted: false,
    creakAt: 0,
  };
  return audio;
}

function ensureContext(audio) {
  if (audio.context) return audio.context;
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    audio.context = new Ctor();
    audio.master = audio.context.createGain();
    audio.master.gain.value = 0.35;
    audio.master.connect(audio.context.destination);
  } catch {
    audio.context = null;
  }
  return audio.context;
}

export function unlockAudio(audio) {
  const ctx = ensureContext(audio);
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function noiseBuffer(ctx, seconds) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export function playThud(audio, strength) {
  if (audio.muted) return;
  const ctx = ensureContext(audio);
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.12);
    gain.gain.setValueAtTime(Math.min(0.9, 0.2 + strength * 0.6), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain).connect(audio.master);
    osc.start(now);
    osc.stop(now + 0.18);
  } catch {
    // Sound is decoration; a failure never stops the game.
  }
}

export function playCreak(audio) {
  if (audio.muted) return;
  const ctx = ensureContext(audio);
  if (!ctx) return;
  const now = ctx.currentTime;
  if (now - audio.creakAt < 0.35) return;
  audio.creakAt = now;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.linearRampToValueAtTime(90, now + 0.25);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain).connect(audio.master);
    osc.start(now);
    osc.stop(now + 0.3);
  } catch {
    // Ignore audio failures.
  }
}

export function playBlast(audio) {
  if (audio.muted) return;
  const ctx = ensureContext(audio);
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, 0.6);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 0.55);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.9, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    source.connect(filter).connect(gain).connect(audio.master);
    source.start(now);
    source.stop(now + 0.62);
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.4);
    og.gain.setValueAtTime(0.7, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(og).connect(audio.master);
    osc.start(now);
    osc.stop(now + 0.46);
  } catch {
    // Ignore audio failures.
  }
}

export function playChime(audio, win) {
  if (audio.muted) return;
  const ctx = ensureContext(audio);
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes = win ? [523, 659, 784, 1047] : [392, 330, 262];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + index * 0.11;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
      osc.connect(gain).connect(audio.master);
      osc.start(start);
      osc.stop(start + 0.55);
    });
  } catch {
    // Ignore audio failures.
  }
}

export function playSnap(audio) {
  if (audio.muted) return;
  const ctx = ensureContext(audio);
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, 0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    source.connect(filter).connect(gain).connect(audio.master);
    source.start(now);
    source.stop(now + 0.13);
  } catch {
    // Ignore audio failures.
  }
}
