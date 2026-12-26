import { timeline } from '../src/model.ts'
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

test('跨越谱间中线的上加线仍从下谱表计算音高', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  for (const y of [200, 420]) for (let j = 0; j < 5; j++) ctx.fillRect(80, y + j * 20, 1040, 2)
  for (const [x, lines] of [
    [330, 4],
    [510, 5],
  ]) {
    const y = 420 - lines * 20
    for (let j = 1; j <= lines; j++) ctx.fillRect(x - 20, 420 - j * 20, 40, 2)
    ctx.beginPath()
    ctx.ellipse(x, y, 11, 9, -0.35, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(x - 11, y, 2, 110)
  }
  const { bars } = readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  assert.deepEqual(
    bars[0].notes.map((n) => n.m),
    [71, 74],
  )
})

for (const dir of [-1, 1])
  for (const d of [16, 21, 26]) {
    test(`加线穿过错位四音和弦，共用符干只起奏一次 (方向 ${dir}, 间距 ${d})`, () => {
      const ctx = createCanvas(1300, 900).getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 1300, 900)
      ctx.fillStyle = 'black'
      const top = 200
      for (const y of [top, top + 14 * d])
        for (let k = 0; k < 5; k++) ctx.fillRect(60, y + k * d - 1, 1180, 2)
      const y = top + (dir < 0 ? 5 : -1) * d
      for (const x of [480, 670]) {
        ctx.fillRect(x - 1.45 * d, y - 0.09 * d, 2.9 * d, 0.18 * d)
        ctx.fillRect(x + dir * 0.58 * d - d, y - dir * d - 0.09 * d, 2 * d, 0.18 * d)
        ctx.fillRect(x - d * 0.052, Math.min(y - 1.5 * dir * d, y + 4.25 * dir * d), d * 0.104, 5.75 * d)
        for (const [side, step] of [
          [1, -1],
          [1, 1.5],
          [1, 0.5],
          [-1, 0],
        ]) {
          ctx.beginPath()
          ctx.ellipse(
            x + side * dir * 0.58 * d,
            y + step * dir * -d,
            0.65 * d,
            0.49 * d,
            -0.4,
            0,
            Math.PI * 2,
          )
          ctx.fill()
        }
      }
      const { bars } = readPage(ctx.getImageData(0, 0, 1300, 900).data, 1300, 900)
      assert.deepEqual(
        timeline([{ bars }]).attacks.map((a) => a.notes.length),
        [4, 4],
      )
    })
  }

test('密集三度叠置时连续恢复中间符头，并将右侧二度归入同一和弦', () => {
  const ctx = createCanvas(1200, 800).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 800)
  ctx.fillStyle = 'black'
  const d = 21
  for (const y of [200, 470]) for (let k = 0; k < 5; k++) ctx.fillRect(60, y + k * d, 1080, 2)
  for (const x of [400, 540]) {
    ctx.fillRect(x + 11, 160, 3, x === 400 ? 136 : 115)
    for (const step of x === 400 ? [1.5, 2.5, 3.5, 4.5] : [1.5, 2.5, 3.5, 1]) {
      ctx.beginPath()
      ctx.ellipse(x + (step === 1 ? 25 : 0), 201 + d * step, 13.7, 10.3, -0.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const { bars } = readPage(ctx.getImageData(0, 0, 1200, 800).data, 1200, 800)
  assert.deepEqual(
    timeline([{ bars }]).attacks.map((a) => a.notes.length),
    [4, 4],
  )
})
