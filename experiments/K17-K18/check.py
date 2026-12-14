import csv
from pathlib import Path
root = Path(__file__).resolve().parent
def read(name):
    with (root/name).open(encoding='utf8') as f:
        return list(csv.DictReader(f))
calls = read('calls.csv')
chars = []
totals = []
net = []
for row in read('results.csv'):
    r = {k:int(v) for k,v in row.items() if v.isdigit()}
    assert r['lead'] + r['worker'] == r['total']
    assert r['total'] - r['output'] - r['wout'] == r['context']
    assert r['total'] - r['cached'] - r['wcache'] == r['noncached']
    if row['comparison'] != 'included':
        continue
    c = [x for x in calls if x['run']==row['run']]
    assert len(c)==r['tools'] and r['work']==r['correct']==2
    chars.append(sum(int(x['characters']) for x in c))
    totals.append(r['total'])
    net.append(r['noncached'])
    print(row['run'],r['ms'],chars[-1],totals[-1],net[-1])
assert chars == [25055,1416]
assert sum(int(x['step_updates_in_native_stream'] or 0) for x in calls)==109
print('Returned character reduction %.2f%%' % (100*(1-chars[1]/chars[0])))
print('Token delta including cached reads:',totals[1]-totals[0])
print('Token delta excluding reported cached reads:',net[1]-net[0])
