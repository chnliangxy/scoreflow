import test from 'node:test'
import assert from 'node:assert/strict'
import { readMeter, readTempo, tempoMark } from '../src/meter.ts'

// Synthetic type, independent of installed music fonts and personal PDFs.
const type: Record<string, string> = {
  C: '01110 11001 10001 10000 10000 11001 01110',
  0: '01110 11011 10001 10001 10001 11011 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 11011 00011 00110 01100 11000 11111',
  3: '11110 00011 00011 01110 00011 00011 11110',
  4: '00110 01110 01010 11010 11111 00010 00011',
  6: '01110 11000 11000 11110 11011 11011 01110',
  7: '11111 10011 00010 00110 00100 01100 01100',
  8: '01110 11011 11011 01110 11011 11011 01110',
  9: '01110 11011 11011 01111 00011 00011 01110',
}
const w = 550,
  h = 470
const upper = { x: 20, y: 160, d: 24, end: 530 },
  lower = { ...upper, y: 335 }
function fixture() {
  const ink = new Uint8Array(w * h)
  function box(x: number, y: number, width: number, height: number) {
    for (let r = y; r < y + height; r++) ink.fill(1, r * w + x, r * w + x + width)
  }
  function print(label: string, x: number, y: number, sx: number, sy: number) {
    for (const digit of label) {
      const cells = type[digit].replaceAll(' ', '')
      for (let i = 0; i < cells.length; i++)
        if (cells[i] === '1') box(x + (i % 5) * sx, y + Math.floor(i / 5) * sy, sx, sy)
      x += 5 * sx + 3
    }
  }
  for (const staff of [upper, lower])
    for (let i = 0; i < 5; i++) box(staff.x, staff.y + i * staff.d - 1, 510, 3)
  box(200, upper.y, 2, lower.y + 4 * lower.d - upper.y)
  return { ink, box, print }
}

test('小节内换拍，识别上下谱表共有的拍号，并换算为四分音符拍数', () => {
  for (const [n, d, beats] of [
    [3, 4, 3],
    [4, 4, 4],
    [6, 8, 3],
    [7, 8, 3.5],
    [9, 8, 4.5],
    [12, 8, 6],
    [18, 8, 9],
  ]) {
    const { ink, print } = fixture()
    for (const { y } of [upper, lower]) {
      print(String(n), n > 9 ? 220 : 237, y + 3, 6, 6)
      print(String(d), 237, y + 51, 6, 6)
    }
    const meter = readMeter(ink, w, h, upper, lower, 201, 500)
    assert.equal(meter?.beats, beats, n + '/' + d)
    assert.equal(meter.signature, n + '/' + d)
    assert.ok(meter.end >= 266 && meter.end <= 284)
  }
})

test('C 拍号与单手谱表中的相似符号应区分', () => {
  const { ink, print } = fixture()
  print('C', 237, upper.y + 27, 7, 6)
  assert.equal(readMeter(ink, w, h, upper, lower, 201, 500), undefined)
  print('C', 237, lower.y + 27, 7, 6)
  const meter = readMeter(ink, w, h, upper, lower, 201, 500)
  assert.equal(meter?.beats, 4)
  assert.equal(meter.signature, '4/4')
})

test('速度只从带有音符和等号的谱头读取', () => {
  for (const bpm of [90, 120]) {
    const { ink, box, print } = fixture()
    box(90, 80, 22, 3)
    box(90, 87, 22, 3)
    print(String(bpm), 125, 71, 4, 4)
    assert.equal(readTempo(ink, w, h, upper), undefined)
    box(55, 85, 15, 13)
    box(68, 35, 2, 57)
    assert.equal(readTempo(ink, w, h, upper), bpm)
    const bounds = tempoMark(ink, w, h, upper)!
    assert.ok(
      bounds.left < 60 &&
        bounds.right >= 125 + String(bpm).length * 23 - 3 &&
        bounds.top < 85 &&
        bounds.bottom > 85,
    )
  }
})
