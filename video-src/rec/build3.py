# NewsFlip portfolio video v3: photo first frame, birth certificate + panic, how-it-works, real app, thanks.
# python3 build3.py wide|square OUT.mp4
import json, os, subprocess, sys
B = '/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo'
V2, V3 = B + '/v2', B + '/v3'
P = __import__('os').path.abspath(__import__('os').path.join(__file__, '..', '..', '..'))  # project root
FMT, OUT = sys.argv[1], sys.argv[2]
SQ = FMT == 'square'
OW, OH = (1080, 1080) if SQ else (1920, 1080)
k = 's' if SQ else 'w'
TMP = f'{B}/build3_{FMT}'; os.makedirs(TMP, exist_ok=True)

def run(*a):
    r = subprocess.run(a, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if r.returncode: sys.exit(r.stderr[-3000:])

def segment(rec, start, dur, out, vf):
    fr = json.load(open(f'{rec}/rec.json'))['frames']; lst = []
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
# (scene, duration, recording dir, narrator file, narrator delay)
SCENES = [('buddies', 8.0, V3, 'a1', .5), ('theme', 7.0, V3, 'a2', .4), ('idea', 6.8, V3, 'a3', .4),
          ('birth', 10.0, V3, 'a4', .5), ('how', 11.2, V3, 'a5', .4), ('app', None, None, 'a6', .15),
          ('result', 5.8, V3, 'a8', .5), ('thanks', 9.9, V3, 'a7', .4)]

hd = json.load(open(f'{B}/hd/rec.json')); t0 = hd['frames'][0]['t']
CS, CE = 0.0, 19.3
APP = CE - CS
def ease(a, b, v='it'):
    p = f"clip(({v}-{a})/{b - a},0,1)"
    return f"({p}*{p}*(3-2*{p}))"
IN, OUT_, BACK = (2.4, 3.2), (10.4, 11.1), (12.4, 13.3)
if not SQ:
    Z = f"(1+0.5*{ease(*IN)}-0.5*{ease(*OUT_)}+0.5*{ease(*BACK)})"
    cy = f"(760+110*{ease(*BACK)})"
    app_vf = (f"crop=2880:1620:0:3,fps=30,zoompan=z='{Z}':x='max(0,min(iw-iw/zoom,880-iw/zoom/2))'"
              f":y='max(0,min(ih-ih/zoom,{cy}-ih/zoom/2))':d=1:s=1920x1080:fps=30")
else:
    px = f"(40+1220*({ease(*OUT_, v='t')}-{ease(*BACK, v='t')}))"
    Z = f"(1+0.3*{ease(*IN)}-0.3*{ease(*OUT_)}+0.3*{ease(*BACK)})"
    cy = f"(760+110*{ease(*BACK)})"
    app_vf = (f"crop=1620:1620:'{px}':3,fps=30,zoompan=z='{Z}':x='max(0,min(iw-iw/zoom,840-iw/zoom/2))'"
              f":y='max(0,min(ih-ih/zoom,{cy}-ih/zoom/2))':d=1:s=1080x1080:fps=30")

start = {}; acc = 0.0
for name, dur, src, *_ in SCENES:
    dur = APP if name == 'app' else dur
    start[name] = acc; acc += dur
    out = f'{TMP}/seg_{name}.mp4'
    if name == 'app': segment(f'{B}/hd', t0 + CS, APP, out, app_vf)
    else:
        d = json.load(open(f'{src}/{k}_{name}/rec.json'))
        segment(f'{src}/{k}_{name}', d['play'], dur, out, title_vf)
TOTAL = acc
bounds = [start[n] for n, *_ in SCENES[1:]]
with open(f'{TMP}/segs.txt', 'w') as fh:
    for n, *_ in SCENES: fh.write(f"file '{TMP}/seg_{n}.mp4'\n")
run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', f'{TMP}/segs.txt', '-c', 'copy', f'{TMP}/base.mp4')
dw = json.load(open(f'{V3}/{k}_wipe/rec.json'))
segment(f'{V3}/{k}_wipe', dw['play'], 0.8, f'{TMP}/wipe.mp4', title_vf)

# ---- picture
A = start['app']
ovl = [(f'{V3}/label_{k}.png', A + 0.1, A + 3.0, True)]                    # label + "My debut. Be nice."
for i, (a, b) in enumerate([(2.6, 7.4), (7.4, 11.0), (11.0, 12.2), (12.2, 19.1)]):
    ovl.append((f'{V3}/steps{i}_{k}.png', A + a, A + b, False))
vin = ['-i', f'{TMP}/base.mp4', '-i', f'{TMP}/wipe.mp4']
for f, *_ in ovl: vin += ['-loop', '1', '-t', f'{TOTAL:.3f}', '-i', f]
vf = [f'[1:v]colorkey=0x00ff00:0.35:0.08,split={len(bounds)}' + ''.join(f'[w{i}]' for i in range(len(bounds)))]
last = '0:v'
for i, b in enumerate(bounds):
    vf.append(f'[w{i}]setpts=PTS+{b - 0.4:.3f}/TB[ws{i}]')
    vf.append(f'[{last}][ws{i}]overlay=eof_action=pass[o{i}]'); last = f'o{i}'
for j, (f, a, b, fades) in enumerate(ovl):
    fx = f',fade=in:st={a:.2f}:d=0.3:alpha=1,fade=out:st={b - 0.3:.2f}:d=0.3:alpha=1' if fades else ''
    vf.append(f'[{2 + j}:v]crop={OW}:{OH}:0:0,format=rgba{fx}[ov{j}]')
    vf.append(f"[{last}][ov{j}]overlay=enable='between(t,{a:.2f},{b:.2f})'[p{j}]"); last = f'p{j}'
vf.append(f'[{last}]format=yuv420p[vout]')
nvin = 2 + len(ovl)

# ---- sound
S = lambda n: f'{P}/public/assets/sfx/{n}.mp3'
X = lambda n: f'{V3}/fx/{n}'
voices, ev = [], []
for name, dur, src, nf, delay in SCENES:
    voices.append((f'{V3}/voice/{nf}.mp3', start[name] + delay))
for e in hd['log']:
    at = e['t0'] / 1000 - t0
    if not (CS - 0.05 <= at <= CE - 0.5) or 'music' in e['src'] or 'room' in e['src']: continue
    f = P + '/dist/demo' + e['src'].replace('/demo-preview', ''); tt = A + at - CS
    (voices.append((f, tt)) if e['kind'] == 'media' else ev.append((f, tt, .42, e.get('rate', 1), 0)))
def at(scene, t, f, vol, dur=0): ev.append((f, start[scene] + t, vol, 1, dur))
at('buddies', .05, S('intro'), .5); at('buddies', 2.25, X('pop.wav'), .6); at('buddies', 2.95, X('pop.wav'), .6)
at('buddies', 3.4, S('chuckle-1'), .35); at('buddies', 5.75, X('pop.wav'), .5)
at('theme', .1, X('bells.mp3'), .5); at('theme', 2.55, X('stamp.mp3'), .9); at('theme', 5.55, X('ding.wav'), .4)
at('theme', 6.1, S('chuckle-2'), .35)
for t in (.6, 1.0, 1.4): at('idea', t, X('marker.mp3'), .6)
at('idea', 2.85, X('boing.mp3'), .7); at('idea', 4.6, X('boing.mp3'), .45); at('idea', 5.1, S('laugh-2'), .4)
for t in (.5, 1.05, 1.6, 2.15, 2.7): at('birth', t, X('typewriter.mp3'), .45, .5)
at('birth', 5.9, X('ticks.wav'), .4); at('birth', 5.95, X('siren.wav'), .35); at('birth', 6.0, X('keyboard.mp3'), .6)
at('birth', 7.15, X('stamp.mp3'), .9); at('birth', 9.2, S('rimshot'), .55)
for t in (1.5, 3.05, 4.85, 6.1): at('how', t, X('ding.wav'), .35)
at('how', 5.0, S('chuckle-2'), .3); at('how', 7.0, S('rimshot'), .4)
for t in (7.4, 7.8, 9.0): at('how', t, X('pop.wav'), .35)
at('result', 1.6, X('scratch.mp3'), .7); at('result', 1.85, X('buzzer.wav'), .45); at('result', 2.2, S('groan'), .35)
at('result', 4.2, X('jackpot.wav'), .45); at('result', 4.4, S('applause'), .45)
at('thanks', .5, S('applause'), .5); at('thanks', 6.3, X('click.mp3'), .9); at('thanks', 6.5, S('crickets'), .4)
at('thanks', 8.4, S('rimshot'), .5)

MUSIC_END = start['thanks'] + 6.3          # the music stops when the lights go out
ain = ['-stream_loop', '-1', '-i', S('music'), '-stream_loop', '-1', '-i', S('room')]
fc, idx = [], nvin + 2
def add(f, t, vol, rate, dur, label):
    global idx
    ain.extend(['-i', f]); i = idx; idx += 1
    r = f'asetrate=44100*{rate:.4f},aresample=44100,' if abs(rate - 1) > 0.001 else ''
    tr = f'atrim=0:{dur},afade=t=out:st={dur - 0.08}:d=0.08,' if dur else ''
    fc.append(f'[{i}:a]aformat=sample_rates=44100:channel_layouts=stereo,{r}{tr}volume={vol},adelay={int(t * 1000)}:all=1[{label}]')
for n, (f, t) in enumerate(voices): add(f, t, 1.9, 1, 0, f'v{n}')
for n, (f, t, vol, rate, dur) in enumerate(ev): add(f, t, vol, rate, dur, f'e{n}')
for i, b in enumerate(bounds):
    fc.append(f"anoisesrc=d=0.7:c=pink:a=0.35:r=44100,highpass=f=700,lowpass=f=6000,afade=t=in:d=0.35,afade=t=out:st=0.35:d=0.35,"
              f"aformat=channel_layouts=stereo,adelay={int((b - 0.45) * 1000)}:all=1[wh{i}]")
nv = len(voices); M, R = nvin, nvin + 1
fc.append(''.join(f'[v{n}]' for n in range(nv)) + f'amix=inputs={nv}:normalize=0,apad,asplit=2[vox][vkey]')
fc.append(f'[{M}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.30,atrim=0:{MUSIC_END:.3f},afade=t=in:d=0.4,afade=t=out:st={MUSIC_END - 0.06:.3f}:d=0.06,apad[mus]')
fc.append('[mus][vkey]sidechaincompress=threshold=0.02:ratio=8:attack=30:release=450[musd]')
fc.append(f"[{R}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.10,atrim=0:{APP},afade=t=in:d=0.5,afade=t=out:st={APP - 0.6}:d=0.6,adelay={int(A * 1000)}:all=1[room]")
extra = ''.join(f'[e{n}]' for n in range(len(ev))) + ''.join(f'[wh{i}]' for i in range(len(bounds)))
fc.append(f'[musd][room][vox]{extra}amix=inputs={3 + len(ev) + len(bounds)}:normalize=0:duration=first,atrim=0:{TOTAL},loudnorm=I=-15:TP=-1.5:LRA=11[aout]')
run('ffmpeg', '-y', *vin, *ain, '-filter_complex', ';'.join(vf + fc), '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-crf', '17', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', f'{TOTAL:.3f}', OUT)
print(f'built {OUT} ({FMT}) {TOTAL:.1f}s · voices {nv} · effects {len(ev)}')
for n in start: print(f'  {n:8s} {start[n]:5.1f}s')
