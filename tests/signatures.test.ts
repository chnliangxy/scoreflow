import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage, retimePage } from '../src/localScore.ts'

function staff() {
  const w = 1000,
    h = 620
  const c = createCanvas(w, h).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'black'
  for (const top of [120, 360]) for (let k = 0; k < 5; k++) c.fillRect(30, top + 20 * k - 1, 940, 2)
  function note(x: number, y: number) {
    c.beginPath()
    c.ellipse(x, y, 11, 9, -0.35, 0, Math.PI * 2)
    c.fill()
    c.fillRect(x + 9, y - 64, 2, 64)
  }
  function flat(x: number, y: number) {
    c.fillRect(x, y - 36, 2, 48)
    c.beginPath()
    c.moveTo(x, y - 7)
    c.bezierCurveTo(x + 17, y - 16, x + 17, y - 3, x, y + 10)
    c.lineWidth = 3
    c.stroke()
  }
  const data = () => c.getImageData(0, 0, w, h).data
  return {
    c,
    note,
    flat,
    read: () => readPage(data(), w, h),
    refresh: (bars: ReturnType<typeof readPage>['bars']) => retimePage(data(), w, h, bars, 4).bars,
  }
}

test('双低音谱表的降 B 按低音谱号定位，旧谱按新调号重算且不累加', () => {
  const { c, note, flat, read, refresh } = staff()
  for (const top of [120, 360]) {
    for (const dy of [10, 30]) {
      c.beginPath()
      c.arc(95, top + dy, 4, 0, Math.PI * 2)
      c.fill()
    }
    note(380, top + 60)
  }
  const cached = read().bars
  assert.deepEqual(
    cached[0].notes.map((n) => n.m),
    [47, 47],
  )
  for (const top of [120, 360]) flat(120, top + 60)
  const result = read()
  assert.deepEqual(result.keys, [-1])
  for (const bars of [result.bars, refresh(cached), refresh(refresh(cached))])
    assert.deepEqual(
      bars[0].notes.map((n) => n.m),
      [46, 46],
    )
})

test('开头的单根符干不是降号，保留第一个音和两手的本位 B', () => {
  const { note, read } = staff()
  note(114, 180)
  note(380, 160)
  note(570, 420)
  const { keys, bars } = read()
  assert.deepEqual(keys, [0])
  assert.deepEqual(
    bars[0].notes.map((n) => n.m),
    [67, 71, 47],
  )
})

test('重降记号只作用于本小节内同谱表同八度的音', () => {
  const { c, note, flat, read } = staff()
  flat(253, 160)
  flat(270, 160)
  for (const x of [300, 430, 770]) note(x, 160)
  note(530, 420)
  c.fillRect(649, 120, 2, 320)
  assert.deepEqual(
    read().bars.map((b) => b.notes.map((n) => n.m)),
    [[69, 69, 47], [71]],
  )
})
