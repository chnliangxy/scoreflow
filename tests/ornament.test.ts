import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { ScoreMatcher } from '../src/matcher.ts'
import { noteAt } from '../src/noteHit.ts'
import { firstPassBeat, timeline } from '../src/model.ts'

const file = 'output/sample/river.json'
test('内置谱第 24、28、30 小节快速倚音、双手错开与漏音不会带偏小节', { skip: !existsSync(file) }, () => {
  const { attacks } = timeline(JSON.parse(readFileSync(file, 'utf8')).pages)
  const bar = (number: number) => attacks.filter((a) => a.entry.number === number)
  const rhythm = (number: number) =>
    bar(number).map((a) => [a.at - a.entry.start, a.notes.map((n) => [n.m, n.d]).sort()])
  assert.deepEqual(rhythm(28), rhythm(30))
  for (const number of [24, 28, 30]) {
    const group = bar(number)
    const start = group[0].at
    const turn = number === 24 ? 3 : 1.5
    assert.equal(group[6].at - start, turn)
    for (const bpm of [52, 70, 90])
      for (const lead of [0, 0.09])
        for (const omit of [[], [6], [7], [6, 7]]) {
          const matcher = new ScoreMatcher(attacks, start)
          const events: { time: number; keys: number[] }[] = []
          group.forEach((a, i) => {
            if (omit.includes(i)) return
            const time = ((a.at - start) * 60) / bpm
            const keys = a.notes.map((n) => n.m).sort((a, b) => b - a)
            if (lead && keys.length > 1) events.push({ time: time - lead, keys: keys.splice(1) })
            events.push({ time, keys })
          })
          events.push(
            { time: (turn * 60) / bpm - 0.18, keys: number === 24 ? [83, 88] : [83] },
            { time: (turn * 60) / bpm - 0.09, keys: [85] },
          )
          let last = start
          for (const { time, keys } of events.sort((a, b) => a.time - b.time)) {
            const hit = matcher.push(keys, time + 1)
            if (!hit) continue
            assert.equal(hit.entry.number, number)
            assert.ok(hit.at >= last)
            last = hit.at
          }
          assert.equal(last, start + 3.75)
          const next = bar(number + 1)[0]
          assert.equal(
            matcher.push(
              next.notes.map((n) => n.m),
              1 + (4 * 60) / bpm,
            )?.at,
            next.at,
          )
        }
  }
})

test('开头反复之前和之后漏听时仍先回第 1 小节，第二遍后才进第 3 小节', { skip: !existsSync(file) }, () => {
  const { attacks, entries } = timeline(JSON.parse(readFileSync(file, 'utf8')).pages)
  assert.deepEqual(
    entries.slice(0, 5).map((e) => e.number),
    [1, 2, 1, 2, 3],
  )
  for (const skip of [[], [7, 9, 10], [8, 9], [10, 11]]) {
    const matcher = new ScoreMatcher(attacks, 0)
    const hits: number[] = []
    for (const [i, a] of attacks.slice(0, 22).entries()) {
      if (skip.includes(i)) continue
      const match = matcher.push([Math.max(...a.notes.map((n) => n.m))], a.at * 0.86)
      if (!match) continue
      if (i < 20) assert.ok(match.entry.number <= 2)
      hits.push(match.at)
    }
    assert.ok(hits.some((at) => at >= 8 && at < 12))
    assert.equal(hits.at(-1), 16.5)
  }
})

test('第 3 小节点回开头、重开或暂停后续弹时恢复一次反复，保留小节内位置', { skip: !existsSync(file) }, () => {
  const { attacks, entries, total } = timeline(JSON.parse(readFileSync(file, 'utf8')).pages)
  assert.equal(firstPassBeat(entries, 16), 16)
  assert.equal(firstPassBeat(entries, total), total)
  assert.equal(firstPassBeat(entries, 12.375), 4.375)
  const matcher = new ScoreMatcher(attacks, 16)
  for (const from of [0, 1.5, 4, 7.5, 7.75]) {
    const bar = entries[from < 4 ? 0 : 1]
    const note = bar.bar.notes.find((n) => n.t === from - bar.start)
    if (note) {
      const tap = noteAt(entries, 0, note, 2500, 1200, entries[4])!
      assert.equal(firstPassBeat(entries, tap.entry.start + tap.note.t), from)
    }
    const start = firstPassBeat(entries, from + 8)
    assert.equal(start, from)
    matcher.seek(start)
    for (const attack of attacks.filter((a) => a.at >= start && a.at <= 16.5))
      assert.equal(
        matcher.push(
          attack.notes.map((n) => n.m),
          attack.at * 0.86,
        ),
        attack,
      )
  }
})

test('第 2 小节长音后，即使两个短音都漏听也能直接跟到反复的第一拍', { skip: !existsSync(file) }, () => {
  const { attacks } = timeline(JSON.parse(readFileSync(file, 'utf8')).pages)
  const matcher = new ScoreMatcher(attacks, 0)
  for (const a of attacks.filter((a) => a.at <= 16.5 && a.entry.number !== 2)) {
    assert.equal(matcher.push([Math.max(...a.notes.map((n) => n.m))], a.at * 0.86), a)
  }
})
