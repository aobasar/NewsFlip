# Minimal Chrome DevTools client over --remote-debugging-pipe (no network port, stdlib only).
import json, os, subprocess, threading, queue, base64, time

class Chrome:
    def __init__(self, profile, w, h):
        r_in, w_in = os.pipe()    # we write -> chrome reads (fd 3)
        r_out, w_out = os.pipe()  # chrome writes (fd 4) -> we read
        def pre():  # child: fd 3 = commands in, fd 4 = replies out (dup via temporaries, then clear close-on-exec)
            a, b = os.dup(r_in), os.dup(w_out)
            os.dup2(a, 3); os.dup2(b, 4)
            os.set_inheritable(3, True); os.set_inheritable(4, True)
        self.p = subprocess.Popen([
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '--headless=new', '--remote-debugging-pipe', f'--user-data-dir={profile}',
            '--no-first-run', '--force-device-scale-factor=' + os.environ.get('NF_DSF', '1.3334'), '--no-default-browser-check', '--mute-audio',
            '--autoplay-policy=no-user-gesture-required', f'--window-size={w},{h}', 'about:blank'],
            preexec_fn=pre, close_fds=False, stdout=subprocess.DEVNULL, stderr=open(profile + ".log", "w"))
        os.close(r_in); os.close(w_out)
        self.wf = os.fdopen(w_in, 'wb', buffering=0); self.rf = os.fdopen(r_out, 'rb', buffering=0)
        self.id = 0; self.waiters = {}; self.handlers = {}; self.lock = threading.Lock()
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        buf = b''
        while True:
            chunk = self.rf.read(1 << 20)
            if not chunk: return
            buf += chunk
            while b'\0' in buf:
                msg, buf = buf.split(b'\0', 1)
                m = json.loads(msg)
                if 'id' in m and m['id'] in self.waiters: self.waiters.pop(m['id']).put(m)
                elif 'method' in m:
                    h = self.handlers.get(m['method'])
                    if h: threading.Thread(target=h, args=(m.get('params', {}), m.get('sessionId')), daemon=True).start()

    def send(self, method, params=None, session=None, wait=True, timeout=60):
        with self.lock:
            self.id += 1; i = self.id
            q = queue.Queue(); self.waiters[i] = q
            m = {'id': i, 'method': method, 'params': params or {}}
            if session: m['sessionId'] = session
            self.wf.write(json.dumps(m).encode() + b'\0')
        if not wait: return None
        r = q.get(timeout=timeout)
        if 'error' in r: raise RuntimeError(f"{method}: {r['error']}")
        return r.get('result', {})

    def close(self):
        try: self.send('Browser.close', wait=False)
        except Exception: pass
        try: self.p.wait(5)
        except Exception: self.p.kill()
