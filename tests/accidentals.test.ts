import test from 'node:test'
import assert from 'node:assert/strict'
import { accidental, applyAccidentals } from '../src/accidentals.ts'
import type { Bar } from '../src/model.ts'

function symbol(kind: string) {
  return (x: number, y: number) => {
    x = Math.round(x) - 70
    y = Math.round(y) - 100
    if (y === 0) return 1
    if (kind === 'grace')
      return Number(
        (Math.abs(x) < 2 && y >= -33 && y <= 10) || Math.abs(x + y + 10) < 2 || x * x + (y - 10) ** 2 < 36,
      )
    if (kind === 'flat')
      return Number(
        (Math.abs(x) < 2 && y >= -34 && y <= 11) ||
          (x > 0 && x <= 11 && (Math.abs(Math.abs(y) - 7) < 2 || (x >= 9 && Math.abs(y) <= 7))),
      )
    const end = kind === 'natural' ? 15 : 29
    return Number(
      (Math.abs(x) < 2 && y >= -29 && y <= end) ||
        (Math.abs(x - 10) < 2 && y >= -end && y <= 29) ||
        (x > 0 && x < 10 && Math.abs(Math.abs(y) - 10) <= 3),
    )
  }
}

test('还原、升、降与斜线倚音在谱线上可区分', () => {
  for (const [kind, result] of [
    ['natural', 0],
    ['sharp', 1],
    ['flat', -1],
    ['grace', undefined],
  ] as const)
    assert.equal(accidental(100, 100, 20, 0, symbol(kind)), result, kind)
})
test('临时变音只沿用至本小节同谱表同音高，保留编辑，遇升号重新生效', () => {
  const notes = [100, 150, 200, 250, 300, 350, 400].map((x) => ({
    x,
    y: 100,
    m: x === 300 ? 79 : 78,
    t: 0,
    d: 1,
    changed: x === 300,
  }))
  const bar: Bar = { x: 0, y: 0, w: 450, h: 300, row: 0, beats: 4, notes }
  const written = ({ x }: { x: number }) => ({
    staff: x === 200 ? 1 : 0,
    natural: x === 250 ? 89 : 77,
    octave: 0,
  })
  const nat = symbol('natural'),
    sharp = symbol('sharp')
  applyAccidentals(bar, 20, (x, y) => (x < 200 ? nat(x, y) : sharp(x - 250, y)), written)
  assert.deepEqual(
    notes.map((n) => n.m),
    [77, 77, 78, 78, 79, 78, 78],
  )
  const next = { ...bar, notes: [{ ...notes[0], m: 78 }] }
  applyAccidentals(next, 20, () => 0, written)
  assert.equal(next.notes[0].m, 78)
})
