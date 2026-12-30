// Run on the local nine-page edition, never ship the score or its renderings.
// WECHAT_ROOT=../自由钢琴谱小程序 npm run test:pdf -- --variations <file.pdf>
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFileSync, statSync } from 'node:fs'
import { createCanvas } from '@napi-rs/canvas'
import { timeline } from '../src/model.ts'

function check(name, pages, play) {
  const bars = pages.flatMap((p) => p.bars)
  const starts = [
    [1, 9, 17, 25, 30, 37],
    [43, 50, 56, 62, 68, 74],
    [82, 90, 98, 104, 110, 116],
    [122, 130, 138, 146, 150, 154],
    [160, 165, 170, 175, 182, 188],
    [194, 202, 210, 218, 226, 234],
    [242, 248, 254, 260, 266, 272],
    [277, 280, 285, 290, 294, 298],
    [302, 306, 310, 314, 318, 322],
  ]
  let number = 1
  for (const [i, page] of pages.entries()) {
    let row = -1
    const found = []
    for (const b of page.bars) {
      if (row !== b.row) {
        found.push(number)
        row = b.row
      }
      assert.equal(b.beats, number < 290 ? 2 : 3, name + ' 拍号 ' + number)
      assert.ok(
        b.notes.length && b.notes.every((n) => n.d > 0 && n.t >= 0 && n.t + n.d <= b.beats + 1e-7),
        name + ' 时值 ' + number,
      )
      number++
    }
    assert.deepEqual(found, starts[i], name + ' 谱行 ' + (i + 1))
  }
  assert.equal(bars.length, 325)
  assert.equal(bars[0].signature, '2/4')
  assert.equal(bars[289].signature, '3/4')
  assert.deepEqual(
    [15, 23, 276].map((n) => bars[n - 1].notes.filter((o) => o.grace).length),
    [3, 3, 8],
  )
  const notesAt = (number, upper = true) => {
    const b = bars[number - 1]
    return b.notes.filter((n) => n.y < b.y + b.h / 2 === upper)
  }
  const timesAt = (number, upper) =>
    [...new Set(notesAt(number, upper).map((n) => n.t))].sort((a, b) => a - b)
  assert.equal(notesAt(52).find((n) => n.m === 81)?.d, 2, name + ' 空心符头')
  for (const [number, count] of [
    [55, 2],
    [56, 2],
    [68, 2],
    [69, 2],
    [70, 1],
    [71, 1],
  ]) {
    const ties = notesAt(number).filter((n) => n.tie && n.t === 0)
    assert.equal(ties.length, count, name + ' 遮挡延音 ' + number)
    assert.ok(
      ties.every((n) => n.d === 1),
      name + ' 延音时值 ' + number,
    )
  }
  for (let n = 74; n <= 121; n++) {
    const times = new Set(bars[n - 1].notes.filter((o) => o.d === 1 / 3).map((o) => o.t))
    const expected = n === 89 ? 0 : [81, 97, 105, 121].includes(n) ? 3 : 6
    assert.equal(times.size, expected, name + ' 三连音 ' + n)
    for (const t of times) assert.ok(Math.abs(t * 3 - Math.round(t * 3)) < 1e-7)
  }
  for (const number of [127, 128]) assert.deepEqual(timesAt(number), [0.5, 1.5], name + ' 弱拍和弦 ' + number)
  assert.deepEqual(timesAt(137, false), [0.5, 1])
  assert.deepEqual(timesAt(145), [0.5, 0.75])
  assert.deepEqual(timesAt(145, false), [0, 1])
  assert.deepEqual(timesAt(211), [0, 0.5, 1, 1.5])
  assert.deepEqual(timesAt(252), [0, 0.25, 0.5, 0.75, 1.25, 1.5, 1.75])
  assert.deepEqual(timesAt(262), [0.25, 0.5, 0.75, 1.25, 1.5, 1.75])
  assert.deepEqual(timesAt(262, false), [0, 1])
  for (const number of [270, 275, 286]) {
    const bass = notesAt(number, false).map((n) => n.m)
    assert.ok(bass.includes(62) && !bass.includes(48), name + ' 加线归属 ' + number)
  }
  const run = notesAt(281)
    .filter((n) => n.t >= 1.5)
    .sort((a, b) => a.t - b.t)
  assert.equal(run.length, 5)
  for (const [i, n] of run.entries()) {
    assert.ok(
      Math.abs(n.t - (19 + i) / 12) < 1e-7 && Math.abs(n.d - 1 / 12) < 1e-7,
      name + ' 休止符起头的三连音',
    )
  }
  assert.equal(bars.at(-1).notes.length, 8)
  const { entries } = play(pages)
  assert.equal(entries.length, 443)
  assert.deepEqual(
    entries.filter((e) => e.bar.firstEnding).map((e) => e.number),
    [32, 313],
  )
  const events = bars.map((b) => b.notes.map((n) => [n.m, n.t, n.d, !!n.grace, !!n.tie].join('/')).sort())
  console.log(name, bars.length, '小节', events.flat().length, '符头', entries.length, '演奏小节')
  return events
}

export async function checkVariations(file, pages) {
  const expected = check('Android', pages, timeline)
  if (!process.env.WECHAT_ROOT) return
  const { pages: wxPages, play } = await scanWeChat(file)
  const actual = check('微信', wxPages, play)
  for (const [i, events] of actual.entries()) assert.deepEqual(events, expected[i], '双端差异 ' + (i + 1))
}

// WECHAT_ROOT=../自由钢琴谱小程序 npm run test:pdf -- --compare <files...>
// Compare musical events independent of pixel resolution and chord ordering.
export async function compareScans(file, pages) {
  const wxPages = (await scanWeChat(file)).pages
  const rows = (ps) => ps.map((p) => p.bars.map((b) => [b.row, b.beats]))
  assert.deepEqual(rows(wxPages), rows(pages), '双端谱行、小节或拍数不一致')
  const events = (bar) =>
    bar.notes
      .map((n) => {
        assert.ok(n.m >= 21 && n.m <= 108 && n.d > 0 && n.t >= 0 && n.t + n.d <= bar.beats + 1e-6)
        return [n.m, n.t.toFixed(6), n.d.toFixed(6), !!n.grace, !!n.tie].join('/')
      })
      .sort()
      .join(',')
  const differences = []
  for (const [i, p] of pages.entries()) {
    for (const [j, b] of p.bars.entries()) {
      if (events(b) !== events(wxPages[i].bars[j])) differences.push([i + 1, j + 1])
    }
  }
  console.log(JSON.stringify({ differentMeasures: differences.length, pageAndMeasure: differences }))
}

export async function scanWeChat(file) {
  const require = createRequire(resolve(process.env.WECHAT_ROOT, 'mini/app.js'))
  // Mock only the platform APIs. Conversion uses the compiled Mini Program
  // engine and its own renderer. No temporary page files need to be written.
  const previous = globalThis.wx
  try {
    globalThis.wx = {
      createOffscreenCanvas: ({ width, height }) => createCanvas(width, height),
      getFileSystemManager: () => ({ statSync, readFileSync, writeFileSync() {}, unlinkSync() {} }),
    }
    const { convert } = require('./lib/pdf-import')
    const result = await convert(
      file,
      () => {},
      undefined,
      () => require('./pdfengine/render'),
    )
    return { pages: result.pages, play: require('./lib/engine').timeline }
  } finally {
    globalThis.wx = previous
  }
}
