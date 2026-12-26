import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMidi } from '../src/midiFile.ts'
import { readPage, retimePage } from '../src/localScore.ts'
import { createCanvas } from '@napi-rs/canvas'
import { timeline } from '../src/model.ts'

function smf(...tracks: number[][]) {
  return Uint8Array.from([
    77,
    84,
    104,
    100,
    0,
    0,
    0,
    6,
    0,
    tracks.length > 1 ? 1 : 0,
    0,
    tracks.length,
    0,
    96,
    ...tracks.flatMap((t) => [77, 84, 114, 107, 0, 0, 0, t.length + 4, ...t, 0, 255, 47, 0]),
  ])
}
test('MIDI 1 多轨按 PPQ 合并，保留拍号、速度、双手同时起奏及独立时值', () => {
  const data = smf(
    [0, 255, 81, 3, 9, 39, 192, 0, 255, 88, 4, 3, 2, 24, 8],
    [0, 144, 64, 80, 0, 67, 80, 48, 64, 0, 48, 67, 0],
    [0, 145, 48, 75, 129, 64, 129, 48, 0],
  )
  const { bpm, xml, notes } = parseMidi(data)
  assert.equal(bpm, 100)
  assert.match(xml, /<beats>3<\/beats>/)
  assert.match(xml, /<chord\/>/)
  assert.deepEqual(
    [...notes.values()],
    [
      { m: 64, t: 0, d: 0.5 },
      { m: 67, t: 0, d: 1 },
      { m: 48, t: 0, d: 2 },
    ],
  )
})
test('MIDI 0 保留非网格起奏，排除鼓轨，损坏数据不越界', () => {
  const data = smf([0, 153, 40, 90, 32, 144, 70, 80, 96, 128, 70, 0])
  assert.deepEqual([...parseMidi(data).notes.values()], [{ m: 70, t: 1 / 3, d: 1 }])
  assert.throws(() => parseMidi(data.slice(0, -1)), /损坏/)
  assert.throws(() => parseMidi(smf([0, 153, 40, 90])), /打击乐/)
  assert.throws(() => parseMidi(smf([128, 128, 128, 128, 0])), /损坏/)
})

function staff() {
  const c = createCanvas(1100, 640).getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, 1100, 640)
  c.fillStyle = 'black'
  for (const top of [120, 360]) for (let k = 0; k <= 4; k++) c.fillRect(10, top + k * 20 - 1, 1080, 2)
  for (const x of [300, 780]) c.fillRect(x - 1, 120, 2, 320)
  function head(x: number, y: number) {
    c.beginPath()
    c.ellipse(x, y, 11, 9, -0.32, 0, 2 * Math.PI)
    c.fill()
    c.fillRect(x + 9, y - 60, 2, 60)
  }
  const data = () => c.getImageData(0, 0, 1100, 640).data
  return { c, head, data, read: () => readPage(data(), 1100, 640) }
}
test('行中还原后转三个升号，新调延续到后面的小节，前一小节不变', () => {
  const { c, head, read } = staff()
  for (const top of [120, 380]) {
    const sign = (x: number, v: number, natural: boolean) => {
      const y = top + 20 * v
      c.fillRect(x, y - 28, 2, natural ? 42 : 56)
      c.fillRect(x + 9, y - (natural ? 14 : 28), 2, natural ? 42 : 56)
      for (const offset of [-10, 8]) c.fillRect(x, y + offset, 11, 4)
    }
    sign(316, 2, true)
    sign(336, 0.5, true)
    sign(370, 0, false)
    sign(390, 1.5, false)
    sign(410, -0.5, false)
  }
  head(170, 120)
  head(520, 120)
  head(840, 120)
  const { bars } = read()
  assert.deepEqual(
    bars.map((b) => b.notes.map((n) => n.m)),
    [[77], [78], [78]],
  )
})
test('紧贴的四个左手全音符一次起奏，旧矢量谱缺失时也能恢复', () => {
  const { c, head, read, data } = staff()
  head(450, 120)
  for (const y of [370, 390, 410, 430]) {
    c.beginPath()
    c.ellipse(450, y, 15, 10, 0, 0, 2 * Math.PI)
    c.fill()
    c.fillStyle = 'white'
    c.beginPath()
    c.ellipse(450, y, 5, 8, -0.2, 0, 2 * Math.PI)
    c.fill()
    c.fillStyle = 'black'
    c.beginPath()
    c.arc(472, y, 3, 0, 2 * Math.PI)
    c.fill()
  }
  const { bars } = read()
  const chord = bars.find((b) => b.notes.length)!
  assert.equal(chord.notes.filter((n) => n.y > 300).length, 4)
  assert.equal(timeline([{ bars }]).attacks.length, 1)
  chord.notes = chord.notes.filter((n) => n.y < 300)
  const next = retimePage(data(), 1100, 640, bars, 4)
  assert.equal(next.bars.flatMap((b) => b.notes).filter((n) => n.y > 300).length, 4)
})
test('斜杠小符头先于主音短促起奏，不重复演奏和弦', () => {
  const { c, head, read } = staff()
  head(465, 150)
  c.beginPath()
  c.ellipse(420, 160, 6.8, 5.6, -0.4, 0, 2 * Math.PI)
  c.fill()
  c.fillRect(425, 118, 2, 42)
  c.lineWidth = 3
  c.beginPath()
  c.moveTo(418, 145)
  c.lineTo(440, 127)
  c.moveTo(426, 120)
  c.lineTo(438, 141)
  c.stroke()
  const notes = read().bars.flatMap((b) => b.notes)
  assert.equal(notes.length, 2)
  assert.ok(notes[0].grace && notes[0].t < notes[1].t)
  assert.equal(notes[0].t + notes[0].d, notes[1].t)
})
