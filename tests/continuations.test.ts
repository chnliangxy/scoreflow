import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage } from '../src/localScore.ts'
import { timeline, type Bar, type Note } from '../src/model.ts'
import { linkPageTies, markTies } from '../src/ties.ts'

function note(m: number, t: number, y = 100, x = 40): Note {
  return { x, y, m, t, d: 1 }
}
function bar(notes: Note[], beats = 1): Bar {
  return { x: 0, y: 0, w: 200, h: 300, beats, row: 0, notes }
}

test('黑色符头跨小节延音继承前小节的升号，随后重新起奏时恢复原音', () => {
  const c = createCanvas(800, 580).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, 800, 580)
  c.fillStyle = 'black'
  for (const top of [120, 360]) for (let i = 0; i < 5; i++) c.fillRect(30, top + i * 20 - 1, 740, 2)
  c.fillRect(349, 120, 2, 320)
  for (const x of [180, 300, 400, 620]) {
    c.beginPath()
    c.ellipse(x, 120, 11, 9, -0.35, 0, 2 * Math.PI)
    c.fill()
    c.fillRect(x - 11, 120, 2, 64)
  }
  // Only the first note bears a sharp. The second is the tied attack.
  for (const x of [149, 159]) c.fillRect(x, 91, 3, 59)
  for (const y of [107, 127]) c.fillRect(149, y, 13, 7)
  function play() {
    const { bars } = readPage(c.getImageData(0, 0, 800, 580).data, 800, 580, [], 2)
    return timeline([{ bars }]).attacks.flatMap((a) => a.notes.map((n) => [a.at, n.m, n.d]))
  }
  assert.deepEqual(play(), [
    [0, 78, 1],
    [1, 78, 1],
    [2, 77, 1],
    [3, 77, 1],
  ])
  c.beginPath()
  c.moveTo(308, 110)
  c.quadraticCurveTo(350, 86, 392, 110)
  c.lineWidth = 3
  c.stroke()
  assert.deepEqual(play(), [
    [0, 78, 1],
    [1, 78, 2],
    [3, 77, 1],
  ])
})

test('跨小节弧线能延续还原和降号，不跨过休止、不同谱位、新记号或手动改音', () => {
  const arc = (x: number, y: number) => Number(Math.abs(y - 85 - 0.004 * (x - 90) ** 2) < 1.6)
  const next = note(60, 0, 100, 140)
  const start = { ...note(59, 0), writtenAlter: -1 }
  for (const [first, last, tied] of [
    [start, next, true],
    [{ ...start, writtenAlter: 0, m: 60 }, { ...next, m: 61 }, true],
    [{ ...start, writtenAlter: 2, m: 62 }, next, true],
    [start, { ...next, writtenAlter: 0 }, false],
    [start, { ...next, y: 90 }, false],
    [{ ...start, d: 0.5 }, next, false],
    [{ ...start, changed: true }, next, false],
    [start, { ...next, added: true }, false],
    [note(59, 0), next, false],
  ] as const) {
    const bars = [bar([{ ...first }]), bar([{ ...last }])]
    markTies(bars, [20], arc, () => false)
    assert.equal(bars[1].notes[0].m, tied ? first.m : last.m)
    assert.equal(timeline([{ bars }]).attacks.length, tied ? 1 : 2)
  }
})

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

test('灰色符头遇到新变音记号时按实音判断延音，换行和跨页也不覆盖还原号', () => {
  for (const boundary of ['bar', 'row', 'page']) {
    for (const [m, writtenAlter] of [
      [61, 0],
      [60, 1],
      [60, -1],
      [61, 1],
      [60, 0],
    ]) {
      const first = bar([note(m, 0)])
      const pitch = 60 + writtenAlter
      const next = bar([{ ...note(pitch, 0), writtenAlter }])
      if (boundary === 'row') next.row = 1
      markTies(
        boundary === 'page' ? [next] : [first, next],
        [20, 20],
        () => 0,
        (n) => next.notes.includes(n),
        boundary !== 'page',
      )
      if (boundary === 'page') linkPageTies(first, next)
      assert.equal(next.notes[0].m, pitch)
      assert.equal(Boolean(next.notes[0].tie), pitch === m)
      const { attacks } = timeline([{ bars: [first] }, { bars: [next] }])
      assert.deepEqual(
        attacks.map((a) => a.notes[0].m),
        pitch === m ? [m] : [m, pitch],
      )
    }
  }
})

test('带有明确变音记号的灰色中间音不可拆成相邻的两个续音', () => {
  const b = bar([note(64, 0, 90), note(60, 0, 110), { ...note(63, 1, 100, 120), writtenAlter: 1 }], 2)
  markTies(
    [b],
    [20],
    () => 0,
    (n) => n.x === 120,
  )
  assert.deepEqual(
    b.notes.map((n) => n.m),
    [64, 60, 63],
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
