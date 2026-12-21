import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestNote, editHit, reviseBar } from '../src/noteEdit.ts'
import { timeline } from '../src/model.ts'
const bar = {
  row: 0,
  x: 0,
  y: 0,
  w: 400,
  h: 200,
  beats: 4,
  notes: [
    { x: 100, y: 60, m: 70, d: 0.5, t: 1 },
    { x: 200, y: 80, m: 65, d: 1, t: 2 },
  ],
}
test('补音对齐和弦，两个编辑入口均可选中删除，原谱与撤销快照保持完整', () => {
  const added = suggestNote(bar, { x: 103, y: 82 })
  assert.deepEqual([added.x, added.t, added.d, added.m], [100, 1, 0.5, 65])
  const result = reviseBar(bar, -1, added)
  assert.equal(timeline([{ bars: [result] }]).attacks[0].notes.length, 2)
  for (const adding of [true, false]) assert.equal(editHit([result], added, 1, adding)?.note, 2)
  assert.deepEqual(reviseBar(result, 2), bar)
  assert.equal(result.notes.length, 3)
  assert.equal(reviseBar(result, 0), result)
  assert.equal(editHit([bar], { x: 30, y: 100 }, 1, false), undefined)
})
test('按相邻音符插值补音，被忽略的音仍可点选恢复', () => {
  assert.equal(suggestNote(bar, { x: 150, y: 90 }).t, 1.5)
  const muted = reviseBar(bar, 0, { ...bar.notes[0], mute: true })
  assert.equal(editHit([muted], bar.notes[0], 1, false)?.note, 0)
  assert.equal(timeline([{ bars: [muted] }]).attacks.length, 1)
  assert.equal(timeline([{ bars: [reviseBar(muted, 0, bar.notes[0])] }]).attacks.length, 2)
})
