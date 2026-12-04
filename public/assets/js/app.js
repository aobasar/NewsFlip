/* NewsFlip show controller.
 * One state machine, one audio owner, every async step tied to a run token:
 * Stop / Next / topic change bump the token, cancel timers, fetches and audio, and stale work is dropped.
 */
(function () {
  'use strict';

  const C = window.NF_CONFIG;
  const A = window.NFAudio;
  const $ = (id) => document.getElementById(id);
  const app = $('app');

  class Cancelled extends Error {}

  const S = {
    state: 'idle',
    category: null,
    style: 'standup',
    token: 0,
    timers: new Set(),
    aborts: new Set(),
    audioEl: null,
    voiceCache: new Map(),   // `${jokeId}:${part}` -> Promise<Blob>
    ttsFailures: 0,
    usedJokeIds: [],
    prefetch: null,          // {category, style, promise}
    introPlayed: false,
    joke: null,
    reactionWaiter: null,    // resolve fn while awaiting a reaction
    live: null,              // ElevenLabs conversation
    liveMode: 'listening',
    fxQueue: [],
  };

  const STATUS_LABEL = {
    idle: '● READY', loading: '● ON STAGE', intro: '● ON STAGE', setup: '● ON STAGE', suspense: '● ON STAGE',
    punchline: '● ON STAGE', effects: '● ON STAGE', awaiting_reaction: '● YOUR TURN', improvising: '● ON STAGE',
    between: '● PAUSED', live_connecting: '● CONNECTING', live_listening: '● LIVE', error: '● ERROR', stopped: '● STOPPED',
  };
  const SHOW_STATES = ['loading', 'intro', 'setup', 'suspense', 'punchline', 'effects', 'awaiting_reaction', 'improvising', 'between'];

  // ================================================================= UI state
  function setState(state, status) {
    S.state = state;
    app.dataset.state = state;
    const inShow = SHOW_STATES.includes(state);
    const active = inShow || state === 'live_listening' || state === 'live_connecting';
    app.dataset.active = active ? '1' : '0';
    $('onAir').hidden = !active;
    $('stageStatus').textContent = STATUS_LABEL[state] || '● READY';
    if (status !== undefined) $('statusLine').textContent = status;
    $('btnStart').disabled = !!S.live;
    $('btnStart').lastChild.textContent = inShow ? ' Restart' : ' Start show';
    $('btnNext').disabled = !inShow;
    $('btnStop').disabled = !active;
    const liveOn = !!S.live || state === 'live_connecting';
    $('btnLive').setAttribute('aria-pressed', liveOn ? 'true' : 'false');
    $('btnLive').lastChild.textContent = liveOn ? ' End live' : ' Talk live';
    if (!liveOn) app.dataset.listening = '0';
  }

  function setPhase(phase) {
    const order = ['intro', 'setup', 'pause', 'punchline', 'reaction'];
    const idx = order.indexOf(phase);
    document.querySelectorAll('#phases li').forEach((li, i) => {
      li.classList.toggle('active', i === idx);
      li.classList.toggle('done', idx > -1 && i < idx);
    });
  }

  function speakingUI(on) { app.dataset.speaking = on ? '1' : '0'; }

  function captions(setup, punch, extra, extraIsUser) {
    if (setup !== undefined) $('capSetup').textContent = setup;
    if (punch !== undefined) {
      const p = $('capPunch');
      p.textContent = punch;
      p.classList.remove('reveal');
      if (punch) { void p.offsetWidth; p.classList.add('reveal'); }
    }
    if (extra !== undefined) {
      $('capExtra').textContent = extra;
      $('capExtra').classList.toggle('you', !!extraIsUser);
    }
  }

  function footer(msg) { $('footerStatus').textContent = msg || ''; }

  function showSource(joke) {
    const box = $('sourceBox');
    if (!joke) { box.hidden = true; return; }
    box.hidden = false;
    const link = $('sourceLink');
    if (joke.mode === 'live' && joke.source) {
      const date = joke.source.publishedAt ? new Date(joke.source.publishedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
      $('sourceText').textContent = `Based on: ${joke.source.title} (${joke.source.publisher}${date ? ', ' + date : ''})`;
      $('sourceText').title = joke.sourceSummary || '';
      link.href = joke.source.url;
      link.hidden = false;
    } else {
      $('sourceText').textContent = joke.mode === 'ai' ? 'AI-written topic joke · no news source' : 'Fictional demo joke · not a news report';
      $('sourceText').title = '';
      link.hidden = true;
    }
    const p = joke.providers || {};
    const bits = [];
    if (p.llm && p.llm !== 'not configured') bits.push('AI: ' + p.llm);
    if (p.news && p.news !== 'not configured') bits.push('News: ' + p.news);
    footer(bits.length ? bits.join(' · ') : 'Demo mode: fictional jokes, browser voice, synthetic sound effects.');
  }

  // ============================================================ cancellation
  function cancelAll() {
    S.token++;
    S.timers.forEach(clearTimeout); S.timers.clear();
    S.aborts.forEach((a) => a.abort()); S.aborts.clear();
    stopVoice();
    A.stopAll();
    S.fxQueue = [];
    if (S.reactionWaiter) { S.reactionWaiter(null); S.reactionWaiter = null; }
    S.voiceCache.clear();
    speakingUI(false);
  }
  function newRun() { cancelAll(); return S.token; }
  function check(tok) { if (tok !== S.token) throw new Cancelled(); }

  function sleep(ms, tok) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { S.timers.delete(t); tok === S.token ? resolve() : reject(new Cancelled()); }, ms);
      S.timers.add(t);
    });
  }

  // ===================================================================== API
  async function api(path, body, tok, asBlob = false) {
    const ac = new AbortController();
    S.aborts.add(ac);
    const timer = setTimeout(() => ac.abort(), 60000);
    try {
      const res = await fetch(path, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: ac.signal,
        credentials: 'same-origin',
      });
      if (tok !== undefined) check(tok);
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try { const j = await res.json(); msg = j.error?.message || msg; } catch (_) { /* not JSON */ }
        throw new Error(msg);
      }
      return asBlob ? await res.blob() : await res.json();
    } catch (e) {
      if (tok !== undefined && tok !== S.token) throw new Cancelled();
      if (e.name === 'AbortError') throw new Error('Request timed out.');
      throw e;
    } finally {
      clearTimeout(timer);
      S.aborts.delete(ac);
    }
  }

  // ================================================================== voice
  const STYLE_SPEECH = {
    standup: { rate: 1.02, pitch: 1.05 },
    deadpan: { rate: 0.88, pitch: 0.75 },
    anchor: { rate: 0.95, pitch: 0.95 },
    sports: { rate: 1.18, pitch: 1.15 },
  };
  let browserVoice = null;
  function pickBrowserVoice() {
    const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    const prefer = ['Samantha', 'Daniel', 'Alex', 'Google US English', 'Microsoft Aria', 'Karen'];
    browserVoice = prefer.map((n) => vs.find((v) => v.name.startsWith(n))).find(Boolean)
      || vs.find((v) => v.lang === 'en-US') || vs.find((v) => v.lang.startsWith('en')) || null;
  }
  if (window.speechSynthesis) { pickBrowserVoice(); speechSynthesis.onvoiceschanged = pickBrowserVoice; }

  function readingMs(text) { return Math.min(7000, 900 + text.split(/\s+/).length * 320); }

  function stopVoice() {
    if (S.audioEl) { S.audioEl.pause(); S.audioEl.src = ''; S.audioEl = null; }
    if (window.speechSynthesis) speechSynthesis.cancel();
  }

  function useTts() { return C.providers.voice && S.ttsFailures < 2; }

  function fetchVoice(ref, tok) {
    const key = `${ref.jokeId || ref.category}:${ref.part}`;
    if (!S.voiceCache.has(key)) {
      const p = api('api/voice.php', { ...ref, style: S.style }, tok, true);
      p.catch(() => {}); // handled where awaited
      S.voiceCache.set(key, p);
    }
    return S.voiceCache.get(key);
  }

  function playBlob(blob, tok) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.volume = +$('volVoice').value;
      S.audioEl = audio;
      const done = (err) => { URL.revokeObjectURL(url); if (S.audioEl === audio) S.audioEl = null; err ? reject(err) : resolve(); };
      audio.onended = () => done();
      audio.onerror = () => done(new Error('Audio playback failed.'));
      audio.play().catch((e) => done(e));
      // If this run is cancelled, stopVoice() pauses the element and this promise simply never settles.
      void tok;
    });
  }

  function browserSpeak(text, tok) {
    return new Promise((resolve) => {
      if (!window.speechSynthesis) { sleep(readingMs(text), tok).then(resolve, () => {}); return; }
      const u = new SpeechSynthesisUtterance(text);
      const sp = STYLE_SPEECH[S.style] || STYLE_SPEECH.standup;
      u.rate = sp.rate; u.pitch = sp.pitch; u.volume = +$('volVoice').value; u.lang = 'en-US';
      if (browserVoice) u.voice = browserVoice;
      let finished = false;
      const finish = () => { if (!finished) { finished = true; resolve(); } };
      u.onend = finish; u.onerror = finish;
      // Safari sometimes never fires onend: a watchdog keeps the show moving.
      const t = setTimeout(() => { S.timers.delete(t); if (tok === S.token) finish(); }, readingMs(text) + 4000);
      S.timers.add(t);
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    });
  }

  /** Speak one line and resolve when playback has really finished. */
  async function speak(text, ref, tok) {
    check(tok);
    if (!$('optVoice').checked) { await sleep(readingMs(text), tok); return; }
    speakingUI(true);
    try {
      if (useTts()) {
        try {
          const blob = await fetchVoice(ref, tok);
          check(tok);
          await playBlob(blob, tok);
          check(tok);
          return;
        } catch (e) {
          if (e instanceof Cancelled || tok !== S.token) throw new Cancelled();
          S.ttsFailures++;
          footer('ElevenLabs voice failed (' + e.message + '). Using the browser voice.');
        }
      }
      await browserSpeak(text, tok);
      check(tok);
    } finally {
      if (tok === S.token) speakingUI(false);
    }
  }

  // ================================================================= show
  function categoryLabel(id) { return C.categories[id]?.label || ''; }

  function requestJoke(category, style) {
    const exclude = S.usedJokeIds.slice(-20);
    return api('api/jokes.php', { category, style, exclude });
  }

  async function nextJoke(tok) {
    let p = null;
    if (S.prefetch && S.prefetch.category === S.category && S.prefetch.style === S.style) p = S.prefetch.promise;
    S.prefetch = null;
    let joke;
    try { joke = await (p || requestJoke(S.category, S.style)); }
    catch (e) { check(tok); if (p) joke = await requestJoke(S.category, S.style); else throw e; }
    check(tok);
    S.usedJokeIds.push(joke.id);
    return joke;
  }

  function prefetchNext() {
    if (!$('optAuto').checked) return;
    const category = S.category, style = S.style;
    const promise = requestJoke(category, style);
    promise.catch(() => {});
    S.prefetch = { category, style, promise };
  }

  async function runShow(tok, withIntro) {
    try {
      for (;;) {
        setPhase(null);
        setState('loading', 'Writing a joke…');
        captions(undefined, '', '');
        const joke = await nextJoke(tok);

        if (withIntro && !S.introPlayed && $('optIntro').checked) {
          setPhase('intro');
          setState('intro', 'Intro');
          captions(`Welcome to NewsFlip`, '', categoryLabel(S.category));
          if ($('optFx').checked) await A.play('intro');
          check(tok);
          const introText = C.introLines?.[S.style]?.replace('{topic}', categoryLabel(S.category))
            || `Welcome to NewsFlip! Tonight's topic: ${categoryLabel(S.category)}.`;
          await speak(introText, { part: 'intro', category: S.category }, tok);
        }
        S.introPlayed = true;
        withIntro = false;

        await perform(joke, tok);

        if (!$('optAuto').checked) {
          setState('between', 'Press Next for another joke');
          return;
        }
        setState('between', 'Next joke coming up…');
        await sleep(1300, tok);
      }
    } catch (e) {
      if (e instanceof Cancelled) return;
      console.error('[NewsFlip]', e);
      setPhase(null);
      setState('error', 'Something went wrong: ' + e.message + ' Press Start to try again.');
    }
  }

  async function perform(joke, tok) {
    S.joke = joke;
    showSource(joke);
    $('reactStatus').textContent = 'Listen first, then react.';

    // Setup (caption appears as speech starts)
    setPhase('setup');
    setState('setup', 'Setup');
    captions(joke.setup, '', '');
    if (useTts() && $('optVoice').checked) fetchVoice({ part: 'punchline', jokeId: joke.id }, tok); // warm the punchline audio
    prefetchNext();
    await speak(joke.setup, { part: 'setup', jokeId: joke.id }, tok);

    // Pause after real audio completion, sometimes with a drumroll
    setPhase('pause');
    setState('suspense', 'Wait for it…');
    if ($('optFx').checked && Math.random() < 0.35) await Promise.all([A.play('drumroll'), sleep(C.pauseMs, tok)]);
    else await sleep(C.pauseMs, tok);
    check(tok);

    // Punchline
    setPhase('punchline');
    setState('punchline', 'Punchline');
    captions(undefined, joke.punchline);
    await speak(joke.punchline, { part: 'punchline', jokeId: joke.id }, tok);
    if ($('optFx').checked && joke.effect === 'rimshot') {
      setState('effects', 'Ba-dum-tss');
      await A.play('rimshot');
      check(tok);
    }

    // Audience reaction window
    setPhase('reaction');
    setState('awaiting_reaction', 'How did that land? React below');
    $('reactStatus').textContent = 'Your turn: Laugh, Clap, Boo…';
    const r = await waitForReaction(C.reactionTimeoutMs, tok);
    check(tok);
    const reaction = r ? r.reaction : 'none';
    $('reactStatus').textContent = r ? `Reaction received: ${reaction}.` : 'No reaction received.';
    if (r) await r.fxDone;
    check(tok);

    // Improvised comeback
    setState('improvising', 'Improvising…');
    let line;
    try {
      const res = await api('api/react.php', { jokeId: joke.id, reaction, style: S.style }, tok);
      line = res.line;
      if (res.note) footer(res.note);
    } catch (e) {
      if (e instanceof Cancelled) throw e;
      line = reaction === 'none' ? 'No reaction? I will take that as quiet admiration.' : 'Noted! Let me write that down.';
    }
    captions(undefined, undefined, line);
    await speak(line, { part: 'comeback', jokeId: joke.id }, tok);
  }

  function waitForReaction(ms, tok) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { S.timers.delete(t); S.reactionWaiter = null; if (tok === S.token) resolve(null); }, ms);
      S.timers.add(t);
      S.reactionWaiter = (r) => { clearTimeout(t); S.timers.delete(t); S.reactionWaiter = null; resolve(r); };
    });
  }

  // ============================================================ reactions
  const FX_FOR = { laugh: 'laugh', applause: 'applause', boo: 'boo', crickets: 'crickets', rimshot: 'rimshot', silence: 'silence' };

  function playFx(name) {
    if (!$('optFx').checked) return Promise.resolve();
    if (S.live && S.liveMode === 'speaking') { // never on top of the agent's voice
      return new Promise((resolve) => S.fxQueue.push({ name, resolve }));
    }
    return A.play(name);
  }

  function flushFxQueue() {
    const q = S.fxQueue; S.fxQueue = [];
    q.reduce((p, item) => p.then(() => A.play(item.name)).then(item.resolve), Promise.resolve());
  }

  function react(reaction) {
    A.unlock();
    const btn = document.querySelector(`.react[data-reaction="${reaction}"]`);
    if (btn) { btn.classList.add('hit'); setTimeout(() => btn.classList.remove('hit'), 600); }

    if (S.live) {
      const label = reaction === 'applause' ? 'applause' : reaction;
      playFx(FX_FOR[reaction]);
      logLive('reaction', { text: label });
      try { S.live.sendContextualUpdate(`The audience reacted with: ${label}. This came from a reaction button, not from the microphone.`); } catch (_) { /* not connected */ }
      $('reactStatus').textContent = `Sent to the comedian: ${label}.`;
      return;
    }
    if (S.reactionWaiter) {
      S.reactionWaiter({ reaction, fxDone: playFx(FX_FOR[reaction]) });
      return;
    }
    if (SHOW_STATES.includes(S.state)) {
      $('reactStatus').textContent = 'Hold that thought! React after the punchline.';
      return;
    }
    playFx(FX_FOR[reaction]); // idle: buttons work as a soundboard
    $('reactStatus').textContent = 'Soundboard: start the show to get a reaction from the comedian.';
  }

  // ================================================================ topics
  function selectCategory(id, { restart = true } = {}) {
    if (!C.categories[id]) return;
    const changed = S.category !== id;
    S.category = id;
    document.querySelectorAll('.topic').forEach((b) => b.setAttribute('aria-checked', b.dataset.category === id ? 'true' : 'false'));
    $('topicLine').textContent = categoryLabel(id);
    if (!changed) return;
    loadTicker(id);
    S.prefetch = null;
    if (S.live) {
      try { S.live.sendContextualUpdate(`The audience switched the topic to ${categoryLabel(id)}.`); } catch (_) { /* ignore */ }
      return;
    }
    if (restart && SHOW_STATES.includes(S.state)) {
      const tok = newRun();
      runShow(tok, false);
    } else if (!SHOW_STATES.includes(S.state)) {
      captions('Topic: ' + categoryLabel(id), '', 'Press Start show when you are ready.');
    }
  }

  async function loadTicker(category) {
    const move = $('tickerMove');
    const fallback = `LIFE IS EXPENSIVE. LAUGHTER IS STILL FREE. &nbsp;•&nbsp; TOPIC: ${categoryLabel(category).toUpperCase()}`;
    try {
      const res = await api('api/news.php?category=' + encodeURIComponent(category));
      if (S.category !== category) return;
      if (res.mode === 'live' && res.articles.length) {
        move.textContent = '';
        res.articles.forEach((a, i) => {
          if (i) move.append('  •  ');
          const link = document.createElement('a');
          link.href = a.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
          link.textContent = `${a.title} (${a.publisher})`;
          move.append(link);
        });
        return;
      }
    } catch (_) { /* ticker is decorative */ }
    move.innerHTML = fallback;
  }

  // ============================================================ transcript
  // Live talk is appended to logs/live-talk-YYYY-MM-DD.txt on the server (text only), in order.
  let tSession = null;
  let tQueue = Promise.resolve();
  function logLive(event, extra = {}) {
    if (!tSession) return;
    const body = JSON.stringify({ event, session: tSession, ...extra });
    tQueue = tQueue.then(() => fetch('api/transcript.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', keepalive: true, body,
    })).catch(() => {});
  }
  function endTranscript() {
    if (!tSession) return;
    logLive('end');
    tSession = null;
  }
  window.addEventListener('pagehide', endTranscript);

  // ============================================================ live agent
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (window.ElevenLabsClient) return resolve();
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Could not load the live voice library.'));
      document.head.append(s);
    });
  }

  const LIVE_EFFECTS = ['rimshot', 'laugh', 'applause', 'boo', 'crickets', 'drumroll'];
  const liveTools = {
    play_sound_effect: (p) => {
      const effect = String(p?.effect || '').toLowerCase();
      if (!LIVE_EFFECTS.includes(effect)) return `Unknown effect. Use one of: ${LIVE_EFFECTS.join(', ')}`;
      playFx(effect);
      return 'Queued; it plays when you finish speaking.';
    },
    set_topic: (p) => {
      const t = String(p?.topic || '').toLowerCase();
      if (!C.categories[t]) return `Unknown topic. Use one of: ${Object.keys(C.categories).join(', ')}`;
      selectCategory(t, { restart: false });
      return 'Topic changed on screen.';
    },
    show_caption: (p) => {
      const text = String(p?.text || '').replace(/\s+/g, ' ').trim().slice(0, 160);
      if (!text) return 'Empty caption ignored.';
      captions(undefined, text);
      return 'Caption shown.';
    },
  };

  async function startLive() {
    A.unlock();
    if (!C.providers.agent) {
      setState('error', C.providers.voice
        ? 'Live comedian not set up yet: add ELEVENLABS_AGENT_ID to .env.local (see docs/elevenlabs-agent.md). The scripted show works.'
        : 'The live comedian needs an ElevenLabs key and agent ID (see README). The scripted show works without them.');
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setState('error', 'Microphone needs localhost or HTTPS. Use the scripted show on this device.');
      return;
    }
    const tok = newRun();
    S.prefetch = null;
    setPhase(null);
    showSource(null);
    if (!S.category) selectCategory('daily', { restart: false });
    setState('live_connecting', 'Asking for the microphone…');
    captions('Live comedian', '', 'Allow the microphone when the browser asks.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      stream.getTracks().forEach((t) => t.stop()); // the SDK opens its own stream; this was the permission check
      check(tok);
      setState('live_connecting', 'Connecting to the comedian…');
      const [cred] = await Promise.all([
        api('api/agent-session.php', { category: S.category, style: S.style }, tok),
        loadScript('assets/vendor/elevenlabs-client-1.39.0.js'),
      ]);
      check(tok);
      const auth = cred.transport === 'webrtc'
        ? { conversationToken: cred.conversationToken, connectionType: 'webrtc' }
        : { signedUrl: cred.signedUrl, connectionType: 'websocket' };
      const conv = await window.ElevenLabsClient.Conversation.startSession({
        ...auth,
        dynamicVariables: cred.dynamicVariables,
        clientTools: liveTools,
        onConnect: ({ conversationId } = {}) => {
          tSession = Math.random().toString(36).slice(2, 6);
          logLive('start', { conversationId, topic: categoryLabel(S.category), style: C.styles[S.style] });
          footer('● Live talk is being saved as a text transcript on this Mac (no audio).');
          setState('live_listening', 'Live: ask a question or request a joke');
          captions('You are live!', '', 'Ask about meetings, traffic, prices…');
          $('reactStatus').textContent = 'Reactions go straight to the comedian.';
        },
        onDisconnect: () => {
          endTranscript();
          if (S.live) { S.live = null; S.fxQueue = []; speakingUI(false); setState('stopped', 'Live session ended'); }
        },
        onMessage: (m) => {
          const who = m.role || (m.source === 'ai' ? 'agent' : 'user');
          logLive('message', { role: who, text: m.message });
          if (who === 'agent') captions(m.message, '', '');
          else captions(undefined, undefined, 'You: ' + m.message, true);
        },
        onModeChange: ({ mode }) => {
          S.liveMode = mode;
          speakingUI(mode === 'speaking');
          app.dataset.listening = mode === 'listening' ? '1' : '0';
          if (mode === 'listening') flushFxQueue();
        },
        onError: (message) => { console.warn('[NewsFlip] agent error', message); footer('Live agent: ' + message); },
      });
      if (tok !== S.token) { conv.endSession(); return; }
      S.live = conv;
      try { conv.setVolume({ volume: +$('volVoice').value }); } catch (_) { /* older SDK */ }
      setState('live_listening');
    } catch (e) {
      if (e instanceof Cancelled) return;
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      setState('error', denied
        ? 'Microphone permission denied. Manual reactions and the scripted show still work.'
        : 'Could not start the live comedian: ' + (e.message || e));
    }
  }

  async function stopLive(msg = 'Live session ended') {
    const conv = S.live;
    S.live = null;
    endTranscript();
    cancelAll();
    if (conv) { try { await conv.endSession(); } catch (_) { /* already closed */ } }
    setState('stopped', msg);
  }

  // ============================================================== controls
  function startShow() {
    A.unlock();
    if (S.live) return;
    if (!S.category) selectCategory('money', { restart: false });
    const tok = newRun();
    S.introPlayed = false;
    S.prefetch = null;
    runShow(tok, true);
  }

  function nextShowJoke() {
    if (S.live || !SHOW_STATES.includes(S.state)) return;
    const tok = newRun();
    runShow(tok, false);
  }

  function stopEverything() {
    if (S.live || S.state === 'live_connecting') { stopLive(); return; }
    cancelAll();
    S.prefetch = null;
    setPhase(null);
    setState('stopped', 'Show stopped');
    $('reactStatus').textContent = 'Waiting for the show to begin.';
  }

  $('btnStart').addEventListener('click', startShow);
  $('btnNext').addEventListener('click', nextShowJoke);
  $('btnStop').addEventListener('click', stopEverything);
  $('btnLive').addEventListener('click', () => (S.live || S.state === 'live_connecting' ? stopLive() : startLive()));
  document.querySelectorAll('.topic').forEach((b) => b.addEventListener('click', () => selectCategory(b.dataset.category)));
  document.querySelectorAll('.react').forEach((b) => b.addEventListener('click', () => react(b.dataset.reaction)));
  $('styleSelect').addEventListener('change', (e) => { S.style = e.target.value; S.prefetch = null; });
  $('volFx').addEventListener('input', (e) => A.setVolume(+e.target.value));
  $('volVoice').addEventListener('input', (e) => {
    if (S.audioEl) S.audioEl.volume = +e.target.value;
    if (S.live) { try { S.live.setVolume({ volume: +e.target.value }); } catch (_) { /* ignore */ } }
  });

  // Arrow keys move between topics (radio group pattern)
  $('topics').addEventListener('keydown', (e) => {
    const btns = [...document.querySelectorAll('.topic')];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowDown: 3, ArrowLeft: -1, ArrowUp: -3 }[e.key];
    if (!step) return;
    e.preventDefault();
    btns[(i + step + btns.length) % btns.length].focus();
  });

  // Keyboard shortcuts for reactions and stop
  const KEYS = { l: 'laugh', c: 'applause', b: 'boo', k: 'crickets', r: 'rimshot', m: 'silence' };
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape') { stopEverything(); return; }
    const r = KEYS[e.key.toLowerCase()];
    if (r) react(r);
  });

  // QR code for phones on the same Wi-Fi
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(C.lanUrl);
    qr.make();
    $('qrCode').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { console.warn('[NewsFlip] QR failed', e); }

  setState('idle', 'Ready to perform');
})();
