import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage, retimePage } from '../src/localScore.ts'
import { timeline } from '../src/model.ts'
import { upgradeRhythm } from '../src/rhythmUpgrade.ts'
import type { Sheet } from '../src/model.ts'

function opening(rest = false) {
  const w = 940,
    h = 530,
    ctx = createCanvas(w, h).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'black'
  for (const top of [110, 340]) for (let i = 0; i < 5; i++) ctx.fillRect(10, top + i * 20 - 1, 920, 2)
  ctx.fillRect(350, 110, 2, 312)
  for (const x of [190, 240, 290, 400]) {
    ctx.beginPath()
    ctx.ellipse(x, 170, 11, 9, -0.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(x + 9, 90, 2, 80)
  }
  ctx.fillRect(199, 90, 102, 9)
  ctx.fillRect(199, 105, 102, 9)
  // Two bulbs and a descending tail before the run.
  for (const [x, y] of [
    [130, 140],
    [125, 160],
  ]) {
    ctx.beginPath()
    ctx.arc(x, y, 6, 0, 2 * Math.PI)
    ctx.fill()
    ctx.fillRect(x, y, 12, 5)
  }
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(142, 140)
  ctx.lineTo(132, 179)
  ctx.stroke()
  if (rest) ctx.fillRect(321, 140, 22, 10)
  const data = ctx.getImageData(0, 0, w, h).data
  return { data, w, h, read: (first = true) => readPage(data, w, h, [], 4, first).bars }
}
test('弱起保留十六分休止，三个音连续进入完整小节，下一小节仍为四拍', () => {
  const bars = opening().read()
  const { entries, attacks } = timeline([{ bars }])
  assert.deepEqual(
    bars.map((b) => b.beats),
    [1, 4],
  )
  assert.deepEqual(
    attacks.map((a) => a.at),
    [0.25, 0.5, 0.75, 1],
  )
  assert.equal(entries[1].start, attacks[2].at + attacks[2].notes[0].d)
})
test('后续页的第一小节、带尾部休止的开头不压缩', () => {
  assert.equal(opening().read(false)[0].beats, 4)
  assert.equal(opening(true).read()[0].beats, 4)
})
test('旧版曲谱仅在第一页应用弱起，阅读位置跟随原小节，已调整的开头不覆盖', async () => {
  const { w, h, data, read } = opening()
  const bars = read(false)
  const s = {
    format: 'PDF',
    rhythmVersion: 10,
    pages: [
      { local: 'vector', bars },
      { local: 'image', bars },
    ],
    beat: 5,
    page: 0,
  } as Sheet
  const result = await upgradeRhythm(s, (page, beats, i) => {
    return Promise.resolve(retimePage(data, w, h, page.bars, beats, i === 0))
  })
  assert.equal(result.pages[0].bars[0].beats, 1)
  assert.deepEqual(result.pages[0].bars[1], bars[1])
  assert.equal(result.pages[1].bars[0].beats, 4)
  assert.equal(result.beat, 2)
  bars[0].notes[0].changed = true
  assert.equal(retimePage(data, w, h, bars, 4).bars[0].beats, 4)
})
test('后续谱行的短双连梁弱起只占半拍，不在两音后补空白', () => {
  const w = 1120,
    h = 510
  const c = createCanvas(w, h).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'black'
  for (const y of [110, 340]) for (let i = 0; i < 5; i++) c.fillRect(10, y + i * 20 - 1, 1100, 2)
  c.fillRect(190, 110, 2, 312)
  for (const x of [100, 145, 260]) {
    c.beginPath()
    c.ellipse(x, 170, 11, 9, -0.3, 0, 2 * Math.PI)
    c.fill()
    c.fillRect(x + 9, 90, 2, 80)
  }
  for (const y of [90, 105]) c.fillRect(109, y, 47, 9)
  const bars = readPage(c.getImageData(0, 0, w, h).data, w, h, [], 4, false).bars
  assert.deepEqual(
    bars.map((b) => b.beats),
    [0.5, 4],
  )
  assert.equal(timeline([{ bars }]).entries[1].start, 0.5)
})
