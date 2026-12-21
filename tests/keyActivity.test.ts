import test from 'node:test'
import assert from 'node:assert/strict'
import { timeline, type Note, type Bar } from '../src/model.ts'
import { KeyActivity, simultaneousHeads, fromTiedHead, playingHeads } from '../src/keyActivity.ts'

const note = (m: number, t: number, d: number, tie = false): Note => ({ x: 10, y: 20, m, t, d, tie })
const bar = (...notes: Note[]): Bar => ({ x: 0, y: 0, w: 100, h: 100, row: 0, beats: 4, notes })
test('Scheduled piano voices light together, hold across attacks, release in rests, and never light early', () => {
  const { attacks } = timeline([
    { bars: [bar(note(54, 0, 2), note(81, 0, 0.5), note(80, 0.5, 1), note(61, 3, 0.25))] },
  ])
  const keys = new KeyActivity()
  for (const e of attacks) keys.schedule(e)
  assert.deepEqual(keys.at(-0.01), [])
  assert.deepEqual(keys.at(0), [54, 81])
  assert.deepEqual(keys.at(0.49), [54, 81])
  assert.deepEqual(keys.at(0.5), [54, 80])
  assert.deepEqual(keys.at(1.5), [54])
  assert.deepEqual(keys.at(2), [])
  assert.deepEqual(keys.at(3), [61])
  assert.deepEqual(keys.at(3.25), [])
})
test('Same key in overlapping voices remains highlighted until both release', () => {
  const keys = new KeyActivity()
  for (const e of timeline([{ bars: [bar(note(60, 0, 2), note(60, 1, 2))] }]).attacks) keys.schedule(e)
  assert.deepEqual(keys.at(1), [60])
  assert.deepEqual(keys.at(2), [60])
  assert.deepEqual(keys.at(3), [])
})
test('Tapping a tied continuation restores the remaining duration alongside a chord without changing normal playback', () => {
  const tie = note(61, 0, 1, true)
  const { attacks, entries } = timeline([
    { bars: [bar(note(61, 3, 1)), bar(tie, note(70, 0, 1), note(61, 1, 1, true), note(65, 2, 1))] },
  ])
  const slice = fromTiedHead(attacks, entries[1], tie)
  assert.deepEqual(
    slice.map((e) => e.at),
    [4, 6],
  )
  assert.deepEqual(
    slice[0].notes.map((n) => [n.m, n.d]),
    [
      [70, 1],
      [61, 2],
    ],
  )
  assert.equal(attacks[1].notes.length, 1)
  assert.equal(tie.d, 1)
  assert.equal(attacks[0].notes[0].d, 3)
})
test('Printed markers follow tied notes onto the next page, keeping the cursor on the new melody', () => {
  const held = { ...note(55, 0, 2, true), x: 28 }
  const melody = { ...note(72, 1, 1), x: 55 }
  const { entries } = timeline([{ bars: [bar(note(55, 3, 1))] }, { bars: [bar(held, melody)] }])
  assert.deepEqual(playingHeads(entries[1], 4.25, [55])?.notes, [held])
  assert.equal(playingHeads(entries[1], 5.25, [55, 72])?.cursorX, 55)
  assert.deepEqual(playingHeads(entries[1], 5.25, [72])?.notes, [melody])
  assert.equal(playingHeads(entries[1], 6, []), undefined)
})

test('选中一个音只带出同拍起奏的其他音，排除延音、静音和上一拍', () => {
  const selected = note(60, 1, 1)
  const { attacks } = timeline([
    {
      bars: [
        bar(
          note(48, 0, 3),
          note(50, 0, 1),
          note(50, 1, 1, true),
          selected,
          { ...note(61, 1, 1), x: 13 },
          { ...note(72, 1, 1), mute: true },
          note(65, 1.25, 1),
        ),
      ],
    },
  ])
  assert.deepEqual(
    simultaneousHeads(selected, attacks[1]).map((n) => n.m),
    [61],
  )
  assert.deepEqual(simultaneousHeads(note(60, 1.125, 0.125, true), attacks[1]), [])
  assert.deepEqual(simultaneousHeads(note(65, 1.25, 1), attacks[2]), [])
})
