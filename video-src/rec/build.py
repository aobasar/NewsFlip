# Cuts the recordings into one 1920x1080 video and rebuilds its sound from the logged events.
import json, os, subprocess, sys
B = '/private/tmp/claude-501/s/536931265008/scratchpad/nfvideo'
P = __import__('os').path.abspath(__import__('os').path.join(__file__, '..', '..', '..'))  # project root
OUT = sys.argv[1] if len(sys.argv) > 1 else B + '/newsflip-draft.mp4'
def run(*a):
    r = subprocess.run(a, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if r.returncode: sys.exit(r.stderr[-1500:])

def segment(rec, start, dur, out, vf):
    d = json.load(open(f'{B}/{rec}/rec.json')); fr = d['frames']
    lst = []
    for i, f in enumerate(fr):
        nxt = fr[i + 1]['t'] if i + 1 < len(fr) else start + dur + 1
        a, b = max(f['t'], start), min(nxt, start + dur)
        if b > a: lst.append((f['f'], b - a))
    with open(out + '.txt', 'w') as fh:
        for f, du in lst: fh.write(f"file '{B}/{rec}/frames/{f}'\nduration {du:.4f}\n")
        fh.write(f"file '{B}/{rec}/frames/{lst[-1][0]}'\n")
    run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', out + '.txt', '-vf', vf + ',fps=30,format=yuv420p',
        '-t', f'{dur:.3f}', '-c:v', 'libx264', '-crf', '14', '-preset', 'slow', out)
    return d

title_vf = 'crop=1920:1080:0:2'
segs = []
for name, dur in [('open', 5.0), ('story', 5.0)]:
    d = json.load(open(f'{B}/t_{name}/rec.json'))
    segment(f't_{name}', d['play'], dur, f'{B}/seg_{name}.mp4', title_vf); segs.append((name, dur))

# Real app: 2880x1626 frames (2x). Zoom on the stage for setup + punchline, back out for the crowd.
hd = json.load(open(f'{B}/hd/rec.json')); t0 = hd['frames'][0]['t']
CS, CE = 0.9, 19.4                       # clip start/end, seconds after the recording began
dur_demo = CE - CS
def ease(a, b): return f"(clip((it-{a})/{b-a},0,1)*clip((it-{a})/{b-a},0,1)*(3-2*clip((it-{a})/{b-a},0,1)))"
Z = f"(1+0.5*{ease(1.0,2.0)}-0.5*{ease(9.4,10.2)}+0.5*{ease(11.6,12.5)})"  # in for the joke, out for the crowd, in for the comeback
cx, cy = 880, '(760+110*' + ease(11.6, 12.5) + ')'  # stage captions centre in the 2880x1620 frame (lower for the comeback)
zp = (f"crop=2880:1620:0:3,fps=30,zoompan=z='{Z}':x='max(0,min(iw-iw/zoom,{cx}-iw/zoom/2))':y='max(0,min(ih-ih/zoom,{cy}-ih/zoom/2))'"
      f":d=1:s=1920x1080:fps=30")
segment('hd', t0 + CS, dur_demo, f'{B}/seg_demo.mp4', zp); segs.insert(2, ('demo', dur_demo))
d = json.load(open(f'{B}/t_end/rec.json'))
segment('t_end', d['play'], 4.0, f'{B}/seg_end.mp4', title_vf); segs.append(('end', 4.0))
start = {}; acc = 0.0
for n, du in segs: start[n] = acc; acc += du
total = acc

# Sound: (file, at, volume, rate)
S = lambda n: f'{P}/public/assets/sfx/{n}.mp3'
ev = [(S('chuckle-1'), 1.5, .45, 1), (S('intro'), start['story'] + 2.45, .55, 1),
      (S('applause-2'), start['end'] + 0.1, .35, 1), (S('rimshot'), start['end'] + 1.0, .6, 1)]
voices = []
for e in hd['log']:
    at = e['t0'] / 1000 - t0
    if not (CS - 0.05 <= at <= CE - 0.5) or 'music' in e['src'] or 'room' in e['src']: continue
    f = P + '/dist/demo' + e['src'].replace('/demo-preview', '')
    tt = start['demo'] + at - CS
    if e['kind'] == 'media': voices.append((f, tt))
    else: ev.append((f, tt, .42, e.get('rate', 1)))
inputs = ['-stream_loop', '-1', '-i', S('music'), '-stream_loop', '-1', '-i', S('room')]
fc = []
idx = 3  # 0 = video, 1 = music, 2 = room
def add(f, at, vol, rate, label):
    global idx
    inputs.extend(['-i', f]); i = idx; idx += 1
    r = f'asetrate=44100*{rate:.4f},aresample=44100,' if abs(rate - 1) > 0.001 else ''
    fc.append(f'[{i}:a]aformat=sample_rates=44100:channel_layouts=stereo,{r}volume={vol},adelay={int(at*1000)}:all=1[{label}]')
for k, (f, at) in enumerate(voices): add(f, at, 1.9, 1, f'v{k}')
for k, (f, at, vol, rate) in enumerate(ev): add(f, at, vol, rate, f'e{k}')
# tick-tock under "15 minutes of panic"
fc.append(f"aevalsrc='0.5*sin(2*PI*1900*t)*exp(-90*mod(t,0.25))|0.5*sin(2*PI*1900*t)*exp(-90*mod(t,0.25))':s=44100:d=2.0,adelay=2800:all=1,afade=t=out:st=1.6:d=0.4[tick]")
nv = len(voices)
fc.append(''.join(f'[v{k}]' for k in range(nv)) + f'amix=inputs={nv}:normalize=0,apad[vox]')
fc.append('[vox]asplit=2[vox1][vkey]')
fc.append(f'[1:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.32,atrim=0:{total},afade=t=in:d=0.6,afade=t=out:st={total-1.2}:d=1.2[mus]')
fc.append('[mus][vkey]sidechaincompress=threshold=0.02:ratio=8:attack=40:release=500[musd]')
fc.append(f"[2:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=0.10,atrim=0:{dur_demo},afade=t=in:d=0.5,afade=t=out:st={dur_demo-0.6}:d=0.6,adelay={int(start['demo']*1000)}:all=1[room]")
fc.append('[musd][room][vox1][tick]' + ''.join(f'[e{k}]' for k in range(len(ev))) + f'amix=inputs={4+len(ev)}:normalize=0:duration=first,atrim=0:{total},loudnorm=I=-16:TP=-1.5:LRA=11[aout]')
with open(B + '/segs.txt', 'w') as fh:
    for n, _ in segs: fh.write(f"file '{B}/seg_{n}.mp4'\n")
run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', B + '/segs.txt', '-c', 'copy', B + '/video_only.mp4')
run('ffmpeg', '-y', '-i', B + '/video_only.mp4', *inputs, '-filter_complex', ';'.join(fc), '-map', '0:v', '-map', '[aout]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', f'{total:.3f}', OUT)
print('built', OUT, f'{total:.1f}s', 'voices', len(voices), 'effects', len(ev))
for n in start: print(f'  {n:6s} {start[n]:5.1f}s')
