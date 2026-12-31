import assert from 'node:assert/strict'
import test from 'node:test'
import { createCanvas } from '@napi-rs/canvas'
import { readPage } from '../src/localScore.ts'
import { timeBar } from '../src/rhythm.ts'
import { timeline, type Bar, type Note, type Page, type Sheet } from '../src/model.ts'
import { firstEnding } from '../src/inlineSymbols.ts'
import { mergeScan } from '../src/scanUpgrade.ts'
import { upgradeRhythm } from '../src/rhythmUpgrade.ts'
import { graceRuns } from '../src/graceRun.ts'

const bar = (row = 0, notes: Note[] = []): Bar => ({
  row,
  x: 40,
  y: row * 140,
  w: 320,
  h: 120,
  beats: 2,
  notes,
})
const note = (x: number, y: number): Note => ({ x, y, m: 60, t: 0, d: 1 })

test('标记多处截断长谱线仍按双谱表配对，不漏整行', () => {
  const w = 920,
    h = 1020,
    ctx = createCanvas(w, h).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'black'
  for (const top of [100, 325, 590, 815]) {
    for (let i = 0; i < 5; i++) {
      const y = top + 16 * i
      ctx.fillRect(40, y - 1, 840, 2)
      if (top === 325 && i === 2) {
        ctx.fillStyle = 'white'
        for (let x = 130; x < 870; x += 100) ctx.fillRect(x, y - 2, 10, 4)
        ctx.fillStyle = 'black'
      }
    }
    ctx.beginPath()
    ctx.ellipse(276, top + 32, 9, 7, -0.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(283, top - 24, 2, 56)
  }
  const result = readPage(ctx.getImageData(0, 0, w, h).data, w, h)
  assert.equal(result.staffs.length, 4)
  assert.deepEqual(
    result.bars.map((b) => b.notes.length),
    [2, 2],
  )
})

test('同样两组三音单杠在 2/4 按三连音，在 6/8 保留普通八分', () => {
  for (const beats of [2, 3]) {
    const notes: Note[] = []
    const ctx = createCanvas(420, 360).getContext('2d')
    for (const x of [60, 240]) {
      for (const dx of [0, 48, 98]) {
        ctx.fillRect(x + dx - 10, 43, 21, 15)
        ctx.fillRect(x + dx - 10, 50, 2, 78)
        notes.push(note(x + dx, 50))
      }
      ctx.fillRect(x - 10, 118, 100, 10)
    }
    const pixels = ctx.getImageData(0, 0, 420, 360).data
    const b = { ...bar(0, notes), beats, signature: beats === 2 ? '2/4' : '6/8' }
    timeBar(b, 20, 182, (x, y) => (pixels[4 * (Math.round(y) * 420 + Math.round(x)) + 3] ? 1 : 0))
    assert.equal(b.notes.length, 6)
    b.notes.forEach((n, i) => {
      assert.ok(Math.abs(n.d - beats / 6) < 1e-7)
      assert.ok(Math.abs(n.t - (i * beats) / 6) < 1e-7)
    })
  }
})

test('只在双钩横线和反复组合时跳过第一结尾，第二遍衔接下页', () => {
  const b = bar()
  const pixel = (x: number, y: number) =>
    Number((y === 20 && x >= 40 && x <= 360) || ([40, 360].includes(x) && y >= 20 && y <= 60))
  assert.ok(firstEnding(b, { y: 100, d: 20 }, pixel))
  assert.equal(
    firstEnding(b, { y: 100, d: 20 }, (x, y) => (x === 360 ? 0 : pixel(x, y))),
    false,
  )
  const order = timeline([
    { bars: [{ ...b, repeat: 'LEFT' }, b, { ...b, repeat: 'RIGHT', firstEnding: true }] },
    { bars: [b] },
  ])
  assert.deepEqual(
    order.entries.map((e) => e.number),
    [1, 2, 3, 1, 2, 4],
  )
})

test('三个小符头必须连杠且紧靠主音才成组', () => {
  const anchor = note(160, 160),
    b = bar(0, [anchor])
  const stems = [100, 120, 140]
  function ink(x: number, y: number) {
    return Number(
      (y >= 110 && y < 115 && x >= 100 && x <= 140) ||
        stems.some(
          (s) => (x === s && y >= 110 && y <= 161) || (x >= s - 11 && x < s && y >= 156 && y <= 164),
        ),
    )
  }
  const staff = [{ y: 120, d: 20 }]
  const hits = graceRuns(b, staff, ink)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].heads.length, 3)
  assert.equal(hits[0].anchor, anchor)
  assert.equal(graceRuns(b, staff, (x, y) => (y < 115 && !stems.includes(x) ? 0 : ink(x, y))).length, 0)
})

test('补行后按纸面匹配手改小节，旧收藏位置按页恢复，歧义时不覆盖', async () => {
  const original = bar(2, [{ ...note(60, 300), changed: true, m: 75 }])
  const before = [bar(), { ...original, row: 1 }],
    after = [bar(), bar(1), bar(2, [note(60, 300)])]
  const merged = mergeScan(before, after, 400)!
  assert.equal(merged[2].row, 2)
  assert.deepEqual(merged[2].notes, original.notes)
  assert.equal(mergeScan(before, after.slice(0, 1), 400), undefined)
  assert.equal(mergeScan(before, [bar(), bar(1), bar(3, [note(60, 432)])], 400), undefined)
  const pages = [
    { local: 'image', w: 400, bars: before },
    { local: 'image', w: 400, bars: [bar()] },
  ] as Page[]
  const old = { format: 'PDF', page: 1, pages, beat: 5, bpm: 80 } as Sheet
  const next = await upgradeRhythm(old, async (p, _, i) =>
    i === 0 ? { bars: merged, merged: true } : { bars: p.bars },
  )
  assert.equal(next.beat, 7)
  assert.equal(next.pages[0].bars[2].notes[0].m, 75)
})

test('重新识别允许合并跨谱表符干误切的片段，拒绝覆盖手动修改或漏掉整拍', () => {
  const parts = [0, 1, 2, 3].map((i) => ({ ...bar(0, [note(80 + i * 80, 70)]), x: 40 + i * 80, w: 80 }))
  const full = bar(
    0,
    parts.flatMap((b) => b.notes),
  )
  assert.deepEqual(mergeScan(parts, [full], 400), [full])
  assert.equal(mergeScan(parts, [{ ...full, notes: full.notes.slice(1) }], 400), undefined)
  parts[1].notes[0].changed = true
  assert.equal(mergeScan(parts, [full], 400), undefined)
})
test('行末调号区可以移除，带音符的小节不能丢失', () => {
  const main = bar(0, [note(80, 70)])
  const tail = { ...bar(), x: 360, w: 32 }
  assert.deepEqual(mergeScan([main, tail], [main], 400), [main])
  assert.equal(mergeScan([main, { ...tail, notes: [note(380, 70)] }], [main], 400), undefined)
})

test('双细线两侧重新合并时逐个核对原谱位置，保留人工校音', () => {
  const a = { ...bar(0, [note(65, 72)]), w: 100 }
  const b = { ...bar(0, [note(160, 72)]), x: 140, w: 220 }
  const full = bar(0, [...a.notes, ...b.notes])
  assert.deepEqual(mergeScan([a, b], [full], 400), [full])
  assert.equal(mergeScan([a, b], [bar(0, [note(65, 72), note(168, 72)])], 400), undefined)
  assert.equal(mergeScan([a, { ...b, notes: [{ ...b.notes[0], changed: true }] }], [full], 400), undefined)
})

test('混合六连音和普通十六分音符时只缩放独立的六音组', () => {
  const notes: Note[] = []
  const ctx = createCanvas(720, 360).getContext('2d')
  for (const [x, count] of [
    [60, 6],
    [440, 4],
  ]) {
    for (let j = 0; j < count; j++) {
      const u = x + j * 48
      ctx.fillRect(u - 10, 43, 21, 15)
      ctx.fillRect(u - 10, 50, 2, 78)
      notes.push(note(u, 50))
    }
    for (const y of [102, 118]) ctx.fillRect(x - 10, y, 48 * (count - 1) + 2, 10)
  }
  const pixels = ctx.getImageData(0, 0, 720, 360).data
  const b = { ...bar(0, notes), w: 640 }
  timeBar(b, 20, 182, (x, y) => Number(!!pixels[4 * (Math.round(y) * 720 + Math.round(x)) + 3]))
  assert.equal(b.notes.length, 10)
  b.notes.forEach((n, i) => {
    assert.equal(n.t, i < 6 ? i / 6 : 1 + (i - 6) / 4)
    assert.equal(n.d, i < 6 ? 1 / 6 : 1 / 4)
  })
})
