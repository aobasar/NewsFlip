import json, sys
d = json.load(open(sys.argv[1] + '/rec.json')); t = d['play'] + float(sys.argv[2])
best = [f for f in d['frames'] if f['t'] <= t][-1]
print(sys.argv[1] + '/frames/' + best['f'])
