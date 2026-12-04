/* NewsFlip sound effects.
 * Primary: AI-generated clips in assets/sfx/*.mp3 (ElevenLabs Sound Effects, made by scripts/make-sfx.php).
 * Fallback: synthetic Web Audio versions below, used if a file is missing or fails to load.
 */
(function () {
  'use strict';

  let ctx = null;
  let fxGain = null;
  let noiseBuf = null;
  const live = new Set(); // running sources, so stopAll() can cut them

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      fxGain = ctx.createGain();
      fxGain.gain.value = 0.6;
      // A gentle limiter keeps stacked effects from clipping.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      fxGain.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    loadClips();
    return true;
  }

  // ---- recorded clips -------------------------------------------------
  const CLIPS = ['laugh', 'applause', 'boo', 'crickets', 'rimshot', 'drumroll', 'intro', 'silence'];
  const buffers = {};
  let loading = null;
  function loadClips() {
    if (loading || !ctx) return loading;
    loading = Promise.all(CLIPS.map((name) =>
      fetch(`assets/sfx/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then((ab) => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)))
        .then((buf) => { buffers[name] = buf; })
        .catch((e) => console.warn('[NewsFlip] sfx file missing, using synthetic', name, e))
    ));
    return loading;
  }
  function playClip(name) {
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    src.connect(fxGain);
    src._t0 = ctx.currentTime + 0.01;
    track(src, src._t0 + src.buffer.duration + 0.05);
    return src.buffer.duration;
  }

  function setVolume(v) { if (fxGain) fxGain.gain.value = Math.max(0, Math.min(1, v)); }

  function noise() {
    if (noiseBuf) return noiseBuf;
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  function track(src, stopAt) {
    live.add(src);
    src.onended = () => live.delete(src);
    src.start(src._t0 ?? ctx.currentTime);
    src.stop(stopAt);
  }

  // ---- building blocks ------------------------------------------------
  function tone(t, freq, dur, { type = 'sine', gain = 0.3, to = null, attack = 0.005, out = fxGain } = {}) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o._t0 = t;
    track(o, t + dur + 0.05);
  }

  function burst(t, dur, { gain = 0.3, type = 'highpass', freq = 6000, q = 0.7, out = fxGain } = {}) {
    const s = ctx.createBufferSource();
    s.buffer = noise();
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(out);
    s._t0 = t;
    track(s, t + dur + 0.05);
  }

  // ---- effects (each returns its length in seconds) --------------------
  const FX = {
    intro(t) { // short original jingle
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => tone(t + i * 0.13, f, 0.32, { type: 'triangle', gain: 0.22 }));
      tone(t + 0.55, 783.99, 0.18, { type: 'triangle', gain: 0.18 });
      tone(t + 0.72, 1046.5, 0.6, { type: 'triangle', gain: 0.25 });
      [130.81, 196, 261.63].forEach((f, i) => tone(t + i * 0.26, f, 0.3, { type: 'square', gain: 0.06 }));
      burst(t + 0.72, 0.5, { gain: 0.12 });
      return 1.4;
    },
    drumroll(t) {
      const len = 1.0;
      for (let x = 0; x < len; x += 0.035) burst(t + x, 0.05, { gain: 0.05 + 0.2 * (x / len), type: 'bandpass', freq: 1800, q: 0.9 });
      return len;
    },
    rimshot(t) { // ba-dum-tss
      tone(t, 190, 0.18, { gain: 0.5, to: 90 });
      tone(t + 0.16, 150, 0.22, { gain: 0.5, to: 70 });
      burst(t + 0.38, 0.75, { gain: 0.35, freq: 7000 });
      return 1.15;
    },
    laugh(t) { // crowd of short "ha" pulses
      const voices = 7;
      for (let v = 0; v < voices; v++) {
        const base = 180 + Math.random() * 220;
        const start = t + Math.random() * 0.4;
        const n = 4 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) {
          const ti = start + i * (0.16 + Math.random() * 0.06);
          tone(ti, base * (1 - i * 0.03), 0.11, { type: 'sawtooth', gain: 0.03, attack: 0.02 });
          burst(ti, 0.1, { gain: 0.035, type: 'bandpass', freq: 1200 + Math.random() * 600, q: 2 });
        }
      }
      return 1.9;
    },
    applause(t) {
      const len = 2.4;
      for (let i = 0; i < 160; i++) {
        const x = Math.random() * len;
        const env = Math.sin(Math.PI * Math.min(1, x / len + 0.1));
        burst(t + x, 0.03 + Math.random() * 0.03, { gain: 0.06 + 0.12 * env, type: 'bandpass', freq: 1500 + Math.random() * 2000, q: 1.2 });
      }
      return len;
    },
    boo(t) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 700; lp.connect(fxGain);
      [118, 131, 147, 104].forEach((f, i) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        const lfo = ctx.createOscillator(); const lg = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = f;
        lfo.frequency.value = 5 + i; lg.gain.value = 4;
        lfo.connect(lg).connect(o.frequency);
        const s = t + i * 0.08;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.09, s + 0.25);
        g.gain.setValueAtTime(0.09, s + 1.0);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 1.6);
        o.frequency.setValueAtTime(f, s + 0.8);
        o.frequency.linearRampToValueAtTime(f * 0.85, s + 1.6);
        o.connect(g).connect(lp);
        o._t0 = s; lfo._t0 = s;
        track(o, s + 1.7); track(lfo, s + 1.7);
      });
      return 1.8;
    },
    crickets(t) {
      for (let g = 0; g < 4; g++) {
        for (let i = 0; i < 3; i++) tone(t + g * 0.55 + i * 0.07, 4400 + (g % 2) * 300, 0.045, { gain: 0.08 });
      }
      return 2.3;
    },
    silence() { return 0.4; },
  };

  /** Play an effect. Resolves when it has finished (never rejects; effects must not block the show). */
  function play(name) {
    return new Promise(async (resolve) => {
      try {
        if (!unlock()) return resolve();
        // Wait briefly for the first load so the first reaction isn't the synthetic version.
        if (!buffers[name] && loading) await Promise.race([loading, new Promise((r) => setTimeout(r, 1500))]);
        let len;
        if (buffers[name]) len = playClip(name);
        else if (FX[name]) len = FX[name](ctx.currentTime + 0.02);
        else return resolve();
        setTimeout(resolve, len * 1000 + 40);
      } catch (e) {
        console.warn('[NewsFlip] effect failed', name, e);
        resolve();
      }
    });
  }

  function stopAll() {
    for (const s of live) { try { s.stop(); } catch (_) { /* already stopped */ } }
    live.clear();
  }

  window.NFAudio = { unlock, play, stopAll, setVolume, names: Object.keys(FX) };
})();
