import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firstPassBeat, measureAt, timeline, type Bar, type Note } from '../src/model.ts'
import { noteAt } from '../src/noteHit.ts'

function head(x: number, y: number, m: number, t = 0): Note {
  return { x, y, m, t, d: 0.5 }
}
function bar(x: number, notes: Note[], repeat?: string): Bar {
  return { x, y: 100, w: 400, h: 150, row: 0, beats: 4, notes, repeat }
}

test('Tap the nearest individual chord tone or adjacent fast note, on the indicated page', () => {
  const notes = [head(200, 164, 69), head(200, 171, 67), head(209, 169, 68, 0.25)]
  const next = head(200, 164, 81)
  const { entries } = timeline([{ bars: [bar(100, notes)] }, { bars: [bar(100, [next])] }])
  const tap = (x: number, y: number, page = 0) => noteAt(entries, page, { x, y }, 1000, 500)
  assert.equal(tap(201, 165)?.note, notes[0])
  assert.equal(tap(201, 170)?.note, notes[1])
  assert.equal(tap(207, 170)?.note.t, 0.25)
  assert.equal(tap(200, 164, 1)?.note, next)
})

test('Touch allowance scales with the rendered page and keeps bar whitespace available', () => {
  const note = head(200, 130, 60)
  const { entries } = timeline([{ bars: [bar(100, [note])] }])
  const tap = (x: number, width: number) => noteAt(entries, 0, { x, y: 130 }, 1000, width)
  assert.equal(tap(218, 500)?.note, note)
  assert.equal(tap(218, 1500), undefined)
  assert.equal(tap(200, 0), undefined)
  assert.equal(tap(360, 500), undefined)
  assert.equal(measureAt(entries, 0, { x: 360, y: 130 }), entries[0])
})

test('Corrected pitches, added notes and tied heads remain selectable, muted and invalid notes do not', () => {
  const notes = [
    { ...head(150, 180, 61), changed: true },
    { ...head(210, 170, 64, 1), added: true },
    { ...head(285, 170, 64, 1.5), tie: true },
    { ...head(350, 170, 69, 2), mute: true },
    head(430, 170, 72, 4),
  ]
  const { entries } = timeline([{ bars: [bar(100, notes)] }])
  for (const n of notes) {
    assert.equal(noteAt(entries, 0, n, 1000, 800)?.note, n.mute || n.t === 4 ? undefined : n)
  }
})

test('Repeated measures resolve to the active pass even across a page boundary', () => {
  const left = head(120, 150, 60)
  const right = head(300, 155, 64)
  const { entries } = timeline([{ bars: [bar(100, [left], 'LEFT')] }, { bars: [bar(100, [right], 'RIGHT')] }])
  assert.equal(noteAt(entries, 1, right, 1000, 720)?.entry, entries[1])
  assert.equal(noteAt(entries, 1, right, 1000, 720, entries[2])?.entry, entries[3])
  assert.equal(noteAt(entries, 0, left, 1000, 720, entries[3])?.entry, entries[2])
  assert.equal(noteAt(entries, 0, left, 1000, 720, entries[2])?.entry, entries[2])
})

test('跨页长小节保留同一编号，重奏和点选按谱面位置区分', () => {
  const open = { ...bar(100, [head(200, 170, 64)], 'LEFT'), continues: true }
  const end = bar(100, [head(240, 170, 72)], 'RIGHT')
  const next = bar(500, [head(600, 170, 60)])
  const { entries } = timeline([{ bars: [open] }, { bars: [end, next] }])
  assert.deepEqual(
    entries.map((e) => e.number),
    [1, 1, 1, 1, 2],
  )
  assert.equal(firstPassBeat(entries, 5), 5)
  assert.equal(firstPassBeat(entries, 13), 5)
  assert.equal(noteAt(entries, 1, end.notes[0], 1000, 720, entries[2])?.entry, entries[3])
  assert.equal(noteAt(entries, 0, open.notes[0], 1000, 720, entries[3])?.entry, entries[2])
})
