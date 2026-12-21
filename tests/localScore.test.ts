import { PDFDocument } from 'pdf-lib'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as pdf from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createCanvas } from '@napi-rs/canvas'
import { pdfPaths } from '../src/pdfPaths.ts'
import { readPage } from '../src/localScore.ts'
test('PDF path bounds survive transforms and locate stemless heads in both clefs', async () => {
  const doc = await PDFDocument.create(),
    p = doc.addPage([600, 500])
  const line = (x: number, y: number, u: number, v: number) =>
    p.drawLine({ start: { x, y: 500 - y }, end: { x: u, y: 500 - v }, thickness: 1 })
  for (let y of [100, 220]) for (let j = 0; j < 5; j++) line(40, y + j * 10, 560, y + j * 10)
  for (let x of [40, 300, 560]) line(x, 100, x, 260)
  for (let [x, y] of [
    [130, 100],
    [130, 220],
    [190, 115],
    [345, 140],
    [400, 240],
    [490, 130],
  ])
    p.drawEllipse({ x, y: 500 - y, xScale: 5.5, yScale: 4.5 })
  const bytes = await doc.save()
  const source = await pdf.getDocument({ data: bytes }).promise
  const page = await source.getPage(1),
    viewport = page.getViewport({ scale: 3 }),
    canvas = createCanvas(1800, 1500),
    ctx = canvas.getContext('2d'),
    paths = pdfPaths(await page.getOperatorList(), pdf.OPS, viewport.transform)
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise
  const res = readPage(ctx.getImageData(0, 0, 1800, 1500).data, 1800, 1500, paths)
  assert.equal(res.vectorHeads, 6)
  assert.deepEqual(
    res.bars.map((b) => b.notes.map((n) => n.m)),
    [
      [77, 57, 72],
      [64, 50, 67],
    ],
  )
  assert.equal(res.bars[0].notes[0].t, res.bars[0].notes[1].t)
  assert.equal(res.bars[1].notes[0].x, 1035)
  await source.destroy()
})
test('raster staff geometry, simultaneous notes, and blank page rejection', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  const read = () => readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  assert.deepEqual(read().bars, [])
  for (const y of [200, 440]) for (let j = 0; j < 5; j++) ctx.fillRect(80, y + j * 20, 1040, 2)
  ctx.fillRect(600, 200, 2, 322)
  assert.deepEqual(read().bars, [])
  for (const [x, y] of [
    [330, 220],
    [330, 480],
    [800, 260],
  ]) {
    ctx.beginPath()
    ctx.ellipse(x, y, 11, 9, -0.35, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(x + 9, y - 58, 2, 58)
  }
  const result = read()
  assert.equal(result.vectorHeads, 0)
  assert.deepEqual(
    result.bars.map((b) => b.notes.map((n) => n.m)),
    [[74, 50], [67]],
  )
})
test('图像识谱保留上下两个方向的错位二度和弦', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  for (const y of [200, 440]) for (let j = 0; j < 5; j++) ctx.fillRect(80, y + j * 20, 1040, 2)
  ctx.fillRect(600, 200, 2, 322)
  for (const [x, y] of [
    [340, 280],
    [318, 290],
    [840, 240],
    [862, 230],
  ]) {
    ctx.beginPath()
    ctx.ellipse(x, y, 11, 9, -0.35, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillRect(328, 280, 2, 70)
  ctx.fillRect(850, 170, 2, 70)
  const { bars } = readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  assert.deepEqual(
    bars.map((b) => b.notes.map((n) => [n.m, n.t])),
    [
      [
        [62, 0],
        [64, 0],
      ],
      [
        [71, 0],
        [72, 0],
      ],
    ],
  )
})

test('本地识谱要求双谱表都有反复双点，孤立点和单行双点均不触发', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  for (const y of [200, 440]) for (let j = 0; j < 5; j++) ctx.fillRect(80, y + j * 20, 1040, 2)
  for (const x of [300, 600, 900]) ctx.fillRect(x, 200, 2, 322)
  for (const x of [200, 400, 720, 1000]) {
    ctx.beginPath()
    ctx.ellipse(x, 240, 11, 9, -0.35, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(x + 9, 182, 2, 58)
  }
  for (const [x, y] of [
    [325, 201],
    [325, 441],
    [880, 201],
    [880, 441],
    [580, 201],
  ]) {
    for (const v of [30, 50]) {
      ctx.beginPath()
      ctx.arc(x, y + v, 4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const { bars } = readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  assert.deepEqual(
    bars.map((b) => b.repeat),
    [undefined, 'LEFT', 'RIGHT', undefined],
  )
})

test('不足四分之一页宽的结尾双行谱仍能识别', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  for (const y of [200, 440]) for (let j = 0; j < 5; j++) ctx.fillRect(80, y + j * 20, 290, 2)
  ctx.beginPath()
  ctx.ellipse(320, 220, 11, 9, -0.35, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(329, 162, 2, 58)
  assert.ok(readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800).bars.length)
})

test('长符杠与谱线重合或插在两条线之间，仍保留整行双谱表', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  for (const y of [200, 440]) for (let j = 0; j < 5; j++) ctx.fillRect(80, y + j * 20, 1040, 2)
  ctx.fillRect(400, 248, 395, 9)
  ctx.fillRect(400, 260, 395, 11)
  ctx.fillRect(400, 472, 395, 10)
  ctx.beginPath()
  ctx.ellipse(320, 220, 11, 9, -0.35, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(329, 162, 2, 58)
  const result = readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  assert.deepEqual(
    result.staffs.map((s) => s.y),
    [200.5, 440.5],
  )
  assert.ok(result.bars.length)
})
