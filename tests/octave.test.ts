import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { readPage, retimePage } from '../src/localScore.ts'
import type { Bar } from '../src/model.ts'

const w = 1240,
  h = 640
const columns = [265, 325, 415, 485, 570, 650, 740, 820, 900, 1000, 1120]
function page(marked: boolean, interrupted = false, compact = false) {
  const c = createCanvas(w, h).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, w, h)
  c.fillStyle = 'black'
  for (const top of [140, 420]) {
    for (let j = 0; j < 5; j++) c.fillRect(30, top + 20 * j - 1, 1180, 2)
    for (const x of columns) {
      c.beginPath()
      c.ellipse(x, top + 40, 11, 9, -0.35, 0, Math.PI * 2)
      c.fill()
      c.fillRect(x - 11, top + 40, 2, 64)
    }
  }
  function mark(x: number, y: number, length: number, prefix = true) {
    if (prefix) {
      c.lineWidth = 2
      for (const offset of [-14, 1]) {
        c.beginPath()
        c.ellipse(x, y + offset, 8, 7.5, 0, 0, 2 * Math.PI)
        c.stroke()
      }
      c.font = 'italic 16px serif'
      c.fillText('va', x + 13, y - 5)
    }
    for (let i = 0; i < length; i++) c.fillRect(x + 55 + i * 18, y, 12, 1)
    c.fillRect(x + 55 + length * 18 - 7, y, 1, 15)
  }
  if (compact) {
    mark(560, 60, 1)
    mark(810, 60, 1, false)
  }
  if (marked) {
    mark(305, 338, 7)
    mark(640, 338, 11)
    if (interrupted) {
      mark(255, 60, 16)
      for (let i = 0; i < 12; i++) c.fillRect(625 + i * 18, 60, 12, 1)
    } else mark(560, 60, 8)
    mark(965, 338, 9, false)
  }
  return c.getImageData(0, 0, w, h).data
}
function pitches(bars: Bar[], y: number) {
  return columns.map(
    (x) => bars.flatMap((b) => b.notes).find((n) => Math.abs(n.x - x) < 4 && Math.abs(n.y - y) < 3)!.m,
  )
}
test('两段左手 8va 分别起止，右手独立，无前缀的虚线不移调', () => {
  const base = readPage(page(false), w, h).bars
  const data = page(true)
  const current = readPage(data, w, h).bars
  for (const [y, offsets] of [
    [460, [0, 12, 12, 0, 0, 12, 12, 12, 0, 0, 0]],
    [180, [0, 0, 0, 0, 12, 12, 12, 0, 0, 0, 0]],
  ] as const) {
    const expected = pitches(base, y).map((p, i) => p + offsets[i])
    assert.deepEqual(pitches(current, y), expected)
    const refreshed = retimePage(data, w, h, base, 4).bars
    assert.deepEqual(pitches(refreshed, y), expected)
    assert.deepEqual(pitches(retimePage(data, w, h, refreshed, 4).bars, y), expected)
  }
})
test('八度虚线间距局部变宽后继续移调，终点外不移调', () => {
  const base = pitches(readPage(page(false), w, h).bars, 180)
  const shifted = pitches(readPage(page(true, true), w, h).bars, 180)
  assert.equal(shifted[7] - base[7], 12)
  assert.equal(shifted[8], base[8])
})

test('短 8va 只移高一个和弦，孤立的折线不移调', () => {
  const base = pitches(readPage(page(false), w, h).bars, 180)
  const shifted = pitches(readPage(page(false, false, true), w, h).bars, 180)
  assert.deepEqual(
    shifted,
    base.map((m, i) => (i === 4 ? m + 12 : m)),
  )
})
