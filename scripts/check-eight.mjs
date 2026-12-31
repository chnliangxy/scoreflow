// Run test:pdf --audit on local copies first, then pass the same eight paths here.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { timeline } from '../src/model.ts'

// Each string describes one page, with one bar count per system.
// Counts refer to scanned segments, including the split measures in 钟.
const layouts = new Map([
  ['Wings Of Piano', '23333 333323 33333 32112 22222 22222 22222 222222 33222'],
  ['《玻璃》', '53343 333333 334333'],
  ['克罗地亚', '32332 222222 222222 222222 222222 222222 222122'],
  ['出埃及记', '35333 3323 33343 33332 11313 3'],
  ['加勒比海盗', '12222 22222 22222 22222 22223 22222 22222 111'],
  ['星空', '2243 3333 443 3222 222'],
  ['野蜂飞舞', '34444 44444 44444 44444 44444 46434'],
  ['钟', '43333 33333 33444 33233 22222 111111 11222 22222 23333 332233 33434'],
])
let totalPages = 0,
  totalNotes = 0,
  totalMeasures = 0
for (const file of process.argv.slice(2)) {
  const name = [...layouts.keys()].find((key) => basename(file).startsWith(key))
  assert.ok(name, file)
  const read = (platform) => JSON.parse(readFileSync(file + '.' + platform + '.json', 'utf8'))
  const pages = read('android')
  const rows = pages.map((p) => {
    const counts = []
    for (const b of p.bars) counts[b.row] = (counts[b.row] || 0) + 1
    return counts.join('')
  })
  assert.equal(rows.join(' '), layouts.get(name), name)
  const events = (ps) =>
    ps.map((p) =>
      p.bars.map((b) => [
        b.row,
        b.beats,
        b.signature,
        b.repeat,
        b.continues,
        b.firstEnding,
        b.notes
          .map((n) => {
            assert.ok(n.m >= 21 && n.m <= 108 && n.d > 0 && n.t >= 0 && n.t + n.d <= b.beats + 1e-6, name)
            return [n.m, n.t, n.d, !!n.tie, !!n.grace, n.roll].join('/')
          })
          .sort(),
      ]),
    )
  assert.deepEqual(events(read('wx')), events(pages), name)
  const { entries } = timeline(pages)
  if (name === '出埃及记') {
    assert.deepEqual(
      entries.slice(5, 7).map((e) => e.bar.notes.length),
      [0, 0],
    )
    assert.equal(entries[7].start - entries[5].start, 8)
    assert.equal(entries[8].bar.row, 2)
    const run = entries[23].bar.notes
    assert.equal(run.length, 24)
    for (let i = 0; i < 12; i++) {
      const pair = run.filter((n) => Math.abs(n.t - (2 + i / 6)) < 1e-6)
      assert.equal(pair.length, 2)
      assert.equal(Math.abs(pair[0].m - pair[1].m), 12)
    }
    assert.deepEqual(
      entries[7].bar.notes.map((n) => n.t),
      [3, 3],
    )
  }
  if (name === 'Wings Of Piano') {
    const notes = pages[8].bars[6].notes
    assert.deepEqual(
      notes.slice(0, 6).map((n) => n.t),
      Array.from({ length: 6 }, (_, i) => i / 6),
    )
    assert.equal(notes.filter((n) => n.t === 2 && n.d === 2).length, 6)
  }
  if (name === '野蜂飞舞') {
    const top = pages[5].bars.slice(-3).map((b) => Math.max(...b.notes.map((n) => n.m)))
    assert.deepEqual(top, [105, 81, 105])
  }
  totalPages += pages.length
  totalNotes += pages.flatMap((p) => p.bars).reduce((sum, b) => sum + b.notes.length, 0)
  totalMeasures += entries.at(-1).number
  layouts.delete(name)
}
assert.equal(layouts.size, 0, '请提供完整的八份本地样谱')
console.log({ totalPages, totalMeasures, totalNotes })
