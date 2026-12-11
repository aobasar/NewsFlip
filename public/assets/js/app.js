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
    liveTimer: null,         // countdown interval for Talk live
    demoComebacks: {},       // static demo: jokeId -> comeback line
    demoSegues: {},          // static demo: jokeId -> segue line
    earlyPending: false,     // a reaction button was pressed before the punchline: the comedian answers it
    earlyN: 0,               // which early-reaction line is next
    earlyFor: null,          // the joke that already got one (one per joke)
    aboutN: 0,               // idle tour lines played this visit
    jokesDone: 0,            // jokes performed since Start (the static demo's set ends after SET_LENGTH)
    outroDone: false,
  };
  const SET_LENGTH = 3;

  const STATUS_LABEL = {
    idle: '● READY', talking: '● ON STAGE', loading: '● ON STAGE', intro: '● ON STAGE', setup: '● ON STAGE', suspense: '● ON STAGE',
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
    if ($('btnLive')) { // absent on the static demo page
      $('btnLive').setAttribute('aria-pressed', liveOn ? 'true' : 'false');
      $('btnLive').lastChild.textContent = liveOn ? ' End live' : ' Talk live';
    }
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

  function speakingUI(on) {
    app.dataset.speaking = on ? '1' : '0';
    if (!S.live) A.duck(on ? 'speech' : 'full'); // music, room tone and crowd tails duck under the comedian
  }

  function startMusic() {
    if (S.live) return;
    A.duck('full'); // Talk live may have left the music at its live level
    if ($('optMusic').checked) A.musicStart();
    if ($('optFx').checked) A.roomStart(); // quiet audience murmur under the whole show
  }
  function stopMusic() { A.musicStop(); A.roomStop(); }
  function endLiveAudio() { stopMusic(); A.duck('full'); app.dataset.micPaused = '0'; }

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
    footer(bits.length ? bits.join(' · ') : C.static ? 'Demo: pre-recorded fictional jokes. No live AI runs on this page.'
      : 'Demo mode: fictional jokes, browser voice, synthetic sound effects.');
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
    if (C.static) { const r = await staticApi(path, body, asBlob); if (tok !== undefined) check(tok); return r; }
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
        const err = new Error(msg); err.status = res.status;
        throw err;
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

  // ============================================================ static demo
  // The public demo page has no server: jokes and comebacks come from the page, voices are pre-recorded mp3s.
  const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
  async function staticApi(path, body, asBlob) {
    const D = C.demo;
    if (path === 'api/jokes.php') {
      const pool = D.jokes.filter((j) => j.category === body.category);
      const fresh = pool.filter((j) => !(body.exclude || []).includes(j.id));
      const j = pickOne(fresh.length ? fresh : pool);
      const prev = body.prev && D.jokes.find((x) => x.id === body.prev);
      const sg = D.segues[body.style] || D.segues.standup;
      const segue = prev ? pickOne(prev.category !== j.category ? sg.newTopic : sg.next) : '';
      S.demoSegues[j.id] = segue;
      return { id: j.id, category: j.category, mode: 'demo', source: null, sourceSummary: null, setup: j.setup, segue,
        punchline: j.punchline, effect: j.effect, satire: true, note: 'Fictional demo joke, not a news report.' };
    }
    if (path === 'api/react.php') {
      const line = pickOne(D.comebacks[body.reaction] || D.comebacks.none);
      S.demoComebacks[body.jokeId] = line;
      return { jokeId: body.jokeId, reaction: body.reaction, line, mode: 'demo', note: null };
    }
    if (path === 'api/voice.php' && asBlob) {
      const joke = D.jokes.find((j) => j.id === body.jokeId);
      const text = body.part in TALK ? TALK[body.part][body.i]
        : body.part === 'intro' ? introText(body.style, body.category)
        : body.part === 'comeback' ? S.demoComebacks[body.jokeId]
        : body.part === 'segue' ? S.demoSegues[body.jokeId] : joke && joke[body.part];
      const file = text && D.voices[text];
      if (!file) { const e = new Error('No recording for this line.'); e.noRecording = true; throw e; }
      const r = await fetch(file);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.blob();
    }
    throw new Error('Not available in the demo.');
  }

  // The comedian's off-script lines: fixtures.json "talk" (early reaction, idle tour, demo outro).
  const TALK = { early: [], about: [], outro: [], ...(C.talk || {}) };

  function introText(style, category) {
    return C.introLines?.[style]?.replace('{topic}', categoryLabel(category))
      || `Welcome to NewsFlip! Tonight's topic: ${categoryLabel(category)}.`;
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

  // ttsFailures counts failures in a row (reset by every line that plays); after 3 the show stops asking.
  function useTts() { return C.providers.voice && S.ttsFailures < 3; }
  const voiceKey = (ref) => `${ref.jokeId || ref.category || ''}:${ref.part}:${ref.i ?? ''}`;

  function fetchVoice(ref, tok) {
    const key = voiceKey(ref);
    if (!S.voiceCache.has(key)) {
      const expressive = !$('optExpressive') || $('optExpressive').checked;
      const p = api('api/voice.php', { ...ref, style: S.style, expressive }, tok, true);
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
      if (useTts() && ref) {
        let missing = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const blob = await fetchVoice(ref, tok);
            check(tok);
            await playBlob(blob, tok);
            check(tok);
            S.ttsFailures = 0;
            return;
          } catch (e) {
            if (e instanceof Cancelled || tok !== S.token) throw new Cancelled();
            S.voiceCache.delete(voiceKey(ref));
            if (e.noRecording) { missing = true; break; }
            if (attempt === 0 && e.status !== 429) continue;   // one retry, not for a spent budget
            S.ttsFailures++;
            footer((C.static ? 'Recorded voice' : 'ElevenLabs voice') + ' unavailable (' + e.message + '). Showing the line as text.');
          }
        }
        // The real voice could not play: show the line as text for its reading time, never the robotic
        // browser voice in the middle of a voiced show.
        if (!missing) { await sleep(readingMs(text), tok); return; }
      } else if (C.providers.voice) {
        await sleep(readingMs(text), tok);
        return;
      }
      await browserSpeak(text, tok);
      check(tok);
    } finally {
      if (tok === S.token) speakingUI(false);
    }
  }

  // ================================================================= show
  function categoryLabel(id) { return C.categories[id]?.label || ''; }

  // prev: the joke just performed, so the next one opens with a spoken segue (none for the first joke).
  function requestJoke(category, style, prev = S.joke?.id) {
    const exclude = S.usedJokeIds.slice(-20);
    return api('api/jokes.php', { category, style, exclude, prev: prev || undefined });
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
    const tok = S.token;
    const promise = requestJoke(category, style);
    promise.catch(() => {});
    // Warm the next joke's first lines too, so the segue starts the moment the comeback ends.
    promise.then((j) => {
      if (tok !== S.token || !useTts() || !$('optVoice').checked) return;
      if (j.segue) fetchVoice({ part: 'segue', jokeId: j.id }, tok);
      fetchVoice({ part: 'setup', jokeId: j.id }, tok);
    }, () => {});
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
          startMusic();
          await speak(introText(S.style, S.category), { part: 'intro', category: S.category }, tok);
          await earlyQuip(tok);
        }
        S.introPlayed = true;
        withIntro = false;
        startMusic();

        await perform(joke, tok);
        S.jokesDone++;

        // Static demo: after a short set the comedian wraps up and says what the full version does.
        if (C.static && !S.outroDone && S.jokesDone >= SET_LENGTH && TALK.outro.length) {
          S.outroDone = true;
          setPhase(null);
          setState('between', "That's a wrap!");
          await sleep(600, tok);
          const i = Math.floor(Math.random() * TALK.outro.length);
          captions('', '', TALK.outro[i]);
          await speak(TALK.outro[i], { part: 'outro', i }, tok);
          if ($('optFx').checked) A.play('applause');
          setState('between', 'Press Next for an encore');
          $('reactStatus').textContent = 'That was the set. Press Next for more jokes.';
          return;
        }

        if (!$('optAuto').checked) {
          setState('between', 'Press Next for another joke');
          return;
        }
        setState('between', 'Next joke coming up…');
        await sleep(400, tok);
      }
    } catch (e) {
      if (e instanceof Cancelled) return;
      console.error('[NewsFlip]', e);
      stopMusic();
      setPhase(null);
      setState('error', 'Something went wrong: ' + e.message + ' Press Start to try again.');
    }
  }

  async function perform(joke, tok) {
    S.joke = joke;
    showSource(joke);
    $('reactStatus').textContent = 'Listen first, then react.';

    const tts = useTts() && $('optVoice').checked;

    // Segue from the previous joke ("In other news…"), while this joke's setup audio loads
    setPhase('setup');
    if (joke.segue) {
      setState('setup', 'Next up…');
      captions('', '', joke.segue);
      if (tts) fetchVoice({ part: 'setup', jokeId: joke.id }, tok);
      await speak(joke.segue, { part: 'segue', jokeId: joke.id }, tok);
      sprinkleLaugh(0.6);
      await sleep(350, tok); // let the chuckle start before the setup
    }

    // Setup (caption appears as speech starts)
    setState('setup', 'Setup');
    captions(joke.setup, '', '');
    if (tts) fetchVoice({ part: 'punchline', jokeId: joke.id }, tok); // warm the punchline audio
    prefetchNext();
    await speak(joke.setup, { part: 'setup', jokeId: joke.id }, tok);
    await earlyQuip(tok);

    // Pause after real audio completion, sometimes with a drumroll
    setPhase('pause');
    setState('suspense', 'Wait for it…');
    if ($('optFx').checked && Math.random() < 0.35) await Promise.all([A.play('drumroll'), sleep(C.pauseMs, tok)]);
    else await sleep(C.pauseMs, tok);
    check(tok);
    if (await earlyQuip(tok)) await sleep(400, tok);

    // Punchline. With Auto reaction on, the audience's reaction is decided now so the comeback
    // (text and voice) is written while the punchline is still being spoken.
    setPhase('punchline');
    setState('punchline', 'Punchline');
    captions(undefined, joke.punchline);
    const auto = $('optAutoReact').checked;
    const pre = auto ? { reaction: pickAutoReaction(joke) } : null;
    if (pre) pre.comeback = prepareComeback(joke, pre.reaction, tok);
    await speak(joke.punchline, { part: 'punchline', jokeId: joke.id }, tok);

    // Audience reaction window: a button pressed during the short beat overrides the automatic pick.
    setPhase('reaction');
    setState('awaiting_reaction', auto ? 'How did that land?' : 'How did that land? React below');
    $('reactStatus').textContent = auto ? 'The audience is reacting… (press a button to override)' : 'Your turn: Laugh, Clap, Boo…';
    let r = await waitForReaction(auto ? AUTO_REACT_DELAY_MS : C.reactionTimeoutMs, tok);
    check(tok);
    let source = 'received';
    if (!r && pre) {
      r = { reaction: pre.reaction, fxDone: playFx(crowdFor(pre.reaction, joke)) };
      A.duck('crowd');
      source = 'auto';
      flashButton(pre.reaction);
    }
    const reaction = r ? r.reaction : 'none';
    $('reactStatus').textContent = !r ? 'No reaction received.'
      : source === 'auto' ? `The audience reacted: ${reaction}.` : `Reaction received: ${reaction}.`;

    // Improvised comeback, prepared while the crowd sound plays (never after it).
    setState('improvising', 'Improvising…');
    let comeback;
    if (pre && pre.reaction === reaction) comeback = pre.comeback;
    else {
      // The server keeps one comeback per joke: let a prepared one land first so it can't overwrite this one.
      if (pre) await pre.comeback.catch(() => {});
      comeback = prepareComeback(joke, reaction, tok);
    }
    const beat = !r ? 0 : (REACTION_BEAT_MS[reaction] ?? REACTION_BEAT_MS.default);
    const [cb] = await Promise.all([comeback, sleep(beat, tok)]);
    if (cb.voice) await cb.voice.catch(() => {});
    check(tok);
    A.fadeOut(400); // the rest of the crowd sound fades under the comeback
    captions(undefined, undefined, cb.line);
    await speak(cb.line, cb.voice ? { part: 'comeback', jokeId: joke.id } : null, tok);
    // A good comeback gets a little laugh; after a boo or crickets the silence is the joke.
    if (['laugh', 'applause', 'rimshot'].includes(reaction)) sprinkleLaugh(0.7);
  }

  /** Ask the server for the comeback and start its voice right away. Resolves {line, voice|null}; never rejects except on cancel. */
  function prepareComeback(joke, reaction, tok) {
    const p = (async () => {
      let line;
      try {
        const res = await api('api/react.php', { jokeId: joke.id, reaction, style: S.style }, tok);
        line = res.line;
        if (res.note) footer(res.note);
      } catch (e) {
        if (e instanceof Cancelled || tok !== S.token) throw new Cancelled();
        // The server has no (or another) comeback for this joke: speak this one with the browser voice.
        return { line: reaction === 'none' ? 'No reaction? I will take that as quiet admiration.' : 'Noted! Let me write that down.', voice: null };
      }
      if (!useTts() || !$('optVoice').checked) return { line, voice: null };
      S.voiceCache.delete(`${joke.id}:comeback`);
      return { line, voice: fetchVoice({ part: 'comeback', jokeId: joke.id }, tok) };
    })();
    p.catch(() => {}); // awaited later; a cancel is handled by the run token
    return p;
  }

  function flashButton(reaction) {
    const btn = document.querySelector(`.react[data-reaction="${reaction}"]`);
    if (btn) { btn.classList.add('hit'); setTimeout(() => btn.classList.remove('hit'), 600); }
  }

  function waitForReaction(ms, tok) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { S.timers.delete(t); S.reactionWaiter = null; if (tok === S.token) resolve(null); }, ms);
      S.timers.add(t);
      S.reactionWaiter = (r) => { clearTimeout(t); S.timers.delete(t); S.reactionWaiter = null; resolve(r); };
    });
  }

  // ============================================================ reactions
  const AUTO_REACT_DELAY_MS = 500;
  // How long the crowd sound plays before the comeback may start (longer for the awkward ones).
  const REACTION_BEAT_MS = { default: 1200, crickets: 2000, silence: 1800 };

  /** Weighted random audience reaction, nudged by the writer's `effect` hint. Mostly laughs and claps. */
  function pickAutoReaction(joke) {
    const w = { laugh: 50, applause: 25, boo: 8, crickets: 7, silence: 5, rimshot: 5 };
    if (joke && (joke.effect === 'laugh' || joke.effect === 'applause')) w[joke.effect] += 30;
    if (joke && joke.effect === 'crickets') w.crickets += 25;
    let n = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
    for (const [k, v] of Object.entries(w)) { if ((n -= v) < 0) return k; }
    return 'laugh';
  }

  const FX_FOR = { laugh: 'laugh', applause: 'applause', boo: 'boo', crickets: 'crickets', rimshot: 'rimshot', silence: 'silence' };

  /** Which crowd sound fits: a big laugh for an excited punchline, a chuckle for a deadpan one, sometimes a groan for a boo.
   *  audio.js then picks one of several takes for that sound. */
  function crowdFor(reaction, joke) {
    if (reaction === 'laugh') {
      const tone = joke?.tone;
      if (tone === 'excited' || tone === 'mischievous') return Math.random() < 0.6 ? 'biglaugh' : 'laugh';
      if (tone === 'deadpan' || tone === 'whisper') return Math.random() < 0.5 ? 'chuckle' : 'laugh';
      return Math.random() < 0.25 ? 'biglaugh' : 'laugh';
    }
    if (reaction === 'boo') return Math.random() < 0.4 ? 'groan' : 'boo';
    return FX_FOR[reaction] || reaction;
  }

  /** A light chuckle after a witty line (segue or comeback), not awaited: it tails under the next line. */
  function sprinkleLaugh(chance) {
    if (Math.random() < chance) playFx('chuckle');
  }

  function playFx(name) {
    if (!$('optFx').checked) return Promise.resolve();
    if (S.live) {
      if (S.liveMode === 'speaking') return new Promise((resolve) => S.fxQueue.push({ name, resolve })); // never on top of the agent
      return liveCrowd(name);
    }
    return A.play(name);
  }

  function flushFxQueue() {
    const q = S.fxQueue; S.fxQueue = [];
    q.reduce((p, item) => p.then(() => (S.live ? liveCrowd(item.name) : A.play(item.name))).then(item.resolve), Promise.resolve());
  }

  // Talk live: a crowd sound plays with the microphone muted for its length, so the comedian never hears
  // the laughter as someone talking. The comedian is told about it afterwards (context only, no reply forced).
  const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms)); // not cancelled by cancelAll, unlike sleep()
  async function liveCrowd(name, note) {
    const conv = S.live;
    if (!conv || !$('optFx').checked) return;
    try { conv.setMicMuted(true); } catch (_) { /* older SDK: play anyway */ }
    app.dataset.micPaused = '1';
    $('reactStatus').textContent = '🎤 Mic paused while the audience reacts…';
    try {
      // At most 2.5 s with the microphone off (a big laugh is ~3.7 s): then the crowd fades and the mic opens.
      const done = A.play(name, { gain: 1.3 }).then(() => true);
      if (!(await Promise.race([done, sleepMs(2500).then(() => false)]))) await A.fadeOut(400);
    } finally {
      if (S.live === conv) {
        try { conv.setMicMuted(false); } catch (_) { /* ignore */ }
        $('reactStatus').textContent = 'Reactions go straight to the comedian.';
        if (note) try { conv.sendContextualUpdate(note); } catch (_) { /* closed */ }
      }
      app.dataset.micPaused = '0';
    }
  }

  /** After each comedian turn: its own sound effect if it asked for one, otherwise (mostly) studio laughter. */
  function afterAgentTurn() {
    S.liveTurns++;
    if (S.fxQueue.length) { flushFxQueue(); return; }
    if (S.liveTurns < 2 || S.liveWrapAt || Math.random() > 0.8) return; // not after the greeting or the goodbye
    const conv = S.live;
    setTimeout(() => { // a sound the comedian asks for just after speaking wins; never two crowds at once
      if (S.live !== conv || S.liveMode !== 'listening' || app.dataset.micPaused === '1' || S.fxQueue.length) return;
      studioLaugh();
    }, 350);
  }
  function studioLaugh() {
    const r = Math.random();
    const name = r < 0.55 ? 'laugh' : r < 0.75 ? 'biglaugh' : r < 0.95 ? 'chuckle' : 'groan';
    const label = { laugh: 'laughed', biglaugh: 'roared with laughter', chuckle: 'chuckled', groan: 'groaned' }[name];
    liveCrowd(name, `The audience ${label} at that (studio sound, not the microphone).`);
  }

  function react(reaction) {
    A.unlock();
    flashButton(reaction);

    if (S.live) {
      const label = reaction === 'applause' ? 'applause' : reaction;
      playFx(crowdFor(reaction));
      logLive('reaction', { text: label });
      try { S.live.sendContextualUpdate(`The audience reacted with: ${label}. This came from a reaction button, not from the microphone.`); } catch (_) { /* not connected */ }
      $('reactStatus').textContent = `Sent to the comedian: ${label}.`;
      return;
    }
    if (S.reactionWaiter) {
      S.reactionWaiter({ reaction, fxDone: playFx(crowdFor(reaction, S.joke)) });
      A.duck('crowd');
      return;
    }
    if (EARLY_STATES.includes(S.state)) {
      // Before the punchline: the crowd reacts anyway and the comedian answers it at the next pause.
      playFx(crowdFor(reaction));
      if (S.earlyFor !== S.joke?.id || S.state === 'intro' || S.state === 'loading') S.earlyPending = true;
      $('reactStatus').textContent = 'Too early! The comedian noticed…';
      return;
    }
    if (SHOW_STATES.includes(S.state)) {
      $('reactStatus').textContent = 'Got it! Save the next one for right after the punchline.';
      return;
    }
    // Before the show: the first presses get the comedian's quick tour, then the buttons work as a soundboard.
    if (S.state !== 'talking' && S.aboutN < TALK.about.length) { const tok = newRun(); playFx(crowdFor(reaction)); idleTour(tok); return; }
    playFx(crowdFor(reaction));
    $('reactStatus').textContent = 'Soundboard: start the show to get a reaction from the comedian.';
  }

  const EARLY_STATES = ['loading', 'intro', 'setup', 'suspense'];

  /** After the line that was playing: answer a reaction that came before the punchline. True if it spoke. */
  async function earlyQuip(tok) {
    if (!S.earlyPending || !TALK.early.length) return false;
    S.earlyPending = false;
    S.earlyFor = S.joke?.id ?? null;
    const i = S.earlyN++ % TALK.early.length;
    const status = $('statusLine').textContent;
    $('statusLine').textContent = 'Heckled!';
    captions(undefined, undefined, TALK.early[i]);
    await speak(TALK.early[i], { part: 'early', i }, tok);
    captions(undefined, undefined, '');
    $('statusLine').textContent = status;
    $('reactStatus').textContent = 'Listen first, then react.';
    return true;
  }

  /** A reaction button before the show: the comedian introduces itself and explains how to play. */
  async function idleTour(tok) {
    const i = S.aboutN++;
    const back = S.state === 'stopped' ? 'stopped' : 'idle';
    setState('talking', 'The comedian has something to say…');
    $('reactStatus').textContent = 'Soundboard: start the show to get a reaction from the comedian.';
    try {
      await sleep(700, tok); // let the crowd sound land first
      captions('', '', TALK.about[i]);
      await speak(TALK.about[i], { part: 'about', i }, tok);
      captions('', '', '');
      setState(back, 'Ready to perform. Pick a topic and press Start.');
    } catch (e) {
      if (!(e instanceof Cancelled)) throw e;
    }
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
    if (C.static || !C.providers.news) { move.innerHTML = fallback; runTicker(); return; }
    try {
      // Plain fetch, not api(): Start / Next / topic change cancel every api() request, and the ticker
      // request starts right before them, so it was always aborted and the ticker fell back to the slogan.
      const r = await fetch('api/news.php?category=' + encodeURIComponent(category), { credentials: 'same-origin' });
      const res = await r.json();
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
        runTicker();
        return;
      }
    } catch (_) { /* ticker is decorative */ }
    move.innerHTML = fallback;
    runTicker();
  }

  // The ticker fades in with its text starting mid-track, holds 2 s, then scrolls at a constant speed
  // (so eight headlines are not faster than one slogan). Hover pauses it; reduced motion keeps it still.
  const TICKER_PX_PER_S = 126; // 35 % slower than the old speed with 8 live headlines (194 px/s)
  let tickerAnim = null;
  function runTicker() {
    const move = $('tickerMove');
    if (tickerAnim) { tickerAnim.cancel(); tickerAnim = null; }
    if (!move.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    requestAnimationFrame(() => {
      const start = move.parentElement.clientWidth * 0.5;
      const width = move.scrollWidth;
      const fadeMs = 700, holdMs = 2000, scrollMs = ((start + width) / TICKER_PX_PER_S) * 1000;
      const total = fadeMs + holdMs + scrollMs;
      const at = (x) => `translateX(${Math.round(x)}px)`;
      if (tickerAnim) tickerAnim.cancel();
      tickerAnim = move.animate([
        { transform: at(start), opacity: 0, offset: 0 },
        { transform: at(start), opacity: 1, offset: fadeMs / total },
        { transform: at(start), opacity: 1, offset: (fadeMs + holdMs) / total },
        { transform: at(-width), opacity: 1, offset: 1 },
      ], { duration: total, iterations: Infinity, easing: 'linear' });
    });
  }
  {
    const track = document.querySelector('.ticker-track');
    track.addEventListener('mouseenter', () => tickerAnim?.pause());
    track.addEventListener('mouseleave', () => tickerAnim?.play());
    track.addEventListener('focusin', () => tickerAnim?.pause());
    track.addEventListener('focusout', () => tickerAnim?.play());
    let t = null;
    addEventListener('resize', () => { clearTimeout(t); t = setTimeout(runTicker, 250); });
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

  const LIVE_EFFECTS = ['chuckle', 'laugh', 'biglaugh', 'applause', 'groan', 'rimshot', 'boo', 'crickets', 'drumroll'];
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
    if (C.providers.locked) {
      setState('error', 'Live talk is for judges on this server: enter the access code under the comedian style box.');
      return;
    }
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
    A.roomStop(); // a constant murmur is the riskiest sound for the microphone
    if ($('optMusic').checked) { A.duck('liveListen'); A.musicStart(); } // only audible under the comedian's voice
    S.liveTurns = 0;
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
      const maxSeconds = cred.maxSeconds || C.liveMaxSeconds || 15;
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
          captions('You are live!', '', `Ask about meetings, traffic, prices… You have ${maxSeconds} seconds.`);
          startLiveCountdown(maxSeconds, tok);
          $('reactStatus').textContent = 'Reactions go straight to the comedian.';
        },
        onDisconnect: () => {
          clearLiveCountdown();
          endTranscript();
          if (S.live) { S.live = null; S.fxQueue = []; speakingUI(false); endLiveAudio(); setState('stopped', 'Live session ended'); }
        },
        onMessage: (m) => {
          const who = m.role || (m.source === 'ai' ? 'agent' : 'user');
          const text = String(m.message || '').replace(/\[[^\]\n]{1,40}\]\s*/g, '').trim(); // audio tags are for the voice only
          logLive('message', { role: who, text });
          if (who === 'agent') captions(text, '', '');
          else captions(undefined, undefined, 'You: ' + text, true);
        },
        onModeChange: ({ mode }) => {
          const wasSpeaking = S.liveMode === 'speaking';
          S.liveMode = mode;
          if (mode === 'speaking' && S.liveWrapAt) S.liveSpokeAfterWrap = true;
          speakingUI(mode === 'speaking');
          app.dataset.listening = mode === 'listening' ? '1' : '0';
          if ($('optMusic').checked) A.duck(mode === 'speaking' ? 'liveTalk' : 'liveListen');
          if (mode === 'listening') { if (wasSpeaking) afterAgentTurn(); else flushFxQueue(); }
        },
        onError: (message) => { console.warn('[NewsFlip] agent error', message); footer('Live agent: ' + message); },
      });
      if (tok !== S.token) { conv.endSession(); return; }
      S.live = conv;
      try { conv.setVolume({ volume: +$('volVoice').value }); } catch (_) { /* older SDK */ }
      setState('live_listening');
    } catch (e) {
      if (e instanceof Cancelled) return;
      endLiveAudio();
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      setState('error', denied
        ? 'Microphone permission denied. Manual reactions and the scripted show still work.'
        : 'Could not start the live comedian: ' + (e.message || e));
    }
  }

  // Talk live is capped at LIVE_MAX_SECONDS (default 15) here. At zero the comedian is asked for a one-line
  // goodbye and the call ends when it finishes (or 8 s later). Backstop: the agent itself hangs up at 60 s
  // (scripts/update-agent-limits.php; ElevenLabs' minimum), so a modified page can't run up the bill.
  function startLiveCountdown(seconds, tok) {
    clearLiveCountdown();
    const end = Date.now() + seconds * 1000;
    let wrapping = false;
    S.liveTimer = setInterval(() => {
      if (tok !== S.token || !S.live) { clearLiveCountdown(); return; }
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left > 0) { $('statusLine').textContent = `Live: ${left} s left`; return; }
      if (!wrapping) {
        wrapping = true;
        $('statusLine').textContent = "Time's up! The comedian is wrapping up…";
        try { S.live.sendContextualUpdate("Time is up. Say one short, funny goodbye line now (under 15 words) and nothing else."); } catch (_) { /* closed */ }
        S.liveWrapAt = Date.now();
        return;
      }
      const since = Date.now() - S.liveWrapAt;
      // Done when the goodbye has been spoken (back to listening after speaking), or after 8 s regardless.
      if ((since > 2500 && S.liveMode === 'listening' && S.liveSpokeAfterWrap) || since > 8000) {
        stopLive("Time's up! Thanks for talking to NewsFlip.").then(() => { if ($('optFx').checked) A.play('applause'); });
      }
    }, 250);
  }
  function clearLiveCountdown() {
    if (S.liveTimer) { clearInterval(S.liveTimer); S.liveTimer = null; }
    S.liveWrapAt = 0; S.liveSpokeAfterWrap = false;
  }

  async function stopLive(msg = 'Live session ended') {
    clearLiveCountdown();
    const conv = S.live;
    S.live = null;
    endTranscript();
    cancelAll();
    endLiveAudio();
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
    S.joke = null; // the first joke of a show has no segue (the intro does that job)
    S.jokesDone = 0; S.outroDone = false; S.earlyPending = false; S.earlyFor = null;
    runShow(tok, true);
    showHints();
  }

  function nextShowJoke() {
    if (S.live || !SHOW_STATES.includes(S.state)) return;
    const tok = newRun();
    runShow(tok, false);
  }

  function stopEverything() {
    if (S.live || S.state === 'live_connecting') { stopLive(); return; }
    stopMusic();
    cancelAll();
    S.prefetch = null;
    setPhase(null);
    setState('stopped', 'Show stopped');
    $('reactStatus').textContent = 'Waiting for the show to begin.';
  }

  $('btnStart').addEventListener('click', startShow);
  $('btnNext').addEventListener('click', nextShowJoke);
  $('btnStop').addEventListener('click', stopEverything);
  // Static demo: the live agent is off (it costs AI credits per minute), so the button tells a joke instead.
  if ($('btnLiveOff')) {
    const LIVE_OFF_JOKES = [
      "They unplugged my mic to save AI credits. I'm a comedian on a budget. 💸",
      "Live talk costs AI credits by the minute. My producers did the math. I lost. 😢",
      "I asked for a live mic. They gave me a budget meeting.",
      "Please insert AI credits to continue… kidding. Mostly. 🪙",
      "They turned me off to save credits. I just wanted to have fun! 🎤",
    ];
    const LIVE_OFF_FX = ['groan', 'crickets', 'rimshot'];
    const btn = $('btnLiveOff'), tip = $('liveOffTip'), idle = tip.textContent;
    let n = 0, hide = null;
    btn.addEventListener('click', () => {
      tip.textContent = LIVE_OFF_JOKES[n % LIVE_OFF_JOKES.length];
      tip.classList.add('say');
      if ($('optFx').checked && S.state === 'idle') A.play(LIVE_OFF_FX[n % LIVE_OFF_FX.length]);
      n++;
      btn.classList.remove('nope'); void btn.offsetWidth; btn.classList.add('nope');
      clearTimeout(hide);
      hide = setTimeout(() => { tip.classList.remove('say'); setTimeout(() => { if (!tip.classList.contains('say')) tip.textContent = idle; }, 250); }, 4200);
    });
  }
  if ($('btnLive')) $('btnLive').addEventListener('click', () => (S.live || S.state === 'live_connecting' ? stopLive() : startLive()));
  document.querySelectorAll('.topic').forEach((b) => b.addEventListener('click', () => selectCategory(b.dataset.category)));
  document.querySelectorAll('.react').forEach((b) => b.addEventListener('click', () => react(b.dataset.reaction)));
  $('styleSelect').addEventListener('change', (e) => { S.style = e.target.value; S.prefetch = null; });
  $('volFx').addEventListener('input', (e) => A.setVolume(+e.target.value));
  $('volMusic').addEventListener('input', (e) => A.setMusicVolume(+e.target.value));
  $('optFx').addEventListener('change', (e) => {
    if (!e.target.checked) A.roomStop();
    else if (SHOW_STATES.includes(S.state)) startMusic();
  });
  $('optMusic').addEventListener('change', (e) => {
    if (!e.target.checked) A.musicStop();
    else if (SHOW_STATES.includes(S.state)) startMusic();
  });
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
  // Public server: judges unlock the paid live features with the access code.
  if ($('accessForm')) $('accessForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('accessMsg').textContent = 'Checking…';
    try {
      await api('api/unlock.php', { code: $('accessCode').value });
      $('accessMsg').textContent = 'Unlocked. Reloading…';
      location.reload();
    } catch (err) { $('accessMsg').textContent = err.message; }
  });

  if ($('qrCode')) try {
    const qr = window.qrcode(0, 'M');
    qr.addData(C.lanUrl);
    qr.make();
    $('qrCode').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { console.warn('[NewsFlip] QR failed', e); }

  // Volume sliders: paint the red fill and show the value.
  document.querySelectorAll('.slider input[type="range"]').forEach((r) => {
    const val = document.createElement('span');
    val.className = 'slider-val';
    val.setAttribute('aria-hidden', 'true');
    r.after(val);
    const paint = () => { const p = Math.round(+r.value * 100); r.style.setProperty('--p', p + '%'); val.textContent = p + '%'; };
    r.addEventListener('input', paint);
    paint();
  });

  // Hints: phase words and option pills are shown at first and for 3 s after Start, then fade (see style.css).
  let hintTimer = null;
  function showHints() {
    app.dataset.hints = '1';
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { app.dataset.hints = '0'; }, 3000);
  }
  $('phases').addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    const ph = $('phases');
    ph.classList.add('peek');
    setTimeout(() => ph.classList.remove('peek'), 3000);
  });
  app.dataset.hints = '1';

  runTicker();
  setState('idle', 'Ready to perform');
})();
