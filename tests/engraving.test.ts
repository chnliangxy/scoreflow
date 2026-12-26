import { markArpeggios } from '../src/arpeggio.ts'
import { KeyActivity } from '../src/keyActivity.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { accidental } from '../src/accidentals.ts'
import { markTies, tieArc } from '../src/ties.ts'
import { timeline, type Bar } from '../src/model.ts'
import { createCanvas } from '@napi-rs/canvas'
import { readPage } from '../src/localScore.ts'

test('重升的四角与谱线相交时仍升两个半音', () => {
  const cross = (x: number, y: number) => {
    const u = Math.abs(x - 74),
      v = Math.abs(y - 100)
    return Number(v < 1 || (u < 9 && v < 9 && Math.abs(u - v) < 3))
  }
  assert.equal(accidental(100, 100, 20, 0, cross), 2)
})
test('同音弧线跨小节延音，直线及不同音不合并', () => {
  const a = { x: 20, y: 100, m: 60, t: 0, d: 1 },
    b = { ...a, x: 120 }
  const bars: Bar[] = [a, b].map((n) => ({ x: n.x - 10, y: 0, w: 100, h: 200, beats: 1, row: 0, notes: [n] }))
  const arc = (x: number, y: number) => Number(Math.abs(y - 85 - 0.004 * (x - 70) ** 2) < 1.6)
  assert.equal(
    tieArc(a, b, 20, (_, y) => Number(Math.abs(y - 90) < 1.5)),
    false,
  )
  markTies(bars, [20], arc, () => false)
  const { attacks } = timeline([{ bars }])
  assert.equal(attacks.length, 1)
  assert.equal(attacks[0].notes[0].d, 2)
  b.m = 62
  markTies(bars, [20], arc, () => false)
  assert.equal(timeline([{ bars }]).attacks.length, 2)
})
test('灰色续音按实际起点延长分解和弦，普通重复音仍重新弹奏', () => {
  const notes = [0, 0.75, 1.5].map((t, i) => ({ x: 30 + 80 * i, y: 40, t, d: 0.25, m: 64 }))
  const bars = [{ x: 0, y: 0, w: 240, h: 200, row: 0, beats: 2, notes }]
  markTies(
    bars,
    [20],
    () => 0,
    (n) => n === notes[1],
  )
  assert.deepEqual(
    timeline([{ bars }]).attacks.map((a) => [a.at, a.notes[0].d]),
    [
      [0, 1],
      [1.5, 0.25],
    ],
  )
})
test('密集空心四音和弦的错位二度与相邻符头共用一次起奏', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  for (const [x, y] of [
    [468, 196.5],
    [494, 242.5],
    [468, 254],
    [468, 277],
  ]) {
    for (const k of [1, 0.65]) {
      ctx.fillStyle = k === 1 ? 'black' : 'white'
      ctx.beginPath()
      ctx.ellipse(x, y, 15 * k, k === 1 ? 10 : 4, -0.55, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
  ctx.fillStyle = 'black'
  for (const y of [150, 450]) for (let i = 0; i < 5; i++) ctx.fillRect(50, y + 23 * i, 1100, 2)
  ctx.fillRect(480, 118, 3, 160)
  const { bars } = readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  assert.deepEqual(
    timeline([{ bars }]).attacks.map((a) => a.notes.map((n) => n.d)),
    [[2, 2, 2, 2]],
  )
})

test('琶音逐键亮起、同时释放，另一手及直线旁的和弦保持原节奏', () => {
  const notes = [76, 72, 69, 48].map((m, i) => ({ x: 120, y: 60 + 20 * i, m, t: 0, d: 1 }))
  const bar: Bar = { row: 0, x: 0, y: 0, w: 240, h: 260, beats: 4, notes }
  markArpeggios(bar, 20, 110, (x, y) => Number(Math.abs(x - 90 - 3 * Math.sin((Math.PI * y) / 10)) <= 3))
  const { attacks } = timeline([{ bars: [bar] }])
  assert.equal(attacks.length, 1)
  const keys = new KeyActivity()
  keys.schedule(attacks[0])
  assert.deepEqual(keys.at(0), [69, 48])
  assert.deepEqual(keys.at(0.1), [72, 69, 48])
  assert.deepEqual(keys.at(0.2), [76, 72, 69, 48])
  assert.deepEqual(keys.at(1), [])
  markArpeggios(bar, 20, 110, (x) => Number(Math.abs(x - 90) <= 3))
  assert.ok(bar.notes.every((n) => n.roll === undefined))
})
