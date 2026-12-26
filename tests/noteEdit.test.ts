import { createCanvas } from '@napi-rs/canvas'
import { engrave } from '../src/engrave.ts'
import { placeNote } from '../src/noteEdit.ts'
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

test('校音后位置、音高、时值和命中同步，重复编辑始终保留最初位置', () => {
  const first = bar.notes[0]
  const edited = placeNote(bar, first, first.m + 12, 2, 2)
  const result = reviseBar(bar, 0, edited)
  assert.equal(edited.y, 25)
  assert.equal(edited.x, 200)
  assert.equal(editHit([result], edited, 1, false)?.note, 0)
  assert.equal(editHit([result], first, 1, false), undefined)
  assert.equal(timeline([{ bars: [result] }]).attacks[0].notes[0].d, 2)
  const restored = placeNote(result, result.notes[0], first.m, first.t, first.d)
  assert.deepEqual([restored.x, restored.y], [first.x, first.y])
  assert.equal(edited.printed?.x, first.x)
})

test('预览和保存均擦除旧符头并重画空心音符，忽略后移除', () => {
  const b = { ...bar, h: 400, notes: [{ x: 140, y: 90, m: 69, d: 1, t: 0, space: 20 }] }
  const edit = placeNote(b, b.notes[0], 72, 0, 2)
  function render(mute: boolean, focus: boolean) {
    const c = createCanvas(400, 400),
      ctx = c.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, 400, 400)
    ctx.fillStyle = 'black'
    for (let y = 40; y <= 120; y += 20) ctx.fillRect(0, y, 400, 1)
    ctx.beginPath()
    ctx.ellipse(140, 90, 11, 9, -0.4, 0, 2 * Math.PI)
    ctx.fill()
    ctx.fillRect(150, 22, 2, 68)
    const result = reviseBar(b, 0, { ...edit, mute })
    engrave(ctx as unknown as CanvasRenderingContext2D, [result], focus ? result.notes[0] : undefined)
    return (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[0]
  }
  for (const preview of [true, false]) {
    const value = render(false, preview)
    assert.ok(value(140, 90) > 230)
    assert.ok(value(140, 70) > 230)
    assert.ok(value(140, 63) < 100)
    assert.ok(value(151, 34) > 225)
  }
  assert.ok(render(true, false)(140, 63) > 230)
})
