# NewsFlip portfolio video v2: animated scenes + the real app, narrator voice, one soundtrack.
# python3 build2.py wide|square OUT.mp4
import json, os, subprocess, sys
B = '/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo'
V = B + '/v2'
P = __import__('os').path.abspath(__import__('os').path.join(__file__, '..', '..', '..'))  # project root
FMT, OUT = sys.argv[1], sys.argv[2]
SQ = FMT == 'square'
OW, OH = (1080, 1080) if SQ else (1920, 1080)
pre = 's_' if SQ else 'w_'
TMP = f'{B}/build_{FMT}'; os.makedirs(TMP, exist_ok=True)

def run(*a):
    r = subprocess.run(a, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if r.returncode: sys.exit(r.stderr[-2500:])

def segment(rec, start, dur, out, vf):
    d = json.load(open(f'{rec}/rec.json')); fr = d['frames']
    lst = []
    for i, f in enumerate(fr):
        nxt = fr[i + 1]['t'] if i + 1 < len(fr) else start + dur + 1
        a, b = max(f['t'], start), min(nxt, start + dur)
        if b > a: lst.append((f['f'], b - a))
    with open(out + '.txt', 'w') as fh:
        for f, du in lst: fh.write(f"file '{rec}/frames/{f}'\nduration {du:.4f}\n")
        fh.write(f"file '{rec}/frames/{lst[-1][0]}'\n")
    run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', out + '.txt', '-vf', vf + ',format=yuv420p,setsar=1',
        '-t', f'{dur:.3f}', '-r', '30', '-c:v', 'libx264', '-crf', '14', '-preset', 'slow', '-an', out)

title_vf = (f'crop={OW}:{OH}:0:0' if SQ else 'crop=1920:1080:0:2') + ',fps=30'
# scene: (name, duration, narrator file, narrator delay)
SCENES = [('open', 5.0, 'n1', 0.6), ('meet', 6.4, 'n2', 0.5), ('idea', 7.0, 'n3', 0.6), ('clock', 7.6, 'n4', 0.5),
          ('app', None, None, 0), ('result', 5.8, 'n6', 0.5), ('wish', 4.8, 'n7', 0.4), ('bye', 4.4, 'n8', 0.6)]

# The real app: 2880x1626 frames recorded at 2x.
hd = json.load(open(f'{B}/hd/rec.json')); t0 = hd['frames'][0]['t']
CS, CE = 1.0, 19.3
APP = CE - CS
def ease(a, b, v='it'):
    p = f"clip(({v}-{a})/{b - a},0,1)"
    return f"({p}*{p}*(3-2*{p}))"
IN, OUT_, BACK = (1.4, 2.2), (9.4, 10.1), (11.4, 12.3)   # zoom in for the joke, out for the crowd, in for the comeback
if not SQ:
    Z = f"(1+0.5*{ease(*IN)}-0.5*{ease(*OUT_)}+0.5*{ease(*BACK)})"
    cy = f"(760+110*{ease(*BACK)})"
    app_vf = (f"crop=2880:1620:0:3,fps=30,zoompan=z='{Z}':x='max(0,min(iw-iw/zoom,880-iw/zoom/2))'"
              f":y='max(0,min(ih-ih/zoom,{cy}-ih/zoom/2))':d=1:s=1920x1080:fps=30")
else:
    # square: a 1620 px window on the stage, panning right to the reactions for the crowd moment
    px = f"(40+1220*({ease(*OUT_, v='t')}-{ease(*BACK, v='t')}))"
    Z = f"(1+0.3*{ease(*IN)}-0.3*{ease(*OUT_)}+0.3*{ease(*BACK)})"
    cy = f"(760+110*{ease(*BACK)})"
    app_vf = (f"crop=1620:1620:'{px}':3,fps=30,zoompan=z='{Z}':x='max(0,min(iw-iw/zoom,840-iw/zoom/2))'"
              f":y='max(0,min(ih-ih/zoom,{cy}-ih/zoom/2))':d=1:s=1080x1080:fps=30")

start = {}; acc = 0.0
for name, dur, *_ in SCENES:
    dur = APP if name == 'app' else dur
    start[name] = acc; acc += dur
    out = f'{TMP}/seg_{name}.mp4'
    if name == 'app': segment(f'{B}/hd', t0 + CS, APP, out, app_vf)
    else:
        d = json.load(open(f'{V}/{pre}{name}/rec.json'))
        segment(f'{V}/{pre}{name}', d['play'], dur, out, title_vf)
TOTAL = acc
bounds = [start[n] for n, *_ in SCENES[1:]]

with open(f'{TMP}/segs.txt', 'w') as fh:
    for n, *_ in SCENES: fh.write(f"file '{TMP}/seg_{n}.mp4'\n")
run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', f'{TMP}/segs.txt', '-c', 'copy', f'{TMP}/base.mp4')
dw = json.load(open(f'{V}/{pre}wipe/rec.json'))
segment(f'{V}/{pre}wipe', dw['play'], 0.8, f'{TMP}/wipe.mp4', title_vf)

# ---- picture: wipes (green keyed out) at every cut, "THE REAL APP" label at the start of the app part
lab = f'{V}/label_{"s" if SQ else "w"}.png'
vin = ['-i', f'{TMP}/base.mp4', '-i', f'{TMP}/wipe.mp4', '-loop', '1', '-t', '4.2', '-i', lab]
vf = [f'[1:v]colorkey=0x00ff00:0.35:0.08,split={len(bounds)}' + ''.join(f'[w{i}]' for i in range(len(bounds)))]
last = '0:v'
for i, b in enumerate(bounds):
    vf.append(f'[w{i}]setpts=PTS+{b - 0.4:.3f}/TB[ws{i}]')
    vf.append(f'[{last}][ws{i}]overlay=eof_action=pass[o{i}]'); last = f'o{i}'
vf.append(f"[2:v]crop={OW}:{OH}:0:0,format=rgba,fade=in:st=0.4:d=0.3:alpha=1,fade=out:st=3.7:d=0.4:alpha=1,setpts=PTS+{start['app']:.3f}/TB[lab]")
vf.append(f'[{last}][lab]overlay=eof_action=pass,format=yuv420p[vout]')

# ---- sound
S = lambda n: f'{P}/public/assets/sfx/{n}.mp3'
voices, ev = [], []
for name, dur, nf, delay in SCENES:
    if nf: voices.append((f'{V}/voice/{nf}.mp3', start[name] + delay))
for e in hd['log']:
    at = e['t0'] / 1000 - t0
    if not (CS - 0.05 <= at <= CE - 0.5) or 'music' in e['src'] or 'room' in e['src']: continue
    f = P + '/dist/demo' + e['src'].replace('/demo-preview', ''); tt = start['app'] + at - CS
    (voices.append((f, tt)) if e['kind'] == 'media' else ev.append((f, tt, .42, e.get('rate', 1))))
ev += [(S('intro'), start['open'] + 0.05, .5, 1), (S('chuckle-1'), start['meet'] + 4.6, .4, 1),
       (S('chuckle-2'), start['idea'] + 6.2, .4, 1), (S('rimshot'), start['clock'] + 6.9, .55, 1),
       (S('groan'), start['result'] + 1.9, .45, 1), (S('applause'), start['result'] + 4.4, .45, 1),
       (S('applause-2'), start['wish'] + 4.0, .3, 1), (S('rimshot'), start['bye'] + 2.95, .55, 1)]
ain = ['-stream_loop', '-1', '-i', S('music'), '-stream_loop', '-1', '-i', S('room')]
fc, idx = [], 3 + 2   # 0 base video, 1 wipe, 2 label, 3 music, 4 room
def add(f, at, vol, rate, label):
    global idx
    ain.extend(['-i', f]); i = idx; idx += 1
    r = f'asetrate=44100*{rate:.4f},aresample=44100,' if abs(rate - 1) > 0.001 else ''
    fc.append(f'[{i}:a]aformat=sample_rates=44100:channel_layouts=stereo,{r}volume={vol},adelay={int(at * 1000)}:all=1[{label}]')
for k, (f, at) in enumerate(voices): add(f, at, 1.9, 1, f'v{k}')
for k, (f, at, vol, rate) in enumerate(ev): add(f, at, vol, rate, f'e{k}')
tick = "0.45*sin(2*PI*1900*t)*exp(-90*mod(t,0.25))"
fc.append(f"aevalsrc='{tick}|{tick}':s=44100:d=3.6,afade=t=out:st=3.3:d=0.3,adelay={int((start['clock'] + 0.6) * 1000)}:all=1[tick]")
for i, b in enumerate(bounds):  # a soft whoosh under every wipe
    fc.append(f"anoisesrc=d=0.7:c=pink:a=0.35:r=44100,highpass=f=700,lowpass=f=6000,afade=t=in:d=0.35,afade=t=out:st=0.35:d=0.35,"
              f"aformat=channel_layouts=stereo,adelay={int((b - 0.45) * 1000)}:all=1[wh{i}]")
nv = len(voices)
fc.append(''.join(f'[v{k}]' for k in range(nv)) + f'amix=inputs={nv}:normalize=0,apad,asplit=2[vox][vkey]')
fc.append(f'[3:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.30,atrim=0:{TOTAL},afade=t=in:d=0.4,afade=t=out:st={TOTAL - 1.4}:d=1.4[mus]')
fc.append('[mus][vkey]sidechaincompress=threshold=0.02:ratio=8:attack=30:release=450[musd]')
fc.append(f"[4:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.10,atrim=0:{APP},afade=t=in:d=0.5,afade=t=out:st={APP - 0.6}:d=0.6,adelay={int(start['app'] * 1000)}:all=1[room]")
extra = ''.join(f'[e{k}]' for k in range(len(ev))) + ''.join(f'[wh{i}]' for i in range(len(bounds)))
fc.append(f'[musd][room][vox][tick]{extra}amix=inputs={4 + len(ev) + len(bounds)}:normalize=0:duration=first,atrim=0:{TOTAL},loudnorm=I=-15:TP=-1.5:LRA=11[aout]')
run('ffmpeg', '-y', *vin, *ain, '-filter_complex', ';'.join(vf + fc), '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', f'{TOTAL:.3f}', OUT)
print(f'built {OUT} ({FMT}) {TOTAL:.1f}s · voices {nv} · effects {len(ev)}')
for n in start: print(f'  {n:7s} {start[n]:5.1f}s')
