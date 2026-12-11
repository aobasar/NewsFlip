import sys, os, time
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Chrome
c = Chrome('/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo/liveprof', 1440, 900)
tid = c.send('Target.createTarget', {'url': 'about:blank'})['targetId']
s = c.send('Target.attachToTarget', {'targetId': tid, 'flatten': True})['sessionId']
c.send('Page.enable', session=s); c.send('Runtime.enable', session=s)
c.send('Page.navigate', {'url': 'https://www.aobasar.com/projects/NewsFlip/?t=' + str(time.time())}, session=s); time.sleep(3)
ev = lambda js: c.send('Runtime.evaluate', {'expression': js, 'returnByValue': True}, session=s)['result'].get('value')
ev("window.__mac=0; if (window.speechSynthesis) { const o = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = (u) => { __mac++; o(u); }; }")
print('talk lines in page:', ev("Object.values(NF_CONFIG.talk).flat().length"), 'recorded:', ev("Object.values(NF_CONFIG.talk).flat().filter(t => NF_CONFIG.demo.voices[t]).length"))
ev("document.querySelector('.react[data-reaction=laugh]').click()"); time.sleep(2.5)
print('idle:', ev("document.getElementById('app').dataset.state"), '| voice files fetched:', ev("performance.getEntriesByType('resource').filter(e => e.name.includes('/voice/')).length"), '| mac voice:', ev("__mac"))
ev("document.getElementById('btnStart').click()")
t0=time.time(); pressed=False
while time.time()-t0 < 40:
    if not pressed and ev("document.getElementById('app').dataset.state") == 'setup':
        ev("document.querySelector('.react[data-reaction=laugh]').click()"); pressed=True
    if ev("document.getElementById('statusLine').textContent") == 'Heckled!': print('early quip:', ev("document.getElementById('capExtra').textContent")); break
    time.sleep(.3)
time.sleep(4)
print('voice files fetched:', ev("performance.getEntriesByType('resource').filter(e => e.name.includes('/voice/')).length"), '| mac voice:', ev("__mac"))
c.close()
