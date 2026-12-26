import { tieArc } from '../src/ties.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage } from '../src/localScore.ts'
import { timeline } from '../src/model.ts'

test('高音七条加线和低音六条加线外的空心八度归入同一谱行，排除缺少加线的图形', () => {
  const w = 1200,
    h = 1340,
    c = createCanvas(w, h).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'black'
  for (const top of [220, 460, 786, 1030])
    for (let j = 0; j < 5; j++) c.fillRect(30, top + 20 * j - 1, 1140, 2)
  function head(x: number, y: number, hollow = false) {
    c.beginPath()
    c.ellipse(x, y, 12, 9, -0.42, 0, Math.PI * 2)
    c.fill()
    if (hollow) {
      c.fillStyle = 'white'
      c.beginPath()
      c.ellipse(x, y, 9, 4, -0.58, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = 'black'
    }
  }
  for (const x of [352, 700]) {
    head(x, 80)
    c.fillRect(x - 12, 80, 2, 150)
  }
  for (let j = 1; j <= 7; j++) c.fillRect(334, 219 - j * 20, 36, 2)
  head(352, 600, true)
  head(352, 670, true)
  c.fillRect(340, 600, 2, 140)
  for (let j = 1; j <= 6; j++) c.fillRect(334, 539 + j * 20, 36, 2)
  const { bars } = readPage(c.getImageData(0, 0, w, h).data, w, h)
  const notes = bars.flatMap((b) => b.notes.map((n) => [b.row, n.m]))
  assert.deepEqual(
    notes.sort((a, b) => a[1] - b[1]),
    [
      [0, 21],
      [0, 33],
      [0, 101],
    ],
  )
  const bass = timeline([{ bars }]).attacks.find((a) => a.notes.some((n) => n.m === 21))
  assert.ok(bass?.notes.some((n) => n.m === 33))
})

test('共用符干的密集和弦补回中音，空白间隔不补音', () => {
  const w = 1100,
    h = 640,
    c = createCanvas(w, h).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'black'
  for (const top of [120, 350]) for (let j = 0; j < 5; j++) c.fillRect(30, top + 21 * j - 1, 1040, 2)
  for (const x of [360, 660]) {
    c.fillRect(x + 13, 325, 2, 100)
    for (const j of x === 360 ? [3, 5, 7] : [3, 7]) {
      c.beginPath()
      c.ellipse(x, 350 + j * 10.5, 15, 9, -0.42, 0, Math.PI * 2)
      c.fill()
    }
  }
  const { bars } = readPage(c.getImageData(0, 0, w, h).data, w, h)
  for (const x of [360, 660]) {
    const notes = bars.flatMap((b) => b.notes).filter((n) => Math.abs(n.x - x) < 6)
    assert.equal(notes.length, x === 360 ? 3 : 2)
    assert.equal(new Set(notes.map((n) => n.t)).size, 1)
  }
})

test('短弧两端有墨迹但中间完全断开的加线不应吞掉重复起音', () => {
  const a = { x: 30, y: 100, m: 99, t: 0, d: 0.5 },
    b = { ...a, x: 78, t: 0.5 }
  const ink = (x: number, y: number) => Number(Math.abs(y - 100 - 12.6 * (1 - ((x - 54) / 15.18) ** 2)) < 1.6)
  assert.equal(tieArc(a, b, 21, ink), true)
  assert.equal(
    tieArc(a, b, 21, (x, y) => (Math.abs(x - 54) < 2 ? 0 : ink(x, y))),
    false,
  )
})
