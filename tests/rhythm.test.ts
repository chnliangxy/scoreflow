import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage } from '../src/localScore.ts'
import { timeBar } from '../src/rhythm.ts'
import { timeline, type Bar, type Note } from '../src/model.ts'

test('低分辨率谱线穿过空心符头时，二分音符仍占两拍，实心四分音符占一拍', () => {
  for (const d of [9, 10]) {
    const w = 50 * d,
      h = 30 * d,
      ctx = createCanvas(w, h).getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'black'
    for (const x of [10 * d, 16 * d, 22 * d]) {
      ctx.beginPath()
      ctx.ellipse(x, 10 * d, 0.64 * d, 0.48 * d, -0.5, 0, 2 * Math.PI)
      ctx.fill()
      if (x === 10 * d) {
        ctx.fillStyle = 'white'
        ctx.beginPath()
        ctx.ellipse(x, 10 * d, 0.49 * d, 0.2 * d, -0.5, 0, 2 * Math.PI)
        ctx.fill()
        ctx.fillStyle = 'black'
      }
      ctx.fillRect(x + 0.5 * d, 6 * d, 0.11 * d, 4 * d)
    }
    for (const y of [8 * d, 20 * d]) for (let i = 0; i < 5; i++) ctx.fillRect(d, y + i * d - 1, 48 * d, 2)
    const { bars } = readPage(ctx.getImageData(0, 0, w, h).data, w, h)
    assert.deepEqual(
      bars.flatMap((b) => b.notes.map((n) => [n.t, n.d])),
      [
        [0, 2],
        [2, 1],
        [3, 1],
      ],
    )
  }
})

// A dotted eighth and three sixteenths against three regular eighths.
// Use intentionally non-proportional engraving distances.
test('复拍子按两手各自的附点、符杠和时值排音，同时起音可不同时释放', () => {
  const notes: Note[] = []
  const width = 950
  const ink = new Uint8Array(width * 420)
  function rect(x: number, y: number, w: number, h: number) {
    for (let j = y; j < y + h; j++) ink.fill(1, j * width + x, j * width + x + w)
  }
  function head(x: number, y: number, m: number) {
    notes.push({ m, x, y, t: 0, d: 1 })
    rect(x - 10, y - 7, 21, 15)
    rect(x - 10, y, 2, 78)
  }
  for (let k = 0; k < 4; k++) {
    const x = 40 + k * 220
    for (const dx of [0, 90, 130, 174]) head(x + dx, 50, 72)
    rect(x - 10, 118, 176, 10)
    rect(x + 80, 103, 86, 10)
    rect(x + 17, 47, 7, 7)
    for (const dx of [0, 54, 130]) head(x + dx, 240, 48)
    rect(x - 10, 308, 132, 10)
  }
  const bar: Bar = {
    x: 0,
    y: 0,
    w: width,
    h: 420,
    row: 0,
    beats: 6,
    signature: '12/8',
    notes: notes.sort((a, b) => a.x - b.x),
  }
  timeBar(bar, 20, 185, (x, y) => ink[Math.round(y) * width + Math.round(x)] || 0)
  assert.deepEqual(
    bar.notes.filter((n) => n.m === 72).map((n) => n.d),
    Array(4).fill([0.75, 0.25, 0.25, 0.25]).flat(),
  )
  assert.deepEqual(
    bar.notes.filter((n) => n.m === 48).map((n) => [n.t, n.d]),
    Array.from({ length: 12 }, (_, i) => [i / 2, 0.5]),
  )
  const { entries } = timeline([{ bars: [bar, { ...bar, beats: 4.5, signature: '9/8', notes: [] }] }])
  assert.equal((entries[1].start * 60) / 90, 4)
})

for (const dir of [1, -1]) {
  test('错位二度与共用符干的附点二分和弦同时起奏，方向 ' + dir, () => {
    const notes = [0, 1, 3, 6]
      .map((step, i) => ({
        x: 100 + (i ? 10 : -10) * dir,
        y: 160 - step * 10 * dir,
        m: 60 + step * dir,
        t: 0,
        d: 1,
      }))
      .sort((a, b) => a.x - b.x)
    const bar: Bar = { x: 0, y: 0, w: 300, h: 300, row: 0, beats: 3, notes }
    timeBar(bar, 20, 50, (x, y) =>
      Number(
        (Math.abs(x - 100) <= 1 && (y - 160) * dir >= -60 && (y - 160) * dir <= 65) ||
          (x - (100 + 10 * dir + 20)) ** 2 + (y - (160 - 60 * dir)) ** 2 <= 9,
      ),
    )
    const { attacks } = timeline([{ bars: [bar] }])
    assert.equal(attacks.length, 1)
    assert.deepEqual(
      attacks[0].notes.map((n) => n.d),
      [3, 3, 3, 3],
    )
    assert.equal(new Set(bar.notes.map((n) => n.x)).size, 2)
  })
}
test('紧邻的独立符干仍分开起奏', () => {
  const notes = [90, 112].map((x, i) => ({ x, y: 160 - i * 10, m: 60 + i, t: 0, d: 1 }))
  const bar: Bar = { x: 0, y: 0, w: 300, h: 300, row: 0, beats: 4, notes }
  timeBar(bar, 20, 50, (x, y) => Number(notes.some((n) => x === n.x - 10 && y >= n.y && y < n.y + 60)))
  assert.deepEqual(
    bar.notes.map((n) => n.t),
    [0, 2],
  )
})

test('同音双声部共享双向符干，只弹一次并保留二分音符时值', () => {
  const notes = [90, 110].map((x) => ({ x, y: 140, m: 60, t: 0, d: 1 }))
  const bar: Bar = { x: 0, y: 0, w: 300, h: 300, row: 0, beats: 4, notes }
  timeBar(bar, 20, 100, (x, y) =>
    Number((Math.abs(x - 100) <= 1 && Math.abs(y - 140) < 60) || (x - 90) ** 2 + (y - 140) ** 2 < 96),
  )
  assert.deepEqual(
    bar.notes.map((n) => [n.t, n.d]),
    [[0, 2]],
  )
})
test('另一手夹在错位全音符之间，三个附点全音符仍同时延长六拍', () => {
  const notes = [
    [100, 220],
    [101, 60],
    [128, 200],
    [128, 230],
  ].map(([x, y], m) => ({ x, y, m: 60 + m, t: 0, d: 1, headW: y > 150 ? 30 : 21 }))
  const bar: Bar = { x: 0, y: 0, w: 300, h: 300, row: 0, beats: 6, notes }
  timeBar(bar, 20, 150, (x, y) => Number((x - 150) ** 2 + (y - 230) ** 2 <= 9))
  assert.deepEqual(
    bar.notes.filter((n) => n.y > 150).map((n) => [n.t, n.d]),
    [
      [0, 6],
      [0, 6],
      [0, 6],
    ],
  )
})

test('相邻同音全音符没有错位二度时各自起奏', () => {
  const notes = [100, 134].map((x) => ({ x, y: 160, m: 60, t: 0, d: 4, headW: 30 }))
  const bar: Bar = { x: 0, y: 0, w: 300, h: 300, row: 0, beats: 8, notes }
  timeBar(bar, 20, 100, () => 0)
  assert.deepEqual(
    bar.notes.map((n) => n.t),
    [0, 4],
  )
})

test('上下声部在同一符干轴相接时，同步起奏并保留各声部时值', () => {
  const notes = [
    [90, 120],
    [112, 130],
    [112, 170],
  ].map(([x, y], i) => ({ x, y, m: 70 - i, t: 0, d: 1 }))
  const bar: Bar = { x: 0, y: 0, w: 240, h: 300, row: 0, beats: 4, notes }
  timeBar(bar, 20, 200, (x, y) =>
    Number((Math.abs(x - 101) < 2 && y >= 50 && y <= 220) || (x - 90) ** 2 + (y - 120) ** 2 < 90),
  )
  assert.equal(timeline([{ bars: [bar] }]).attacks.length, 1)
  assert.deepEqual(
    bar.notes.map((n) => n.d),
    [1, 2, 2],
  )
})

test('同排双附点延长原时值的四分之三，错行的点不合并', () => {
  for (const [offset, expected] of [
    [0, 1.75],
    [-10, 1.5],
  ]) {
    const notes = [50, 80].map((y, i) => ({ x: 40, y, m: 72 - i * 5, t: 0, d: 1 }))
    const bar: Bar = { x: 0, y: 0, w: 200, h: 300, row: 0, beats: 4, notes }
    timeBar(bar, 20, 180, (x, y) =>
      Number(
        notes.some((n) => Math.abs(x - 40) <= 10 && Math.abs(y - n.y) <= 7) ||
          (x >= 29 && x <= 31 && y >= 50 && y <= 148) ||
          (Math.abs(x - 61) <= 3 && Math.abs(y - 50) <= 3) ||
          (Math.abs(x - 74) <= 3 && Math.abs(y - 50 - offset) <= 3),
      ),
    )
    assert.deepEqual(
      bar.notes.map((n) => n.d),
      [expected, expected],
    )
  }
})

test('同音双声部符干略错开时只起奏一次，独立符干仍分别起奏', () => {
  for (const offset of [0, 5]) {
    const notes = [90, 114 + offset].map((x) => ({ x, y: 140, m: 60, t: 0, d: 1 }))
    const bar: Bar = { x: 0, y: 0, w: 300, h: 300, row: 0, beats: 4, notes }
    timeBar(bar, 20, 100, (x, y) =>
      Number(
        (x === (y < 140 ? 101 : 103 + offset) && Math.abs(y - 140) < 60) ||
          (x - 90) ** 2 + (y - 140) ** 2 < 96,
      ),
    )
    assert.equal(bar.notes.length, offset ? 2 : 1)
    if (!offset) assert.equal(bar.notes[0].d, 2)
  }
})
