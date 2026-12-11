# Click the joke Talk live button on the live demo and screenshot the bubble: python3 clickshot.py out.png url
import sys, os, base64, time, json
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Chrome
out, url = sys.argv[1], sys.argv[2]
c = Chrome('/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo/shotprof2', 1440, 900)
tid = c.send('Target.createTarget', {'url': 'about:blank'})['targetId']
s = c.send('Target.attachToTarget', {'targetId': tid, 'flatten': True})['sessionId']
c.send('Page.enable', session=s); c.send('Runtime.enable', session=s)
c.send('Page.navigate', {'url': url + '?nocache=' + str(time.time())}, session=s); time.sleep(2.5)
ev = lambda js: c.send('Runtime.evaluate', {'expression': js, 'returnByValue': True}, session=s)['result'].get('value')
print('button:', ev("!!document.getElementById('btnLiveOff')"))
ev("document.getElementById('btnLiveOff').click()"); time.sleep(0.6)
print('bubble:', ev("document.getElementById('liveOffTip').textContent"), ev("getComputedStyle(document.getElementById('liveOffTip')).opacity"))
r = ev("JSON.stringify(document.getElementById('btnLiveOff').getBoundingClientRect())")
b = json.loads(r)
clip = {'x': max(0, b['x'] - 260), 'y': max(0, b['y'] - 120), 'width': 640, 'height': 200, 'scale': 1}
open(out, 'wb').write(base64.b64decode(c.send('Page.captureScreenshot', {'format': 'png', 'clip': clip}, session=s)['data']))
ev("document.getElementById('btnLiveOff').click()"); time.sleep(0.3)
print('second:', ev("document.getElementById('liveOffTip').textContent"))
c.close()
