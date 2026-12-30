// Procedural sound effects (Web Audio): nothing to download, nothing to break.
let ctx = null;
let master = null;
let muted = localStorage.getItem('cf_muted') === '1';
let rattleTimer = null;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
// Browsers only allow sound after the first tap.
['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, () => ac(), { once: true, capture: true }));

function tone(freq, dur, { type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005 } = {}) {
  const c = ac();
  if (!c || muted) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur, { vol = 0.3, at = 0, freq = 2000, q = 1, type = 'bandpass' } = {}) {
  const c = ac();
  if (!c || muted) return;
  const t = c.currentTime + at;
  const len = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = c.createBufferSource();
  src.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

// Recorded sounds (CC0, see sfx/CREDITS.md), loaded on first use.
const samples = {};
function sample(name) {
  if (!samples[name]) {
    samples[name] = fetch(`/tycoon/sfx/${name}.mp3`).then((r) => r.arrayBuffer()).then((b) => new Promise((res, rej) => ac().decodeAudioData(b, res, rej))).catch(() => null);
  }
  return samples[name];
}
async function playSample(name, { vol = 0.6, duration = 0, fadeIn = 0.2, fadeOut = 0.8 } = {}) {
  const c = ac();
  if (!c || muted) return null;
  const buf = await sample(name);
  if (!buf) return null;
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  const t = c.currentTime;
  const len = duration || buf.duration;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + fadeIn);
  g.gain.setValueAtTime(vol, t + Math.max(fadeIn, len - fadeOut));
  g.gain.linearRampToValueAtTime(0.0001, t + len);
  src.connect(g).connect(master);
  src.start(t);
  src.stop(t + len + 0.05);
  return src;
}

export const sfx = {
  preload() { sample('siren'); sample('helicopter'); },
  siren(duration = 5) { return playSample('siren', { vol: 0.5, duration, fadeOut: 1.2 }); },
  helicopter(duration = 4.5) { return playSample('helicopter', { vol: 0.7, duration, fadeIn: 1, fadeOut: 1.2 }); },
  // cell bars slamming shut: a heavy, ringing metal hit
  bars() {
    [180, 403, 777, 1290, 2110].forEach((f, k) => tone(f, 1.3 - k * 0.15, { type: 'sine', vol: 0.14 / (k + 1) + 0.03 }));
    noise(0.12, { vol: 0.5, freq: 1600, q: 1.2 });
    tone(70, 0.5, { type: 'triangle', vol: 0.3, slide: -30 });
  },
  // handcuffs: two quick ratchet clicks
  cuffs() { [0, 0.06, 0.12, 0.45, 0.51].forEach((at) => noise(0.018, { vol: 0.4, at, freq: 4200, q: 6 })); },
  busted() { [880, 660].forEach((f, k) => tone(f, 0.35, { type: 'square', vol: 0.09, at: k * 0.18 })); },
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    localStorage.setItem('cf_muted', muted ? '1' : '0');
    if (master) master.gain.value = muted ? 0 : 0.55;
    if (!muted) this.click();
    return muted;
  },
  click() { tone(900, 0.05, { type: 'triangle', vol: 0.12 }); },
  // dice shaking in your hand while you hold the button
  startRattle() {
    this.stopRattle();
    const shake = () => { for (let k = 0; k < 3; k++) noise(0.03, { vol: 0.18, at: k * 0.035, freq: 3200 + Math.random() * 1500, q: 4 }); };
    shake();
    rattleTimer = setInterval(shake, 130);
  },
  stopRattle() { if (rattleTimer) { clearInterval(rattleTimer); rattleTimer = null; } },
  throwDice() { noise(0.25, { vol: 0.12, freq: 900, type: 'lowpass' }); },
  diceLand(power = 0.5) {
    const hits = 4 + Math.round(power * 4);
    for (let k = 0; k < hits; k++) {
      const at = 0.05 + k * (0.09 + k * 0.025);
      noise(0.05, { vol: 0.35 * (1 - k / (hits + 1)), at, freq: 2400 + Math.random() * 1600, q: 3 });
      tone(180 + Math.random() * 80, 0.06, { type: 'triangle', vol: 0.12 * (1 - k / hits), at });
    }
  },
  reveal() { tone(660, 0.12, { type: 'triangle', vol: 0.18 }); tone(990, 0.2, { type: 'triangle', vol: 0.18, at: 0.08 }); },
  hop(step = 0) { tone(420 + step * 35, 0.09, { type: 'sine', vol: 0.16, slide: 160 }); },
  land() { tone(140, 0.25, { type: 'sine', vol: 0.35, slide: -60 }); noise(0.12, { vol: 0.15, freq: 500, type: 'lowpass' }); },
  cash() { [1318, 1760, 2093].forEach((f, k) => tone(f, 0.25, { type: 'triangle', vol: 0.16, at: k * 0.06 })); noise(0.08, { vol: 0.12, freq: 6000, at: 0.02 }); },
  pay() { [660, 520, 400].forEach((f, k) => tone(f, 0.16, { type: 'triangle', vol: 0.15, at: k * 0.08 })); },
  gavel() { [0, 0.22].forEach((at) => { tone(110, 0.18, { type: 'square', vol: 0.12, at, slide: -40 }); noise(0.06, { vol: 0.35, at, freq: 1200, q: 2 }); }); },
  jail() { [523, 740, 1180].forEach((f) => tone(f, 0.8, { type: 'sawtooth', vol: 0.05 })); noise(0.3, { vol: 0.3, freq: 2500, q: 0.7 }); tone(90, 0.4, { type: 'square', vol: 0.12, slide: -30 }); },
  build() { [0, 0.16, 0.32].forEach((at) => { noise(0.04, { vol: 0.35, at, freq: 1800, q: 5 }); tone(320, 0.05, { type: 'square', vol: 0.06, at }); }); tone(880, 0.3, { type: 'triangle', vol: 0.12, at: 0.5 }); },
  fanfare() { [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.35, { type: 'triangle', vol: 0.15, at: k * 0.1 })); },
  card() { tone(500, 0.3, { type: 'sine', vol: 0.12, slide: 700 }); },
};
