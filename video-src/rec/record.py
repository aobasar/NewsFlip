# Records the static demo in headless Chrome: screencast frames + a log of every sound with its time.
import sys, os, json, time, base64, shutil
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Chrome
OUT = sys.argv[1]; URL = sys.argv[2]; SECS = float(sys.argv[3]); TOPIC = sys.argv[4]
W, H = map(int, os.environ.get('NF_WIN', '1440,900').split(','))
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT + '/frames')
c = Chrome(OUT + '/profile', W, H)
tid = c.send('Target.createTarget', {'url': 'about:blank'})['targetId']
s = c.send('Target.attachToTarget', {'targetId': tid, 'flatten': True})['sessionId']
c.send('Page.enable', session=s); c.send('Runtime.enable', session=s)
# viewport + scale come from the window size and --force-device-scale-factor
c.send('Page.addScriptToEvaluateOnNewDocument', {'source': open(os.path.dirname(__file__) + '/hook.js').read()}, session=s)
frames = []
def on_frame(p, sid):
    n = len(frames)
    open(f'{OUT}/frames/{n:05d}.jpg', 'wb').write(base64.b64decode(p['data']))
    frames.append({'f': f'{n:05d}.jpg', 't': p['metadata']['timestamp']})
    c.send('Page.screencastFrameAck', {'sessionId': p['sessionId']}, session=sid, wait=False)
c.handlers['Page.screencastFrame'] = on_frame
c.send('Page.navigate', {'url': URL}, session=s)
time.sleep(3 if TOPIC != 'none' else 1.5)
def js(expr):
    r = c.send('Runtime.evaluate', {'expression': expr, 'returnByValue': True, 'awaitPromise': True}, session=s)
    return r.get('result', {}).get('value')
def click(sel):
    box = js(f"(() => {{ const r = document.querySelector({json.dumps(sel)}).getBoundingClientRect(); return [r.x + r.width/2, r.y + r.height/2]; }})()")
    for t in ('mousePressed', 'mouseReleased'):
        c.send('Input.dispatchMouseEvent', {'type': t, 'x': box[0], 'y': box[1], 'button': 'left', 'clickCount': 1}, session=s)
        time.sleep(0.08)
if TOPIC != 'none': js("document.getElementById('optIntro').checked = false")
def screencast(): c.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'everyNthFrame': 1, 'maxWidth': 4000, 'maxHeight': 3000}, session=s)
t_start = time.time(); t_play = None
if TOPIC == 'none':
    js("document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0; })")  # hold the CSS timeline at 0
    screencast(); time.sleep(0.5)
    t_play = js("(() => { document.getAnimations().forEach(a => a.play()); return Date.now() / 1000; })()")
    time.sleep(SECS)
else:
    screencast()
    time.sleep(1.2)
    click(f'.topic[data-category="{TOPIC}"]'); time.sleep(1.0)
    click('#btnStart')
    time.sleep(SECS)
c.send('Page.stopScreencast', session=s)
log = js('window.__nfLog')
json.dump({'frames': frames, 'log': log, 'wallStart': t_start, 'play': t_play}, open(OUT + '/rec.json', 'w'), indent=0)
c.close()
macs = [e for e in log if e['kind'] == 'MACVOICE']
print(f'frames {len(frames)}, sounds {len(log)}, mac voice lines {len(macs)}')
for e in log: print(e['kind'], e.get('src') or e.get('text'), round((e['t0'] / 1000 - frames[0]['t']), 2) if frames else '', 'loop' if e.get('loop') else '')
