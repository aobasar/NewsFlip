# Transparent PNG of one scene (for overlays): python3 shot.py out.png url w,h
import sys, os, base64, time
sys.path.insert(0, os.path.dirname(__file__))
from cdp import Chrome
out, url = sys.argv[1], sys.argv[2]; W, H = map(int, sys.argv[3].split(','))
c = Chrome('/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo/shotprof', W, H)
tid = c.send('Target.createTarget', {'url': 'about:blank'})['targetId']
s = c.send('Target.attachToTarget', {'targetId': tid, 'flatten': True})['sessionId']
c.send('Page.enable', session=s)
c.send('Emulation.setDefaultBackgroundColorOverride', {'color': {'r': 0, 'g': 0, 'b': 0, 'a': 0}}, session=s)
c.send('Page.navigate', {'url': url}, session=s); time.sleep(1.5)
open(out, 'wb').write(base64.b64decode(c.send('Page.captureScreenshot', {'format': 'png'}, session=s)['data']))
c.close()
