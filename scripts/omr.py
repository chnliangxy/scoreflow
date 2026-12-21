"""Combine Audiveris note locations with MusicXML timing, keeping original page pixels."""
import sys, json, zipfile
from collections import Counter
from fractions import Fraction
import xml.etree.ElementTree as ET

def parse(stem):
    with zipfile.ZipFile(stem + '.omr') as f:
        sheet = ET.fromstring(f.read('sheet#1/sheet#1.xml'))
    with zipfile.ZipFile(stem + '.mxl') as f:
        music = ET.fromstring(f.read(next(n for n in f.namelist() if not n.startswith('META-INF/') and n.endswith('.xml'))))
    if len(music.findall('part')) != 1:
        raise ValueError("Expected a single piano part")
    measures = iter(music.findall('part/measure'))
    line = int(sheet.find('scale/interline').get('main'))
    width, height = [int(sheet.find('picture').get(k)) for k in ('width','height')]
    bars = []
    div = 4
    # On continuation pages the time signature is often omitted.
    durations = Counter(float(Fraction(stack.get('duration')))*4 for stack in sheet.findall('.//stack') if stack.get('duration') and stack.get('special') != 'PICKUP')
    meter = durations.most_common(1)[0][0] if durations else 4
    for row, system in enumerate(sheet.findall('.//system')):
        staffs = system.findall('part/staff')
        if not staffs:
            continue
        staff_ids = [s.get('id') for s in staffs]
        y = min(int(p.get('y')) for p in staffs[0].findall('lines/line/point')) - 3*line
        bottom = max(int(p.get('y')) for p in staffs[-1].findall('lines/line/point')) + 3*line
        heads = []
        for h in system.findall('.//head'):
            bounds = h.find('bounds')
            if bounds is None or h.get('staff') not in staff_ids:
                continue
            x0, y0, w, hh = [int(bounds.get(k)) for k in ('x','y','w','h')]
            heads.append((x0+w//2,y0+hh//2,staff_ids.index(h.get('staff'))+1,float(h.get('pitch',0))))
        for stack in system.findall('stack'):
            measure = next(measures, None)
            if measure is None:
                break
            left, right = [int(stack.get(k)) for k in ('left','right')]
            cursor = prev = end = 0
            notes = []
            for el in measure:
                if el.tag == 'attributes':
                    div = int(el.findtext('divisions',str(div)))
                    if el.find('time/beats') is not None:
                        meter = int(el.findtext('time/beats')) * 4 / int(el.findtext('time/beat-type'))
                    continue
                if el.tag not in ('backup','forward','note'):
                    continue
                dur = int(el.findtext('duration','0')) / div
                if el.tag != 'note':
                    cursor += dur * (-1 if el.tag=='backup' else 1)
                    continue
                if el.find('chord') is None:
                    prev = cursor
                    cursor += dur
                    end = max(cursor,end)
                pitch = el.find('pitch')
                if pitch is None:
                    continue
                step, octave = 'CDEFGAB'.index(pitch.findtext('step')), int(pitch.findtext('octave'))
                midi = (octave+1)*12 + [0,2,4,5,7,9,11][step] + int(float(pitch.findtext('alter','0')))
                staff = int(el.findtext('staff','1'))
                x = left + float(el.get('default-x',0))*line/10 + line*.55
                target = (34 if staff == 1 else 22) - (octave*7 + step)
                choices = [h for h in heads if left-line/2 <= h[0] < right+line/2 and h[2]==staff]
                if not choices:
                    continue
                head = min(choices,key=lambda h:abs(h[0]-x)+min(4,abs(h[3]-target))*line*.45)
                heads.remove(head)
                note = dict(x=head[0],y=head[1],m=midi,t=round(max(0,prev),4),d=round(dur or 0.12,4))
                if el.find('tie[@type="stop"]') is not None:
                    note['tie'] = True
                notes.append(note)
            if not notes and measure.get('implicit') == 'yes':
                continue
            beats = end if measure.get('implicit') == 'yes' or not meter else meter
            if notes and end > beats + 0.001:
                for n in notes:
                    if n['t'] >= beats:
                        n['t'] = min(beats-.125, round((n['x']-left)/(right-left)*beats*4)/4)
            bar = dict(x=left,y=y,w=right-left,h=bottom-y,row=row,beats=beats or 4,notes=sorted(notes,key=lambda a:a['x']))
            if stack.get('repeat'):
                bar['repeat'] = stack.get('repeat')
            bars.append(bar)
    if not any(bar['notes'] for bar in bars):
        raise ValueError('No notes')
    return dict(w=width,h=height,bars=bars)

if __name__=='__main__':
    print(json.dumps(parse(sys.argv[1]),separators=(',',':')))
