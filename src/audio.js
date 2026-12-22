// Synthesized sound effects — no audio files needed.
let ctx, master, noiseBuf, verb;

export function initAudio() {
  if (ctx) { ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createDynamicsCompressor(); master.threshold.value = -10; master.ratio.value = 6;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // short outdoor-ish reverb
  verb = ctx.createConvolver();
  const len = ctx.sampleRate * 1.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const ch = ir.getChannelData(c); for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.5); }
  verb.buffer = ir; const vg = ctx.createGain(); vg.gain.value = 0.35; verb.connect(vg).connect(master);
  ctx.resume();
}

function noise(t, dur, type, freq, q, gain, attack = 0.001) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g); g.connect(master); g.connect(verb);
  s.start(t, Math.random()); s.stop(t + dur + 0.05);
  return f;
}
function tone(t, f0, f1, dur, gain, type = 'sine') {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}

export function sfxShot(rifle = false) {
  if (!ctx) return; const t = ctx.currentTime;
  noise(t, rifle ? 0.07 : 0.09, 'highpass', rifle ? 2600 : 1800, 0.7, rifle ? 1.2 : 1.0); // crack
  const body = noise(t, rifle ? 0.28 : 0.35, 'lowpass', rifle ? 3200 : 2400, 0.8, 1.2);   // blast body
  body.frequency.exponentialRampToValueAtTime(rifle ? 220 : 300, t + 0.25);
  tone(t, rifle ? 110 : 140, 34, rifle ? 0.18 : 0.22, 1.3);                               // thump
  noise(t + 0.06, 0.6, 'bandpass', 600, 0.6, 0.18, 0.03); // tail
  noise(t + 0.09, 0.03, 'bandpass', 4500, 6, 0.15);       // slide clack
}
export function sfxDry() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.03, 'bandpass', 3200, 8, 0.5); }
// at: seconds of each action, from the weapon's reload animation (rack = null when the bolt is not pulled)
export function sfxReload(at) {
  if (!ctx) return; const t = ctx.currentTime, { out, in: into, rack } = at || { out: 0.15, in: 0.8, rack: 1.25 };
  noise(t + out, 0.05, 'bandpass', 1800, 5, 0.5);  // mag out
  noise(t + into, 0.06, 'bandpass', 1400, 4, 0.7); // mag in
  if (rack == null) return;
  noise(t + rack, 0.04, 'bandpass', 3800, 6, 0.6); // bolt back
  noise(t + rack + 0.1, 0.05, 'bandpass', 2600, 6, 0.6);
}
export function sfxHitMarker(head) { if (!ctx) return; const t = ctx.currentTime; tone(t, head ? 2400 : 1700, head ? 2200 : 1500, 0.07, 0.35, 'triangle'); }
export function sfxKill() { if (!ctx) return; const t = ctx.currentTime; tone(t, 900, 900, 0.09, 0.3, 'square'); tone(t + 0.1, 1350, 1350, 0.16, 0.3, 'square'); }
export function sfxHurt() { if (!ctx) return; const t = ctx.currentTime; tone(t, 120, 50, 0.25, 1.2); noise(t, 0.15, 'lowpass', 500, 1, 0.8); }
export function sfxGrowl() {
  if (!ctx) return; const t = ctx.currentTime, d = 0.9 + Math.random() * 0.5;
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70 + Math.random() * 30, t); o.frequency.linearRampToValueAtTime(45, t + d);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 13; const lg = ctx.createGain(); lg.gain.value = 18; lfo.connect(lg).connect(o.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; f.Q.value = 4;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.15); g.gain.exponentialRampToValueAtTime(0.001, t + d);
  o.connect(f).connect(g).connect(master); g.connect(verb);
  o.start(t); lfo.start(t); o.stop(t + d); lfo.stop(t + d);
  noise(t, d * 0.8, 'bandpass', 380, 3, 0.12, 0.1);
}
