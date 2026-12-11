import sys, os, time, base64, json
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Chrome
out, url, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
c = Chrome('/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo/cardprof', w, h)
tid = c.send('Target.createTarget', {'url': 'about:blank'})['targetId']
s = c.send('Target.attachToTarget', {'targetId': tid, 'flatten': True})['sessionId']
c.send('Page.enable', session=s); c.send('Runtime.enable', session=s)
c.send('Page.navigate', {'url': url}, session=s); time.sleep(2)
sys_sel = os.environ.get('SEL', '.bottom-card')
ev = lambda js: c.send('Runtime.evaluate', {'expression': js, 'returnByValue': True}, session=s)['result'].get('value')
b = json.loads(ev("JSON.stringify(document.querySelector('" + sys_sel + "').getBoundingClientRect())"))
clip = {'x': b['x']-10, 'y': b['y']-10, 'width': b['width']+20, 'height': b['height']+20, 'scale': 1}
open(out, 'wb').write(base64.b64decode(c.send('Page.captureScreenshot', {'format': 'png', 'clip': clip, 'captureBeyondViewport': True}, session=s)['data']))
c.close()
