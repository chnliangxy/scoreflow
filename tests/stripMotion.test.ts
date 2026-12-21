import assert from 'node:assert/strict'
import test from 'node:test'
import { shiftPosition } from '../src/stripMotion.ts'

test('分段移动有明确的终点，前进、回弹均不越界', () => {
  for (const hz of [30, 60, 90, 120]) {
    for (const target of [8, 200, 640, 1280]) {
      let previous = 400
      for (let i = 0; i <= hz; i++) {
        const t = (i * 1000) / hz
        const x = shiftPosition(400, target, t)
        assert.ok(x >= Math.min(target, previous) && x <= Math.max(target, previous))
        if (t >= 320) assert.equal(x, target)
        previous = x
      }
    }
  }
})
