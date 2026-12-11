// Logs every sound the page starts (file + start/stop time), so the video's audio can be rebuilt exactly.
(() => {
  const log = window.__nfLog = [];
  const now = () => Date.now();
  const of = window.fetch;
  window.fetch = async (...a) => {
    const url = new URL(typeof a[0] === 'string' ? a[0] : a[0].url, location.href).pathname;
    const r = await of(...a);
    const ob = r.blob.bind(r), oa = r.arrayBuffer.bind(r);
    r.blob = async () => { const b = await ob(); b.__src = url; return b; };
    r.arrayBuffer = async () => { const b = await oa(); try { Object.defineProperty(b, '__src', { value: url }); } catch (_) {} srcOfAB.set(b, url); return b; };
    return r;
  };
  const srcOfAB = new WeakMap(), srcOfBuf = new WeakMap(), objSrc = new Map();
  const oc = URL.createObjectURL;
  URL.createObjectURL = (o) => { const u = oc(o); if (o && o.__src) objSrc.set(u, o.__src); return u; };
  const op = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const src = objSrc.get(this.src) || this.src;
    const e = { kind: 'media', src, t0: now(), vol: this.volume };
    log.push(e);
    const end = () => { if (!e.t1) e.t1 = now(); };
    this.addEventListener('ended', end); this.addEventListener('pause', end);
    return op.call(this);
  };
  const AC = window.AudioContext || window.webkitAudioContext;
  const od = AC.prototype.decodeAudioData;
  AC.prototype.decodeAudioData = function (ab, ok, bad) {
    const src = srcOfAB.get(ab);
    return od.call(this, ab, (buf) => { srcOfBuf.set(buf, src); ok && ok(buf); }, bad)
      .then((buf) => { if (buf) srcOfBuf.set(buf, src); return buf; });
  };
  const os = AudioBufferSourceNode.prototype.start, ost = AudioBufferSourceNode.prototype.stop;
  AudioBufferSourceNode.prototype.start = function (...a) {
    const e = { kind: 'buf', src: srcOfBuf.get(this.buffer) || '(synth)', t0: now(), rate: this.playbackRate.value, loop: this.loop };
    this.__e = e; log.push(e);
    this.addEventListener('ended', () => { if (!e.t1) e.t1 = now(); });
    return os.apply(this, a);
  };
  AudioBufferSourceNode.prototype.stop = function (...a) {
    if (this.__e && !this.__e.t1) this.__e.stopAt = now() + (a[0] ? Math.max(0, (a[0] - this.context.currentTime) * 1000) : 0);
    return ost.apply(this, a);
  };
  const ospeak = window.speechSynthesis && speechSynthesis.speak.bind(speechSynthesis);
  if (ospeak) speechSynthesis.speak = (u) => { log.push({ kind: 'MACVOICE', text: u.text, t0: now() }); return ospeak(u); };
})();
