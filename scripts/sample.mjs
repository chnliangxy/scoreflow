import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const pages = Array.from({ length: 4 }, (_, i) =>
  JSON.parse(execFileSync('python3', ['scripts/omr.py', 'output/omr/test/page-00' + i])),
)
// Corrections to the example's grace notes, pickup and rhythmic groupings.
// Keep the untouched recognition output in output/omr for comparisons.
function align(page, bar, beats) {
  let last = -100,
    i = -1
  for (const n of pages[page].bars[bar].notes) {
    if (n.x - last > 10) {
      i++
      last = n.x
    }
    n.t = beats[i]
    n.d = Math.min(n.d, 4 - n.t)
    if (!Number.isFinite(n.t)) throw new Error('Invalid calibration')
  }
}
align(0, 6, [0, 0.095, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75])
align(0, 7, [0, 0.5, 1, 1.5, 2, 2.5, 2.9, 3, 3.5, 3.75])
align(0, 9, [0, 0.5, 1, 1.5, 1.75, 2, 2.5, 3, 3.25, 3.5, 3.75])
// The two pickup notes before bar 19 belong to that printed measure.
const [pickup] = pages[1].bars.splice(6, 1)
const bar19 = pages[1].bars[6]
bar19.w += bar19.x - pickup.x
bar19.x = pickup.x
bar19.beats += 0.5
bar19.notes = [...pickup.notes, ...bar19.notes.map((n) => ({ ...n, t: n.t + 0.5 }))]
// Bar 28 repeats the rhythm in bar 30. The small grace notes between
// C#6 and B5 do not add a dot to C#6 or displace the rest of the treble.
const treble28 = pages[2].bars[5].notes.filter((n) => n.y < 1800)
const treble30 = pages[2].bars[7].notes.filter((n) => n.y < 2450)
if (treble28.length !== treble30.length || treble28.some((n, i) => n.m !== treble30[i].m))
  throw Error('第 28 和第 30 小节旋律不一致，请检查样谱')
treble28.forEach((note, i) => {
  note.t = treble30[i].t
  note.d = treble30[i].d
})
align(3, 2, [0, 0.095, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])
align(3, 7, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 3.75])
align(3, 9, [0, 0.5, 1, 1.5, 1.75, 2, 2.5, 3])
for (const [p, b] of [
  [0, 6],
  [3, 2],
])
  pages[p].bars[b].notes[0].d = 0.09
// The slashed grace note before C sharp in bar 4 is not a change of pitch.
for (const note of pages[0].bars[3].notes)
  if (note.y === 1244 && (note.x === 413 || note.x === 640)) note.m = 73
const hash = createHash('sha256').update(readFileSync('output/sample/river.pdf')).digest('hex')
if (hash !== 'b91dcbe822eb82915f2e73e13d9a2d12a3889d2e6821f2968d96cdd0f7590636')
  throw Error('校对数据仅适用于本机原始样谱')
writeFileSync('output/sample/river.json', JSON.stringify({ hash, pages }))
console.log(
  hash,
  pages.map((p) => [p.bars.length, p.bars.flatMap((b) => b.notes).length]),
)
