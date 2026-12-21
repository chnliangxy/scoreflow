import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { measureAt, timeline, atBeat, isBlack, nameOf, type Bar, type Page } from '../src/model.ts'
import { Follower } from '../src/follow.ts'
function bar(m: number, repeat?: string): Bar {
  return { beats: 1, notes: [{ x: 1, y: 1, m, t: 0, d: 1 }], x: 0, y: 0, w: 10, h: 10, row: 0, repeat }
}
test('Piano range and black keys', () => {
  assert.equal(nameOf(21), 'A0')
  assert.equal(nameOf(108), 'C8')
  assert.equal(Array.from({ length: 88 }, (_, i) => 21 + i).filter(isBlack).length, 36)
})
test('Backwards repeat, page change and binary search', () => {
  const { entries, attacks, total } = timeline([
    { bars: [bar(60, 'LEFT'), bar(62, 'RIGHT')] },
    { bars: [bar(67)] },
  ])
  assert.equal(total, 5)
  assert.deepEqual(
    attacks.map((a) => a.notes[0].m),
    [60, 62, 60, 62, 67],
  )
  assert.equal(atBeat(entries, 3.99, (e) => e.start)?.page, 0)
  assert.equal(atBeat(entries, 4, (e) => e.start)?.page, 1)
})
test('A tied note sustains, muted notes do not play or get followed', () => {
  const first = bar(60),
    second = bar(60),
    last = bar(62)
  second.notes[0].tie = true
  last.notes[0].mute = true
  const { attacks } = timeline([{ bars: [first, second, last] }])
  assert.equal(attacks.length, 1)
  assert.equal(attacks[0].notes[0].d, 2)
  assert.equal(first.notes[0].d, 1)
})
test('Silence, sustained pitches and unrelated pitches cannot advance the cursor', () => {
  const { attacks } = timeline([{ bars: [bar(69), bar(69)] }, { bars: [bar(72)] }])
  const follow = new Follower(attacks, 0)
  const fft = new Float32Array(4096).fill(-100)
  follow.frame(fft, 1, 0 - 0.032)
  assert.equal(follow.frame(fft, 1, 0), undefined)
  fft[440] = -10
  follow.frame(fft, 1, 0.3 - 0.032)
  assert.equal(follow.frame(fft, 1, 0.3)?.at, 0)
  follow.frame(fft, 1, 10 - 0.032)
  assert.equal(follow.frame(fft, 1, 10), undefined)
  fft.fill(-100)
  fft[330] = -12
  follow.frame(fft, 1, 11 - 0.032)
  assert.equal(follow.frame(fft, 1, 11), undefined)
  fft.fill(-100)
  fft[440] = -10
  follow.frame(fft, 1, 12 - 0.032)
  assert.equal(follow.frame(fft, 1, 12)?.at, 1)
  fft.fill(-100)
  fft[523] = -14
  follow.frame(fft, 1, 13 - 0.032)
  assert.equal(follow.frame(fft, 1, 13)?.entry.page, 1)
})
test(
  'Local example note coordinates and durations are usable on all four pages',
  { skip: !existsSync('output/sample/river.json') },
  () => {
    const pages: Page[] = JSON.parse(readFileSync('output/sample/river.json', 'utf8')).pages
    assert.equal(pages.length, 4)
    for (const p of pages) {
      assert.ok(p.bars.length)
      for (const b of p.bars) {
        for (const n of b.notes) {
          assert.ok(n.m >= 21 && n.m <= 108 && n.d > 0 && n.t >= 0 && n.t < b.beats)
          assert.ok(n.x >= b.x && n.x < b.x + b.w && n.y >= b.y && n.y < b.y + b.h)
        }
      }
    }
    const { entries, attacks } = timeline(pages)
    for (const entry of entries) {
      const { page, bar } = entry
      const center = { x: bar.x + bar.w / 2, y: bar.y + bar.h / 2 }
      assert.equal(measureAt(entries, page, center)?.bar, bar)
      assert.equal(measureAt(entries, page, center, entry)?.start, entry.start)
    }
    assert.equal(measureAt(entries, 0, { x: 240, y: 740 })?.number, 1)
    assert.equal(entries.find((e) => e.page === 1)?.start, 56)
    assert.equal(entries.find((e) => e.page === 2)?.number, 23)
    assert.equal(entries.find((e) => e.page === 3)?.number, 33)
    assert.deepEqual(attacks[0].notes.map((n) => n.m).sort(), [54, 81])
  },
)

test('Manual alignment moves backwards and across pages without replaying a held sound', () => {
  const { attacks } = timeline([{ bars: [bar(69), bar(72)] }, { bars: [bar(69), bar(72)] }])
  const follow = new Follower(attacks, 0),
    fft = new Float32Array(4096).fill(-100)
  fft[440] = -12
  follow.frame(fft, 1, 1 - 0.032)
  assert.equal(follow.frame(fft, 1, 1)?.entry.page, 0)
  follow.seek(2)
  follow.frame(fft, 1, 2 - 0.032)
  assert.equal(follow.frame(fft, 1, 2), undefined)
  fft.fill(-100)
  follow.frame(fft, 1, 3 - 0.032)
  follow.frame(fft, 1, 3)
  fft[440] = -12
  follow.frame(fft, 1, 4 - 0.032)
  assert.equal(follow.frame(fft, 1, 4)?.entry.page, 1)
  follow.seek(1)
  fft.fill(-100)
  fft[523] = -12
  follow.frame(fft, 1, 5 - 0.032)
  assert.equal(follow.frame(fft, 1, 5)?.entry.number, 2)
})

test('No false jumps from a future note, a single noisy frame or piano overtones', () => {
  const measure = bar(81)
  measure.beats = 4
  measure.notes = [81, 72, 74, 76].map((m, t) => ({ m, t, x: 1, y: 1, d: 1 }))
  const { attacks } = timeline([{ bars: [measure] }, { bars: [bar(69)] }])
  const heard: number[][] = []
  const f = new Follower(attacks, 0, (notes) => heard.push(notes))
  let t = 0
  function play(...freqs: number[]) {
    const fft = new Float32Array(4500).fill(-105)
    for (const hz of freqs) fft[hz] = -42
    const hit = f.frame(fft, 1, t)
    t += 0.032
    return hit?.at
  }
  function release() {
    for (let i = 0; i < 5; i++) assert.equal(play(), undefined)
  }
  play(880)
  release()
  play(440, 880, 1320)
  assert.equal(play(440, 880, 1320), undefined)
  assert.deepEqual(heard, [[69]])
  release()
  play(523)
  assert.equal(play(523), undefined)
  release()
  play(880)
  assert.equal(play(880), 0)
  release()
  play(587)
  assert.equal(play(587), undefined)
  release()
  play(659)
  assert.equal(play(659), 3)
  release()
  play(466)
  assert.equal(play(466), undefined)
  release()
  play(440)
  assert.equal(play(440), 4)
})

test('A missed last pitch needs two confirmed onsets on the next page', () => {
  const second = bar(72)
  second.beats = 2
  second.notes.push({ ...second.notes[0], m: 74, t: 1 })
  const { attacks } = timeline([{ bars: [bar(69)] }, { bars: [second] }])
  const f = new Follower(attacks, 0)
  const fft = new Float32Array(1000).fill(-100)
  fft[523] = -40
  f.frame(fft, 1, 0)
  assert.equal(f.frame(fft, 1, 0.032), undefined)
  fft.fill(-100)
  f.frame(fft, 1, 0.2)
  fft[587] = -40
  f.frame(fft, 1, 0.3)
  assert.equal(f.frame(fft, 1, 0.332)?.entry.page, 1)
})
