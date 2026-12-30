import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { timeline, firstPassBeat } from '../src/model.ts'

const require = createRequire(resolve(process.env.WECHAT_ROOT, 'mini/app.js'))
const wx = require('./lib/engine')
// System starts read from the supplied scan. The long cadenza spans
// three systems, and the phrase change splits a measure at a line break.
const starts = [
  [1, 5, 8, 11, 14],
  [17, 20, 23, 26, 29],
  [32, 35, 38, 42, 46],
  [50, 53, 56, 58, 61],
  [64, 66, 68, 70, 72],
  [74, 75, 76, 77, 78, 78],
  [78, 79, 80, 82, 84],
  [86, 88, 90, 92, 94],
  [96, 97, 100, 103, 106],
  [109, 112, 115, 117, 119, 122],
  [125, 128, 131, 135, 138],
]
const read = (platform) => JSON.parse(readFileSync(process.argv[2] + '.' + platform + '.json', 'utf8'))
function check(platform, play, firstPass) {
  const { entries, attacks, total } = play(read(platform))
  const rows = starts.map(() => [])
  for (const e of entries) {
    rows[e.page][e.bar.row] ??= e.number
    assert.equal(firstPass(entries, e.start), e.start)
  }
  assert.deepEqual(rows, starts)
  const segments = (n) => entries.filter((e) => e.number === n)
  assert.equal(segments(78).length, 3)
  assert.deepEqual(
    segments(97).map((e) => e.bar.beats),
    [1.5, 1.5],
  )
  assert.equal(segments(98)[0].start - segments(97)[0].start, 3)
  assert.equal(entries.at(-1).number, 141)
  assert.ok(attacks.every((a, i) => !i || a.at > attacks[i - 1].at))
  return {
    total,
    events: attacks.map((a) => [
      a.entry.number,
      a.at.toFixed(6),
      a.notes.map((n) => [n.m, n.d.toFixed(6)]).sort(),
    ]),
  }
}
assert.deepEqual(check('android', timeline, firstPassBeat), check('wx', wx.timeline, wx.firstPassBeat))
console.log('双端《钟》57 行、141 个印刷小节及演奏事件通过')
