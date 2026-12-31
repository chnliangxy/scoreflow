import test from 'node:test'
import assert from 'node:assert/strict'
import { ledgers } from '../src/ledger.ts'
import { halfRests, restPlan, shortRests } from '../src/rests.ts'

test('不同分辨率下按尾部和圆点识别八分至三十二分休止符，排除谱线和孤立圆点', () => {
  for (const d of [14, 20])
    for (const slope of [0.26, 0.31, 0.36]) {
      const staff = { y: 40, d }
      const pixel = (x: number, y: number) => {
        const line = (Math.round(y) - staff.y) / d
        if (line >= 0 && line <= 4 && Math.abs(line - Math.round(line)) < 0.05) return 1
        for (const count of [1, 2, 3, 4]) {
          const u = Math.round(x) / d - 4 * count
          const v = line - (count === 1 ? 1.5 : 2.5)
          for (let k = 0; k < count; k++) if (Math.hypot(u - slope * k, v + k) < 0.24) return 1
          if (count < 4 && v >= 1 - count && v <= 1.5 && Math.abs(u - 0.68 + slope * v) < 0.075) return 1
        }
        return 0
      }
      const rests = shortRests(staff, 0, 18 * d, pixel)
      assert.deepEqual(
        rests.map((r) => r.duration),
        [0.5, 0.25, 0.125],
        `d=${d}, slope=${slope}`,
      )
    }
})

test('弱拍进入按本声部休止符定位，时值不足时保留原推断', () => {
  const notes = [60, 180].map((x, index) => ({ x, index, duration: 0.5 }))
  const rests = [30, 120].map((x) => ({ x, duration: 0.5 }))
  const plan = restPlan(notes, rests, 2, 20, () => false)
  assert.deepEqual(
    plan?.map((e) => e.t),
    [0.5, 1.5],
  )
  assert.equal(
    restPlan(notes, rests.slice(1), 2, 20, () => false),
    undefined,
  )
  assert.equal(
    restPlan(notes, [{ x: 61, duration: 0.5 }], 1, 20, () => false),
    undefined,
  )
})

test('同列长音和短休止符共存，后续短音按休止时值定位并保留原长音', () => {
  const notes = [1, 0.25, 0.25, 0.25].map((duration, index) => ({ x: 30 * (index + 1), duration, index }))
  const plan = restPlan(notes, [{ x: 32, duration: 0.25 }], 1, 16, () => false)
  assert.deepEqual(
    plan?.map((e) => e.t),
    [0, 0.25, 0.5, 0.75],
  )
  assert.equal(notes[0].duration, 1)
})

test('以休止符开头的两组三连音需要明确分组，后一拍回到准确拍点', () => {
  const notes = Array.from({ length: 6 }, (_, index) => ({
    x: 60 + 30 * index,
    duration: index === 5 ? 0.5 : 0.125,
    index,
  }))
  const rests = [{ x: 30, duration: 0.125 }]
  const plan = restPlan(notes, rests, 1, 14, (a) => a !== 1 && a !== 4)
  assert.deepEqual(
    plan?.map((e) => e.t),
    [1 / 12, 2 / 12, 3 / 12, 4 / 12, 5 / 12, 0.5],
  )
  assert.deepEqual(
    plan?.map((e) => e.tuplet),
    [true, true, true, true, true, false],
  )
  assert.equal(
    restPlan(notes, rests, 1, 14, () => true),
    undefined,
  )
  assert.equal(
    restPlan(notes, rests, 1, 14, () => false),
    undefined,
  )
})

test('休止符后连续三音共用符杠时不截取前两个误判为三连音', () => {
  const notes = [60, 90, 120].map((x, index) => ({ x, index, duration: 0.125 }))
  const rests = [{ x: 30, duration: 0.125 }]
  assert.equal(
    restPlan(notes, rests, 0.375, 14, () => true),
    undefined,
  )
  assert.deepEqual(
    restPlan(notes, rests, 0.5, 14, () => true)?.map((n) => n.t),
    [0.125, 0.25, 0.375],
  )
})

test('跨谱表判断要求靠近谱表的加线连续，拒绝远处符杠与和弦', () => {
  const staff = { y: 20, d: 20 }
  const count = (lines: number[]) => ledgers(80, 180, staff, 1, (_, y) => Number(lines.includes(y)), true)
  assert.equal(count([140, 160, 180]), 0)
  assert.equal(count([120, 160, 180]), 0)
  assert.equal(count([120, 140, 180]), 3)
})

test('二分休止符区分附点和悬挂的全休止符', () => {
  for (const d of [14, 20, 24]) {
    const rests = halfRests({ y: 0, d }, 0, 14 * d, (x, y) => {
      const u = Math.round(x) / d,
        v = Math.round(y) / d
      return Number(
        Math.abs(v - Math.round(v)) < 0.06 ||
          (Math.abs(u - 3) < 0.62 && v >= 1 && v <= 1.45) ||
          ([7, 11].some((c) => Math.abs(u - c) < 0.62) && v >= 1.6 && v <= 2) ||
          Math.hypot(u - 11.98, v - 1.5) < 0.2,
      )
    })
    assert.deepEqual(
      rests.map((r) => r.duration),
      [2, 3],
    )
  }
})
