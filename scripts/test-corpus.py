"""Run from the Android root after building the adjacent mini program.
Local samples and intermediate detections stay under ignored tmp/.
"""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import subprocess
import zipfile

archive = Path('.codex-attachments/测试曲谱/钢琴谱.zip')
if hashlib.sha256(archive.read_bytes()).hexdigest() != '5853bac437dd76795fcbb82d96a46feca19a7460a93912b1241da7b0771c788c':
    raise SystemExit('样本包已变化，请重新核对编号和人工标注')
root = Path('tmp/omr-corpus')
root.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(archive) as z:
    files = [f for f in z.namelist() if f.lower().endswith('.pdf') and not f.startswith('__MACOSX/')]
    assert len(files) == 30
    for i, name in enumerate(files):
        (root / f'{i:02}.pdf').write_bytes(z.read(name))

env = dict(os.environ, WECHAT_ROOT='../自由钢琴谱小程序')


def events(b):
    return (b['row'], b['beats'], b.get('signature'), b.get('repeat'), b.get('firstEnding'), bool(b.get('continues')),
            sorted((n['m'], round(n['t'], 6), round(n['d'], 6), bool(n.get('grace')), bool(n.get('tie')),
                    n.get('writtenAlter', -99), n.get('roll', -1))
                   for n in b['notes']))


def scan(i):
    file = str(root / f'{i:02}.pdf')
    with open(file + '.log', 'w') as log:
        subprocess.run(['node', '--experimental-strip-types', 'scripts/test-pdf.mjs', '--audit', file],
                       env=env, stdout=log, stderr=subprocess.STDOUT, check=True)
    return check(i)


def check(i):
    file = str(root / f'{i:02}.pdf')
    pages, wx = [json.loads(Path(file + '.' + k + '.json').read_text()) for k in ('android', 'wx')]
    assert pages and len(pages) == len(wx), i
    diff = []
    for j, (a, b) in enumerate(zip(pages, wx), 1):
        assert len(a['bars']) == len(b['bars']) and a['bars'], (i, j)
        for k, (x, y) in enumerate(zip(a['bars'], b['bars']), 1):
            if events(x) != events(y):
                diff.append([j, k])
            for bar in (x, y):
                assert all(21 <= n['m'] <= 108 and n['d'] > 0 and 0 <= n['t'] <= bar['beats'] - n['d'] + 1e-6
                           for n in bar['notes']), (i, j, k)
    bars = [b for p in pages for b in p['bars']]
    return dict(id=i, pages=len(pages), bars=len(bars), heads=sum(len(b['notes']) for b in bars),
                empty=sum(not b['notes'] for b in bars), differences=diff)


with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    rows = list(pool.map(scan, range(len(files))))
(root / 'summary.json').write_text(json.dumps(rows, indent=2))
print({k: sum(r[k] for r in rows) for k in ('pages', 'bars', 'heads', 'empty')})
assert sum(r['pages'] for r in rows) == 165
assert not any(r['differences'] for r in rows), [r for r in rows if r['differences']]


def measure(i, page, bar):
    return json.loads((root / f'{i:02}.pdf.android.json').read_text())[page-1]['bars'][bar-1]


# Checks from the printed pages, independent of agreement between engines.
assert measure(13, 1, 7)['signature'] == '18/8'
assert len(measure(13, 5, 6)['notes']) == 54
assert len(measure(29, 1, 9)['notes']) == 10
assert min(n['m'] for n in measure(20, 2, 10)['notes']) == 26
assert max(n['m'] for n in measure(23, 1, 1)['notes']) == 99
assert [len(measure(23, 7, i)['notes']) for i in (1, 2)] == [51, 44]
# All six empty detections are printed rests, including a fermata in 23.
for score, page, bar in [(7, 4, 16), (13, 6, 12), (23, 4, 11), (24, 7, 10), (24, 7, 11), (24, 7, 12)]:
    assert not measure(score, page, bar)['notes']
assert sum(r['empty'] for r in rows) == 6

# Dense triplets must have equal spacing and keep a complete bass voice.
for score, page, bar, count in [(13, 1, 8, 36), (13, 1, 9, 36), (23, 4, 10, 18)]:
    group = measure(score, page, bar)
    top = [n for n in group['notes'] if n['y'] < group['y'] + group['h']/2]
    assert len(top) == count
    assert all(abs(n['d']-1/6) < 1e-6 and abs(n['t']-k/6) < 1e-6 for k, n in enumerate(top))
assert measure(23, 6, 2)['notes'][0]['m'] == 87
for page, bar, count in [(1, 4, 16), (3, 5, 33), (5, 3, 29), (5, 5, 62), (5, 8, 63), (5, 11, 54)]:
    assert len(measure(20, page, bar)['notes']) == count, ('空心和弦', page, bar)

# The bass clef tail is not a grace note. These three spots previously
# inflated the hollow-chord counts by one each.
for bar, x, y in [(3, 628, 1071), (5, 1329, 1626), (8, 2006, 2181)]:
    assert not any(abs(n['x'] - x) < 8 and abs(n['y'] - y) < 8 for n in measure(20, 5, bar)['notes'])

# Check ledger recovery and stacked voices in the original Android coordinates.
def at(i, page, bar, x, y, tolerance=6):
    notes = [n for n in measure(i, page, bar)['notes']
             if abs(n['x']-x) < tolerance and abs(n['y']-y) < tolerance]
    assert len(notes) == 1, (i, page, bar, x, y)
    return notes[0]


for x, y in [(1109, 1752), (1191, 1726), (1293, 1752)]:
    at(7, 3, 10, x, y)
for x, y in [(1125, 543), (1200, 563), (1261, 583)]:
    assert at(5, 5, 1, x, y)['d'] == 0.125
for y in (738, 758, 778, 798):
    assert at(5, 3, 1, 358, y)['t'] == 0
assert at(29, 3, 8, 1649, 2709)['m'] == 73
for bar, x, y, pitch in [(5, 744, 1552, 64), (8, 1786, 1915, 93)]:
    note = at(20, 5, bar, x, y)
    assert note['m'] == pitch and note['d'] == 0.125
assert len(measure(29, 4, 5)['notes']) == 14
assert at(15, 3, 1, 417, 921)['m'] == 55
assert max(n['m'] for n in measure(15, 3, 1)['notes']) >= 95
for y, pitch in [(1918, 45), (1938, 42), (1957, 38)]:
    note = at(5, 3, 8, 1016, y)
    assert (note['m'], note['t'], note['d']) == (pitch, 0, 1)
note = at(5, 5, 1, 1090, 444)
assert (note['m'], note.get('writtenAlter'), note['t'], note['d']) == (84, 1, 2.625, 0.125)
# Hand-checked against the supplied La Campanella scan.
def check_groups(page, index, groups):
    bar = measure(23, page, index)
    top = [n for n in bar['notes'] if n['y'] < bar['y'] + bar['h']/2]
    bass = [n for n in bar['notes'] if n['y'] >= bar['y'] + bar['h']/2]
    assert len(top) == sum(groups), (page, index, len(top))
    assert set(n['t'] for n in bass) == {0, 1.5}, (page, index)
    offset = 0
    for pulse, length in enumerate(groups):
        step = 1.5 / length
        for i, n in enumerate(top[offset:offset+length]):
            assert abs(n['t'] - (pulse*1.5 + i*step)) < 1e-6 and abs(n['d']-step) < 1e-6, (page, index, i)
        offset += length


for i, groups in [(1, (16, 15)), (3, (16, 15)), (4, (17, 15)), (5, (17, 24))]:
    check_groups(6, i, groups)
check_groups(9, 1, (24, 22))
regular = measure(23, 6, 2)
assert not any(n.get('grace') for n in regular['notes'])
split = regular['y'] + regular['h']/2
assert [(n['t'], n['d']) for n in regular['notes'] if n['y'] < split] == (
    [(0, 0.5)] + [(0.5 + i/8, 0.125) for i in range(20)])
assert [(n['t'], n['d']) for n in regular['notes'] if n['y'] >= split] == (
    [(0, 0.5)]*2 + [(2, 0.5)]*3 + [(2.5, 0.5)]*3)
assert [n['t'] for n in measure(23, 1, 4)['notes']] == [0, 0] + [1+i/4 for i in range(8)]
assert [n['t'] for n in measure(23, 9, 2)['notes']] == [i/12 for i in range(13)]
assert min(n['t'] for n in measure(23, 9, 3)['notes']) == 0.25
subprocess.run(['node', '--experimental-strip-types', 'scripts/check-campanella.mjs', str(root / '23.pdf')],
               check=True, env=env)

# Check the continuation, the change to alternating layers and repeated
# sixteenths, independent of the number of notes detected on the other staff.
for page, bar, second_count in [(6, 6, 24), (7, 1, 24), (7, 2, 20)]:
    group = measure(23, page, bar)
    top = [n for n in group['notes'] if n['y'] < group['y'] + group['h']/2]
    assert len(top) == 24 + second_count
    for i, n in enumerate(top):
        t = i/16 if i < 24 else 1.5 + (i-24)*1.5/second_count
        assert abs(n['t']-t) < 1e-6, (page, bar, i)
        # At the change to opposing beams each layer holds to its own next
        # attack. The last note of a pulse stops at the pulse boundary.
        alternating = page == 7 and (bar == 2 or i >= 24)
        step = 1/16 if i < 24 else 1.5/second_count
        slots = 2 if alternating and i not in (23, len(top)-1) else 1
        assert abs(n['d'] - slots*step) < 1e-6, (page, bar, i)
    assert abs(top[-1]['t']+top[-1]['d']-3) < 1e-6
for bar in range(5, 12):
    group = measure(23, 1, bar)
    top = [n for n in group['notes'] if n['y'] < group['y'] + group['h']/2]
    assert [(n['t'], n['d']) for n in top] == [(i/4, 0.25) for i in range(12)], bar

# Reduced accidentals, including naturals and sharps near the octave bracket.
for x, pitch in [(500, 77), (616, 81), (705, 84), (854, 89), (973, 93), (1031, 95),
                 (1196, 102), (1257, 97), (1422, 90), (1453, 88)]:
    assert [n['m'] for n in measure(23, 9, 1)['notes'] if abs(n['x'] - x) <= 4] == [pitch], x
for page, index, count in [(1,13,2), (1,14,3), (1,15,2), (2,1,2), (2,2,3)]:
    assert sum(bool(n.get('grace')) for n in measure(23, page, index)['notes']) == count
for index in (7, 8, 9):
    notes = measure(26, 7, index)['notes']
    ornaments = [n for n in notes if n.get('grace')]
    assert len(ornaments) == 3
    assert all(abs(a['t']+a['d']-b['t']) < 1e-6 for a,b in zip(ornaments, ornaments[1:]))
    assert any(not n.get('grace') and abs(n['t']-ornaments[-1]['t']-ornaments[-1]['d']) < 1e-6 for n in notes)
# A double sharp is neither an augmentation dot nor an extra chord tone.
for page, index in [(9, 11), (10, 4), (10, 5), (10, 6), (11, 1), (11, 5), (11, 6)]:
    group = measure(23, page, index)
    expected = {i/4 for i in range(12)}
    if (page, index) in [(9, 11), (10, 4)]:
        expected.remove(0.25)
    assert {n['t'] for n in group['notes']} == expected, (page, index)
    assert all(n['d'] in (0.25, 0.5) for n in group['notes'])
for index, count in [(5, 51), (6, 52)]:
    assert len(measure(23, 11, index)['notes']) == count
assert all(sum(n['t'] == i/4 for n in measure(23, 10, 5)['notes']) == 4 for i in range(12))
print('双端事件与分类抽查通过')
