import sys, os, time
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Chrome
url = sys.argv[1]
c = Chrome('/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo/talkprof', 1440, 900)
tid = c.send('Target.createTarget', {'url': 'about:blank'})['targetId']
s = c.send('Target.attachToTarget', {'targetId': tid, 'flatten': True})['sessionId']
c.send('Page.enable', session=s); c.send('Runtime.enable', session=s)
c.send('Page.navigate', {'url': url}, session=s); time.sleep(2)
ev = lambda js: c.send('Runtime.evaluate', {'expression': js, 'returnByValue': True}, session=s)['result'].get('value')
snap = lambda tag: print(f"{tag:10s} state={ev('document.getElementById(\"app\")?.dataset.state || document.body.dataset.state')!s:18} status={ev('document.getElementById(\"statusLine\").textContent')!r} extra={ev('document.getElementById(\"capExtra\").textContent')!r} react={ev('document.getElementById(\"reactStatus\").textContent')!r}")
ev("document.getElementById('optVoice').checked=false; document.getElementById('optVoice').dispatchEvent(new Event('change'))")
ev("window.__errs=[]; addEventListener('error', e => __errs.push(e.message)); addEventListener('unhandledrejection', e => __errs.push(String(e.reason)))")
snap('start')
ev("document.querySelector('.react[data-reaction=laugh]').click()"); time.sleep(1.2); snap('idle-1')
time.sleep(9); snap('idle-1b')
ev("document.querySelector('.react[data-reaction=boo]').click()"); time.sleep(1.2); snap('idle-2')
time.sleep(10); ev("document.querySelector('.react[data-reaction=laugh]').click()"); time.sleep(.5); snap('idle-3')
ev("document.getElementById('optAuto').checked=true; document.getElementById('optAutoReact') && (document.getElementById('optAutoReact').checked=true)")
ev("document.getElementById('btnStart').click()")
seen=set(); t0=time.time(); pressed=0
while time.time()-t0 < 150:
    st = ev("document.getElementById('app').dataset.state"); ex = ev("document.getElementById('capExtra').textContent")
    if st == 'setup' and pressed < 2 and ('setup', pressed) not in seen:
        seen.add(('setup', pressed)); ev("document.querySelector('.react[data-reaction=laugh]').click()"); pressed += 1; snap('early-press')
    key=(st, ex[:40])
    if key not in seen: seen.add(key); snap('show')
    if ev("document.getElementById('statusLine').textContent") == 'Press Next for an encore': break
    time.sleep(.4)
snap('end'); print('errors:', ev('JSON.stringify(__errs)'))
c.close()
