import test from 'node:test'
import assert from 'node:assert/strict'
import { timeline, type Bar, type Note } from '../src/model.ts'
import { linkPageTies, markTies } from '../src/ties.ts'

function note(m: number, t: number, y = 100, x = 40): Note {
  return { x, y, m, t, d: 1 }
}
function bar(notes: Note[], beats = 1): Bar {
  return { x: 0, y: 0, w: 200, h: 300, beats, row: 0, notes }
}

test('跨页延音持续超过 24 次伴奏，换页和后续连线都不重新起音', () => {
  const first = bar(
    [{ ...note(48, 0), d: 4 }, ...Array.from({ length: 32 }, (_, i) => ({ ...note(72, i / 8), d: 0.125 }))],
    4,
  )
  const next = [bar([note(48, 0), note(55, 0)]), bar([note(48, 0)])]
  markTies(
    next,
    [20],
    () => 0,
    () => true,
    false,
  )
  linkPageTies(first, next[0])
  const { attacks } = timeline([{ bars: [first] }, { bars: next }])
  assert.deepEqual(
    attacks.flatMap((a) => a.notes.filter((n) => n.m === 48).map((n) => [a.at, n.d])),
    [[0, 6]],
  )
  assert.deepEqual(
    attacks.at(-1)?.notes.map((n) => n.m),
    [55],
  )
  assert.equal(first.notes[0].d, 4)
})

test('同一和弦的两个灰色续音挤在一起时分别延长，独立声部正常起音', () => {
  const b = bar([note(64, 0, 90), note(60, 0, 110), note(62, 1, 100, 120), note(72, 1, 50, 120)], 2)
  markTies(
    [b],
    [20],
    () => 0,
    (n) => n.x === 120 && n.y >= 90,
  )
  assert.deepEqual(
    timeline([{ bars: [b] }]).attacks.map((a) => a.notes.map((n) => [n.m, n.d])),
    [
      [
        [64, 2],
        [60, 2],
      ],
      [[72, 1]],
    ],
  )
})

test('浅弧线补齐过短的起音，横线和普通同音重复仍分开', () => {
  for (const curved of [true, false]) {
    const b = bar([{ ...note(60, 0), d: 0.75 }, note(60, 1, 100, 140)], 2)
    markTies(
      [b],
      [20],
      (x, y) =>
        Number(x >= 51 && x <= 129 && Math.abs(y - 90 - (curved ? 6 * ((x - 90) / 39) ** 2 : 0)) < 1.5),
      () => false,
    )
    const { attacks } = timeline([{ bars: [b] }])
    assert.equal(attacks.length, curved ? 1 : 2)
    assert.equal(attacks[0].notes[0].d, curved ? 2 : 0.75)
  }
})

test('续音前的休止和手动静音不可由跨页延音填补', () => {
  const first = bar([
    { ...note(60, 0), d: 0.5 },
    { ...note(65, 0), mute: true },
  ])
  const next = bar([note(60, 0), note(65, 0)])
  markTies(
    [next],
    [20],
    () => 0,
    () => true,
    false,
  )
  linkPageTies(first, next)
  assert.deepEqual(
    timeline([{ bars: [first] }, { bars: [next] }]).attacks.map((a) => a.notes.map((n) => n.m)),
    [[60], [60, 65]],
  )
})

test('跨页续音继承上一页临时升号，邻近但不同谱位的音仍重新弹奏', () => {
  const first = bar([note(61, 0, 80), note(69, 0, 40)])
  const next = bar([note(60, 0, 80), note(68, 0, 50)])
  markTies(
    [next],
    [15],
    () => 0,
    () => true,
    false,
  )
  linkPageTies(first, next)
  assert.deepEqual(
    timeline([{ bars: [first] }, { bars: [next] }]).attacks.map((a) => a.notes.map((n) => [n.m, n.d])),
    [
      [
        [61, 2],
        [69, 1],
      ],
      [[68, 1]],
    ],
  )
})

test('错位的灰色全音符和弦从小节开头延长，不在小节尾部重复起奏', () => {
  const first = bar([note(60, 0), note(64, 0)])
  const next = bar([note(60, 3), note(64, 3)], 4)
  markTies(
    [first, next],
    [20],
    () => 0,
    (n) => next.notes.includes(n),
  )
  const attacks = timeline([{ bars: [first, next] }]).attacks
  assert.deepEqual(
    attacks.map((a) => a.notes.map((n) => n.d)),
    [[5, 5]],
  )
})
