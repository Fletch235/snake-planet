// Soft clay sounds from the Web Audio API, so there are no audio files. Nothing is made until the first key press or
// tap (browsers insist on that), and the mute choice is remembered.
const KEY = 'snake-planet-muted';
export function createSounds() {
  let ctx = null, out = null, hiss = null, muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }
  const ready = () => !muted && ctx?.state === 'running';
  const tone = (from, to, dur, vol, at = 0, type = 'sine') => {
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
  };
  const noise = (from, to, dur, vol, at = 0) => {
    if (!hiss) { hiss = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const t = ctx.currentTime + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = hiss; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + dur);
  };
  const play = {
    turn: () => tone(230, 190, 0.05, 0.05),
    eat: (n = 0) => { const k = 2 ** ((n % 8) / 12); tone(300 * k, 620 * k, 0.1, 0.2); tone(520 * k, 180 * k, 0.12, 0.14, 0.09); noise(1800, 500, 0.06, 0.1); },
    star: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.16, 0.13, i * 0.06, 'triangle')),
    crash: () => { noise(700, 120, 0.22, 0.4); tone(190, 50, 0.3, 0.32); [392, 330, 262].forEach((f, i) => tone(f, f * 0.94, 0.2, 0.1, 0.35 + i * 0.16, 'triangle')); },
    best: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.18, 0.12, 1 + i * 0.09, 'triangle')),
  };
  play.won = play.star;
  return {
    get muted() { return muted; },
    unlock() {
      try {
        if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ctx = new C(); out = ctx.createGain(); out.gain.value = 0.8; out.connect(ctx.destination); }
        if (ctx.state !== 'running') ctx.resume().catch(() => {});
      } catch { ctx = null; }
    },
    toggle() { muted = !muted; try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* storage blocked */ } return muted; },
    play(name, n) { if (ready()) play[name]?.(n); },
  };
}
