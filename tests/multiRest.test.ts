import assert from 'node:assert/strict'
import test from 'node:test'
import { multiRestCount } from '../src/meter.ts'
import { mergeScan } from '../src/scanUpgrade.ts'
import type { Bar } from '../src/model.ts'

test('多小节休止必须在上下谱表都有粗横线和相同数字', () => {
  const upper = { x: 0, end: 300, y: 64, d: 20 }
  const lower = { ...upper, y: 260 }
  const two = [
    '0111110',
    '1100111',
    '1100011',
    '0000111',
    '0001100',
    '0011000',
    '0110001',
    '1111111',
    '1100110',
  ]
  const read = (line: boolean, digit: boolean) =>
    multiRestCount(
      (x, y) => {
        const top = y < 160
        const offset = y - (top ? upper : lower).y
        if (Math.abs(offset - 40) <= 7 && (top || line)) return 1
        return (top || digit) && two[Math.floor((offset + 42) / 4)]?.[Math.floor((x - 136) / 4)] === '1'
          ? 1
          : 0
      },
      upper,
      lower,
      0,
      300,
    )
  assert.equal(read(true, true), 2)
  assert.equal(read(false, true), 1)
  assert.equal(read(true, false), 1)
})

test('旧谱仅允许完整覆盖的空小节拆分，保留后续手改音符', () => {
  const rest: Bar = { x: 50, y: 20, row: 0, w: 200, h: 150, beats: 4, notes: [] }
  const music = { ...rest, x: 250, notes: [{ x: 280, y: 70, m: 64, d: 1, t: 0 }] }
  const edit = { ...music, notes: [{ ...music.notes[0], m: 65, changed: true }] }
  const a = { ...rest, w: 100 },
    b = { ...a, x: 150 }
  const before = [rest, edit]
  assert.deepEqual(mergeScan(before, [a, b, music], 500), [a, b, edit])
  assert.equal(mergeScan(before, [a, { ...b, x: 160 }, music], 500), undefined)
  assert.equal(mergeScan(before, [a, { ...b, notes: music.notes }, music], 500), undefined)
  assert.equal(mergeScan([{ ...rest, notes: edit.notes }, music], [a, b, music], 500), undefined)
})
