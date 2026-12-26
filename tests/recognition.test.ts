import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage } from '../src/localScore.ts'
import { markArpeggios } from '../src/arpeggio.ts'
import type { Bar } from '../src/model.ts'

test('小符头保留，跨行加线音只归入加线相连的一行', () => {
  const w = 1100,
    h = 960,
    c = createCanvas(w, h).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'black'
  for (const top of [100, 320, 560, 780])
    for (let i = 0; i < 5; i++) c.fillRect(30, top + i * 20 - 1, 1040, 2)
  function note(x: number, y: number, rx: number, ry: number, down: boolean) {
    c.beginPath()
    c.ellipse(x, y, rx, ry, -0.35, 0, 2 * Math.PI)
    c.fill()
    c.fillRect(x + (down ? -rx : rx - 2), y, 2, down ? 64 : -64)
  }
  note(300, 140, 8.5, 7, true)
  note(390, 150, 8.5, 7, true)
  for (let i = 0; i < 4; i++) {
    c.fillRect(442, 479 + i * 20, 36, 2)
    c.fillRect(702, 479 - i * 20, 36, 2)
  }
  note(460, 480, 11, 9, true)
  note(720, 480, 11, 9, false)
  const { bars } = readPage(c.getImageData(0, 0, w, h).data, w, h)
  const notes = bars.flatMap((b) => b.notes.map((n) => [Math.round(n.x), b.row]))
  for (const [x, row] of [
    [300, 0],
    [390, 0],
    [460, 1],
    [720, 0],
  ])
    assert.deepEqual(
      notes.filter(([nx]) => Math.abs(nx - x) < 5).map((n) => n[1]),
      [row],
      JSON.stringify(notes),
    )
})

test('截短的密波纹按低音到高音展开，直线不触发琶音', () => {
  const bar: Bar = {
    x: 0,
    y: 0,
    w: 250,
    h: 300,
    row: 0,
    beats: 4,
    notes: [60, 100, 140].map((y, i) => ({ x: 120, y, m: 72 - i * 4, t: 0, d: 1 })),
  }
  for (const a of [3, 0]) {
    markArpeggios(bar, 20, 180, (x, y) =>
      Number(y >= 60 && y <= 140 && Math.abs(x - 90 - a * Math.sin((y * Math.PI) / 8)) < 2.8),
    )
    assert.deepEqual(
      bar.notes.map((n) => n.roll),
      a ? [0.18, 0.09, 0] : [undefined, undefined, undefined],
    )
  }
})
