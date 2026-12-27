import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PianoFollower } from '../src/follow.ts'
import { timeline } from '../src/model.ts'

function listener() {
  const bar = { beats: 1, notes: [{ x: 1, y: 1, m: 69, t: 0, d: 1 }], x: 0, y: 0, w: 10, h: 10, row: 0 }
  const { attacks } = timeline([{ bars: [bar] }, { bars: [bar] }])
  const heard: number[][] = [],
    hits: number[] = []
  const follower = new PianoFollower(attacks, 0, (notes) => heard.push(notes))
  let time = 0
  function send(hz: number, db: number) {
    const bins = new Float32Array(4500).fill(-114)
    if (hz) bins[hz] = db
    const hit = follower.frame(bins, 1, time)
    if (hit) hits.push(hit.entry.page)
    time += 1 / 32
  }
  function silence() {
    for (let i = 0; i < 12; i++) send(0, -114)
  }
  function key() {
    for (const db of [-62, -48, -38, -34, -35, -37, -39, -41, -43, -45, -47, -50]) send(440, db)
  }
  return { follower, send, key, silence, heard, hits }
}

test('Brief speech-like pitch slides and a continuous tone do not show a note or move the score', () => {
  const { send, silence, heard, hits, key } = listener()
  for (const hz of [434, 436, 438, 440, 442, 444, 446, 448]) send(hz, -38)
  silence()
  for (let i = 0; i < 20; i++) send(440, -38)
  silence()
  assert.deepEqual(heard, [])
  assert.deepEqual(hits, [])
  key()
  silence()
  key()
  silence()
  assert.deepEqual(heard, [[69], [69]])
  assert.deepEqual(hits, [0, 1])
})

test('Manual positioning discards unconfirmed microphone input', () => {
  const { send, silence, heard, hits, follower, key } = listener()
  for (const db of [-56, -42, -38, -39, -40]) send(440, db)
  follower.seek(1)
  silence()
  assert.deepEqual(heard, [])
  key()
  silence()
  assert.deepEqual(hits, [1])
})

test('A slow attack is reconsidered after the initial transient, without retriggering its tail', () => {
  const { send, silence, heard, hits } = listener()
  silence()
  for (const db of [
    -65, -48, -43, -40, -38, -36, -34, -33, -32, -33, -34, -35, -36, -37, -38, -42, -46, -50, -54, -57, -60,
    -62, -64,
  ])
    send(440, db)
  for (const db of [-66, -65, -64, -64, -63, -62, -61, -62, -63, -64, -65, -66]) send(440, db)
  silence()
  assert.deepEqual(heard, [[69]])
  assert.deepEqual(hits, [0])
})

test('Sparse capture frames can confirm a piano attack and never advance on a pause', () => {
  const bar = { beats: 1, notes: [{ x: 1, y: 1, m: 69, t: 0, d: 1 }], x: 0, y: 0, w: 10, h: 10, row: 0 }
  const { attacks } = timeline([{ bars: [bar, bar] }])
  const f = new PianoFollower(attacks, 0)
  const bins = new Float32Array(4500).fill(-120)
  const hits: number[] = []
  let t = 0
  for (const db of [-60, -42, -36, -38, -42, -46, -51, -56, -61, -68, -100, -100, -100, -100]) {
    bins[440] = db
    const hit = f.frame(bins, 1, t)
    t += 1 / 16
    if (hit) hits.push(hit.at)
  }
  assert.deepEqual(hits, [0])
  assert.equal(f.frame(bins, 1, 8), undefined)
})

test('低音 G 基频缺失时跟随共同起音的泛音，后续独立的 G3 仍可识别', () => {
  const melody = [43, 50, 55, 57, 58, 55, 58]
  const { attacks } = timeline([
    {
      bars: [
        {
          beats: 4,
          x: 0,
          y: 0,
          w: 400,
          h: 120,
          row: 0,
          notes: melody.map((m, i) => ({ x: i * 40, y: 50, m, d: 0.5, t: i * 0.5 + (i >= 4 ? 0.5 : 0) })),
        },
      ],
    },
  ])
  const heard: number[][] = [],
    hits: number[] = []
  const follower = new PianoFollower(attacks, 0, (notes) => heard.push(notes))
  let time = 0
  function frame(peaks: number[], db: number) {
    const bins = new Float32Array(4500).fill(-110)
    peaks.forEach((freq, i) => {
      bins[freq] = db - i * 4
    })
    const ev = follower.frame(bins, 1, time)
    time += 1 / 32
    if (ev) hits.push(ev.at)
  }
  function silence() {
    for (let i = 0; i < 12; i++) frame([], -110)
  }
  silence()
  for (const peaks of [
    [196, 294, 392],
    [147, 294, 440],
    [196, 392, 588],
    [220, 440, 660],
    [233, 466, 699],
    [196, 392, 588],
    [233, 466, 699],
  ]) {
    for (const db of [-54, -45, -36, -30, -32, -34, -37, -40, -44, -47, -50]) frame(peaks, db)
    silence()
  }
  assert.deepEqual(
    hits,
    attacks.map((a) => a.at),
  )
  assert.deepEqual(
    heard,
    melody.map((m) => [m]),
  )
})

function bassFrames(m: number, frequencies: number[], levels: number[]) {
  const bar = { beats: 1, notes: [{ x: 1, y: 1, m, t: 0, d: 1 }], x: 0, y: 0, w: 10, h: 10, row: 0 }
  const { attacks } = timeline([{ bars: [bar] }])
  const heard: number[][] = []
  const f = new PianoFollower(attacks, 0, (notes) => heard.push(notes))
  const hits: number[] = []
  levels.forEach((db, i) => {
    const bins = new Float32Array(9000).fill(-114)
    frequencies.forEach((hz, k) => (bins[hz * 2] = db - 4 * k))
    const hit = f.frame(bins, 0.5, i / 32)
    if (hit) hits.push(hit.at)
  })
  return { heard, hits }
}
test('稳定的谐波背景不显示为按键，也不推进跟谱', () => {
  assert.deepEqual(bassFrames(55, [196, 392, 588], Array(20).fill(-32)), { heard: [], hits: [] })
})
test('从低音余响中开始听音时不推断新的低音起奏', () => {
  const { hits } = bassFrames(
    43,
    [196, 294, 392],
    Array.from({ length: 18 }, (_, i) => -30 - i * 2),
  )
  assert.deepEqual(hits, [])
})
test('最低键 A0 基频缺失时需要三个同步泛音，单个八度音不足以推进', () => {
  const levels = [-60, -46, -35, -30, -33, -35, -37, -39, -42, -45, -48, -51]
  assert.deepEqual(bassFrames(21, [55, 82.5, 110], levels), { heard: [[21]], hits: [0] })
  assert.deepEqual(bassFrames(21, [55], levels).hits, [])
})
test('录音开始时已在衰减的低音和泛音不当作新按键，静音后快速击键可识别', () => {
  const tail = Array.from({ length: 18 }, (_, i) => -30 - i * 2)
  const freqs = [98, 196, 294, 392]
  assert.deepEqual(bassFrames(43, freqs, tail), { heard: [], hits: [] })
  assert.deepEqual(bassFrames(43, freqs, [...Array(12).fill(-114), ...tail]), { heard: [[43]], hits: [0] })
})
