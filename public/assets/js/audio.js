/* NewsFlip sound effects.
 * Primary: AI-generated clips in assets/sfx/*.mp3 (ElevenLabs Sound Effects, made by scripts/make-sfx.php).
 * Fallback: synthetic Web Audio versions below, used if a file is missing or fails to load.
 */
(function () {
  'use strict';

  let ctx = null;
  let fxGain = null;
  let duckGain = null;
  let noiseBuf = null;
  const live = new Set(); // running sources, so stopAll() can cut them

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      fxGain = ctx.createGain();
      fxGain.gain.value = 0.6;
      // duckGain lowers crowd sounds that run on into the comedian's next line.
      duckGain = ctx.createGain();
      // A gentle limiter keeps stacked effects from clipping.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      fxGain.connect(duckGain).connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    loadClips();
    return true;
  }

  // ---- recorded clips -------------------------------------------------
  const CLIPS = ['laugh', 'applause', 'boo', 'crickets', 'rimshot', 'drumroll', 'intro', 'silence', 'music', 'room',
    'chuckle-1', 'chuckle-2', 'laugh-2', 'laugh-3', 'biglaugh-1', 'biglaugh-2', 'applause-2', 'groan'];
  // Crowd pools: play('laugh') picks one of several takes, never the same one twice in a row.
  const POOLS = {
    chuckle: ['chuckle-1', 'chuckle-2'],
    laugh: ['laugh', 'laugh-2', 'laugh-3'],
    biglaugh: ['biglaugh-1', 'biglaugh-2'],
    applause: ['applause', 'applause-2'],
  };
  const FALLBACK = { chuckle: 'laugh', biglaugh: 'laugh', groan: 'boo' }; // synthetic stand-ins
  const lastTake = {};
  function pickTake(name) {
    const pool = (POOLS[name] || [name]).filter((n) => buffers[n]);
    if (!pool.length) return null;
    let pick;
    do pick = pool[Math.floor(Math.random() * pool.length)]; while (pool.length > 1 && pick === lastTake[name]);
    lastTake[name] = pick;
    return pick;
  }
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
  /** vary: crowd takes get ±5 % speed/pitch and a little volume change, so even a repeat sounds new. */
  function playClip(name, vary = false, boost = 1) {
    const src = ctx.createBufferSource();
    src.buffer = buffers[name];
    let out = fxGain;
    if (vary) {
      src.playbackRate.value = 0.95 + Math.random() * 0.1;
      out = ctx.createGain();
      out.gain.value = (0.8 + Math.random() * 0.2) * boost;
      out.connect(fxGain);
    }
    src.connect(out);
    src._t0 = ctx.currentTime + 0.01;
    const len = src.buffer.duration / src.playbackRate.value;
    track(src, src._t0 + len + 0.05);
    return len;
  }

  const CROWD = new Set(['chuckle', 'laugh', 'biglaugh', 'applause', 'boo', 'groan']);

  function setVolume(v) {
    v = Math.max(0, Math.min(1, v));
    if (fxGain) fxGain.gain.value = v;
    room.volume(v * 0.3);
  }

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
  /** opts.gain: extra loudness for this play (Talk live makes the crowd a bit louder). */
  function play(name, opts = {}) {
    return new Promise(async (resolve) => {
      try {
        if (!unlock()) return resolve();
        // Wait briefly for the first load so the first reaction isn't the synthetic version.
        if (!pickTake(name) && loading) await Promise.race([loading, new Promise((r) => setTimeout(r, 1500))]);
        const take = pickTake(name);
        const synth = FX[name] || FX[FALLBACK[name]];
        let len;
        if (take) len = playClip(take, CROWD.has(name) || !!opts.gain, opts.gain || 1);
        else if (synth) len = synth(ctx.currentTime + 0.02);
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

  // ---- looped beds: background music and audience room tone, ducked under speech ----
  // Levels are fractions of the bed's volume. A missing file means no bed (no synthetic version).
  function makeBed(name, base, levels) {
    let gain = null, src = null, want = false, mode = 'full';
    const target = () => Math.max(0.0001, base * (levels[mode] ?? 1));
    const bed = {
      start() {
        want = true;
        if (!unlock() || src) return;
        const go = () => {
          if (src || !want || !buffers[name]) return;
          if (!gain) { gain = ctx.createGain(); gain.connect(ctx.destination); }
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.setTargetAtTime(target(), ctx.currentTime, 0.5); // fade in
          src = ctx.createBufferSource();
          src.buffer = buffers[name];
          src.loop = true;
          src.connect(gain);
          src.start();
        };
        if (buffers[name]) go(); else if (loading) loading.then(go);
      },
      stop(fadeMs = 900) {
        want = false;
        if (!src) return;
        const old = src; src = null;
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(0.0001, t, fadeMs / 4000);
        old.stop(t + fadeMs / 1000 + 0.05);
      },
      level(m) { mode = m; if (src) gain.gain.setTargetAtTime(target(), ctx.currentTime, m === 'full' ? 0.4 : 0.1); },
      volume(v) { base = Math.max(0, Math.min(1, v)); bed.level(mode); },
      has: () => !!buffers[name],
    };
    return bed;
  }
  // Talk live: music only under the comedian's voice, very low, and silent while the microphone listens.
  const music = makeBed('music', 0.35, { full: 1, crowd: 0.45, speech: 0.2, liveTalk: 0.3, liveListen: 0 });
  const room = makeBed('room', 0.6 * 0.3, { full: 1, crowd: 1, speech: 0.6 }); // follows the FX volume

  /** 'full' between lines, 'crowd' under audience sounds, 'speech' while the comedian talks.
   *  Crowd sounds that run on into a line drop to 30 %, so they never cover the comedian. */
  function duck(mode) {
    music.level(mode);
    room.level(mode);
    if (duckGain) duckGain.gain.setTargetAtTime(mode === 'speech' ? 0.3 : 1, ctx.currentTime, mode === 'speech' ? 0.12 : 0.5);
  }

  /** Fade every running effect out over `ms`, stop them, then restore the effects volume. */
  function fadeOut(ms = 400) {
    if (!ctx || !fxGain || !live.size) return Promise.resolve();
    const g = fxGain.gain;
    const v = g.value;
    const t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(v, t);
    g.linearRampToValueAtTime(0.0001, t + ms / 1000);
    return new Promise((resolve) => setTimeout(() => {
      stopAll();
      g.cancelScheduledValues(ctx.currentTime);
      g.setValueAtTime(v, ctx.currentTime);
      resolve();
    }, ms + 20));
  }

  window.NFAudio = {
    unlock, play, stopAll, fadeOut, setVolume, duck,
    musicStart: music.start, musicStop: music.stop, setMusicVolume: music.volume, hasMusic: music.has,
    roomStart: room.start, roomStop: room.stop, hasRoom: room.has,
    names: Object.keys(FX),
  };
})();
