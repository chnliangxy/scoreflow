import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ScoreMatcher } from '../src/matcher.ts'
import { timeline } from '../src/model.ts'

const bars = [
  [48, 50, 52, 53, 55, 57],
  [60, 64, 67, 72, 67, 64],
  [74, 77, 81, 79, 77, 75],
  [56, 61, 65, 68, 70, 68],
  [84, 83, 79, 80, 82, 85],
]
function setup(beat = 0, score = bars, repeats: string[] = []) {
  const { attacks } = timeline(
    score.map((keys, i) => ({
      bars: [
        {
          x: 0,
          y: 0,
          w: 200,
          h: 30,
          row: 0,
          beats: keys.length,
          repeat: repeats[i],
          notes: keys.map((m, t) => ({ m, t, d: 1, x: t, y: 1 })),
        },
      ],
    })),
  )
  const matcher = new ScoreMatcher(attacks, beat)
  let time = 0
  const play = (...keys: number[]) => keys.map((m) => matcher.push([m], (time += 0.32))?.at)
  return { play, matcher }
}

test('The phrase can skip notes, tolerate a wrong key, and include a neighboring semitone', () => {
  const { play } = setup()
  assert.equal(play(48, 52, 89, 53, 55, 57).at(-1), 5)
  assert.equal(play(60, 64, 68).at(-1), 8)
  assert.equal(play(72, 67, 64).at(-1), 11)
})
test('Monitor two bars in both directions across pages and wait for a phrase to move back', () => {
  const { play } = setup(12)
  for (const i of [0, 2, 4, 2]) {
    assert.deepEqual(play(...bars[i].slice(0, 4)), [undefined, undefined, undefined, i * 6 + 3])
  }
})
test('Avoid distant guesses, stale matches and changes on a single stray key', () => {
  const { play, matcher } = setup(0)
  assert.deepEqual(play(84, 83, 79, 80, 82, 85), Array(6).fill(undefined))
  matcher.seek(18)
  assert.deepEqual(play(60, 64), [undefined, undefined])
  matcher.seek(18)
  assert.equal(play(67)[0], undefined)
  assert.equal(play(56)[0], 18)
  assert.equal(play(68)[0], undefined)
})
test('Recover when a missed note is followed by the next page', () => {
  const { play } = setup(0)
  assert.equal(play(48, 50, 53, 55, 60, 64).at(-1), 7)
})
test('An on-time last key takes priority over restarting the same passage', () => {
  const { play, matcher } = setup(6)
  assert.equal(play(60, 64, 67, 72).at(-1), 9)
  assert.deepEqual(play(60, 64, 67), [undefined, 11, undefined])
  assert.equal(matcher.push([52, 74], 3)?.at, 12)
})

test('An established passage can still restart on a distinct phrase in the same bar', () => {
  const { play } = setup()
  assert.deepEqual(play(...bars[0]), [0, 1, 2, 3, 4, 5])
  assert.deepEqual(play(48, 50, 52, 53, 55), [undefined, undefined, undefined, 3, 4])
})

test('Even a complete competing phrase loses to the expected next key', () => {
  const { play } = setup(6, [bars[0], [65, 66, 68, 70, 53, 59]])
  assert.deepEqual(play(65, 66, 68, 70), [6, 7, 8, 9])
  assert.deepEqual(play(48, 50, 52, 53, 59), [undefined, undefined, undefined, 10, 11])
})

test('Several dropped attacks can be bridged on tempo or confirmed by two local onsets', () => {
  const { matcher } = setup()
  for (const i of [0, 1, 2, 7, 8]) assert.equal(matcher.push([bars.flat()[i]], i * 0.25)?.at, i)
  const { play } = setup()
  assert.deepEqual(play(48, 55, 57, 60), [0, undefined, 5, 6])
})

test('Staggered chord notes help confirm a position without double advancing', () => {
  const { matcher } = setup()
  assert.equal(matcher.push([36], 0), undefined)
  assert.equal(matcher.push([48], 0.035)?.at, 0)
  assert.equal(matcher.push([50], 0.055), undefined)
  assert.equal(matcher.push([50], 0.4)?.at, 1)
})

test('A pause breaks the phrase, so old evidence cannot cause a jump', () => {
  const { matcher } = setup(12)
  matcher.push([48], 0)
  matcher.push([50], 0.4)
  assert.equal(matcher.push([52], 4), undefined)
  assert.equal(matcher.push([74], 5)?.at, 12)
})

test('A missed penultimate note can still finish a well established bar', () => {
  const { play } = setup()
  assert.equal(play(48, 50, 52, 53, 57).at(-1), 5)
})

test('A note arriving on the learned beat bridges one missed attack immediately', () => {
  const { matcher } = setup()
  assert.equal(matcher.push([48], 0)?.at, 0)
  assert.equal(matcher.push([50], 0.22)?.at, 1)
  assert.equal(matcher.push([52], 0.44)?.at, 2)
  assert.equal(matcher.push([55], 0.88)?.at, 4)
})
test('After losing an established position, reacquire a clear phrase four bars ahead', () => {
  const { play } = setup()
  assert.deepEqual(play(48, 50, 52), [0, 1, 2])
  const recovered = play(84, 83, 79, 80, 82, 85)
  assert.equal(recovered.at(-1), 29)
})

test('A stray key cannot pull a repeated motif away from the selected occurrence', () => {
  const motif = [81, 69, 76, 69, 81, 83, 81, 80]
  const { matcher } = setup(0, [motif, motif, motif])
  for (const start of [0, 8, 16]) {
    matcher.seek(start)
    matcher.push([69], 0)
    for (const [i, key] of motif.entries()) {
      assert.equal(matcher.push([key], 0.1 + i * 0.22)?.at, start + i)
    }
  }
})

test('Wait for the distinguishing note when two nearby bars share a phrase', () => {
  const score = [
    [60, 64, 67, 72, 73, 75],
    [82, 83, 84, 85, 86, 87],
    [60, 64, 67, 70, 69, 68],
  ]
  for (const start of [0, 12]) {
    const { play } = setup(6, score)
    assert.deepEqual(play(60, 64, 67), [undefined, undefined, undefined])
    assert.deepEqual(play(...score[start / 6].slice(3)), [start + 3, start + 4, start + 5])
  }
})

test('A repeated phrase stays on course after an extra attack and a missing note', () => {
  const motif = [81, 69, 76, 69, 81, 83, 81, 80]
  const { matcher } = setup(0, [motif, motif, motif])
  for (let i = 0; i < 24; i++) {
    if (i === 7) continue
    if (i === 5 || i === 10) matcher.push([69], i * 0.205 - 0.1)
    const match = matcher.push([motif[i % 8]], i * 0.205)
    assert.equal(match?.at, i)
  }
})

test('Follow a written repeat on both passes and then continue past the repeat sign', () => {
  const { play } = setup(0, bars, ['LEFT', '', '', 'RIGHT'])
  const phrase = bars.slice(0, 4).flat()
  const keys = [...phrase, ...phrase, ...bars[4]]
  assert.deepEqual(
    play(...keys),
    keys.map((_, i) => i),
  )
})

test('A rapid grace turn cannot start a different phrase, but written turns and repeats advance', () => {
  const { matcher } = setup(0, [
    [83, 81, 80, 71],
    [85, 83, 81, 79],
  ])
  assert.equal(matcher.push([83], 0)?.at, 0)
  assert.equal(matcher.push([85], 0.09), undefined)
  assert.equal(matcher.push([83], 0.18), undefined)
  assert.equal(matcher.push([81], 0.4)?.at, 1)
  const written = setup(0, [[83, 85, 83, 83, 81]])
  for (const [i, m] of [83, 85, 83, 83, 81].entries()) assert.equal(written.matcher.push([m], i * 0.1)?.at, i)
})

test('A staggered left hand does not let a delayed right hand steal the next repeated note', () => {
  const { attacks } = timeline([
    {
      bars: [
        {
          x: 0,
          y: 0,
          w: 200,
          h: 40,
          row: 0,
          beats: 1,
          notes: [
            { m: 56, t: 0 },
            { m: 81, t: 0 },
            { m: 81, t: 0.25 },
            { m: 83, t: 0.375 },
          ].map((n) => ({ ...n, x: 0, y: 0, d: 0.125 })),
        },
      ],
    },
  ])
  const matcher = new ScoreMatcher(attacks, 0)
  assert.equal(matcher.push([56], 0)?.at, 0)
  assert.equal(matcher.push([81], 0.09), undefined)
  assert.equal(matcher.push([81], 0.3)?.at, 0.25)
  assert.equal(matcher.push([83], 0.4)?.at, 0.375)
})
