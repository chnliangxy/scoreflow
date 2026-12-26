import test from 'node:test'
import assert from 'node:assert/strict'
import { MidiBytes, MidiKeys, UmpBytes, listenMidi, discoverMidi, type MidiState } from '../src/midi.ts'
import { timeline } from '../src/model.ts'
import { ScoreMatcher } from '../src/matcher.ts'

const { attacks } = timeline(
  [[60, 64, 67], [62], [62], [65]].map((keys, page) => ({
    bars: [
      {
        row: 0,
        x: 0,
        y: 0,
        w: 100,
        h: 100,
        beats: 1,
        notes: keys.map((m) => ({ m, t: 0, d: 1, x: 10, y: 10 + page })),
      },
    ],
  })),
)
test('MIDI 数据分包、运行状态、实时消息、零力度、系统消息', () => {
  const input = new MidiBytes(),
    keys = new MidiKeys()
  const events: number[] = []
  for (const chunk of [
    [0x90, 60],
    [0xf8, 82, 64, 98, 67, 104],
    [0x80, 60, 0, 0x90, 64, 0],
    [0xf0, 12, 13, 0xf7, 60, 75, 0xc1, 4, 0xd1, 120, 0xe1, 1, 2],
  ]) {
    input.read(chunk, 123, (e) => {
      assert.equal(e.time, 123)
      const result = keys.accept(e)
      if (result?.attack) events.push(result.attack)
    })
  }
  assert.deepEqual(events, [60, 64, 67])
  assert.deepEqual(keys.state, { keys: [67], pedal: false, velocity: 104 })
})
test('延音按通道释放，松键和踏板不会产生新的起奏', () => {
  const keys = new MidiKeys()
  const send = (status: number, key: number, value: number) => keys.accept({ status, key, value, time: 1 })
  send(144, 60, 70)
  send(145, 60, 90)
  assert.deepEqual(send(176, 64, 127), {})
  assert.deepEqual(send(128, 60, 0), {})
  send(177, 123, 0)
  assert.deepEqual(keys.state.keys, [60])
  send(176, 64, 0)
  assert.deepEqual(keys.state.keys, [])
  send(144, 62, 80)
  send(176, 120, 0)
  assert.deepEqual(keys.state.keys, [])
})
test('通道过滤、移调和琴键范围', () => {
  const keys = new MidiKeys(2, -12)
  new MidiBytes().read([144, 55, 80, 145, 60, 74, 29, 120], 0, (e) => keys.accept(e))
  assert.deepEqual(keys.state.keys, [48])
})
test('UMP MIDI 1.0 / 2.0，跨包和跨组同音，忽略 SysEx', () => {
  const input = new UmpBytes(),
    keys = new MidiKeys()
  for (const chunk of [
    [0x30, 0x90, 60, 90, 0, 0, 0, 0, 0x41, 0x92],
    [60, 0, 200, 2, 0, 0],
    [0x20, 0x92, 60, 65, 0x21, 0x82, 60, 0],
  ]) {
    input.read(Uint8Array.from(chunk), 1, (e) => keys.accept(e))
  }
  assert.deepEqual(keys.state.keys, [60])
  input.read(Uint8Array.from([0x40, 0x82, 60, 0, 0, 0, 0, 0]), 2, (e) => keys.accept(e))
  assert.deepEqual(keys.state.keys, [])
})
test('MIDI 和弦只前进一次，连续快速同音可跨页，支持定位重弹', () => {
  const m = new ScoreMatcher(attacks, 0, undefined, true)
  const pages = [60, 64, 67, 62, 62, 65].map((k, i) => m.push([k], i * 0.03)?.entry.page)
  assert.deepEqual(pages, [0, undefined, undefined, 1, 2, 3])
  m.seek(1)
  assert.equal(m.push([62], 2)?.entry.page, 1)
})
test('安卓桥接选择设备、静音跟谱、断线释放和迟到回调', () => {
  let active = 0,
    closed = 0,
    ready = false,
    error = ''
  const states: MidiState[] = [],
    pages: number[] = []
  const mock = {
    setTimeout,
    clearTimeout,
    FolioMidi: {
      open: (t: number) => (active = t),
      stop: (t: number) => (closed = t),
      scan: (t: number) => (active = t),
    },
  }
  Object.defineProperty(globalThis, 'window', { value: mock, configurable: true })
  try {
    let count = 0
    const cancel = discoverMidi(
      true,
      (p) => (count = p.length),
      assert.fail,
      () => {},
    )
    window.__folioMidi!(active, 'ports', '[{"id":"ble:0","name":"test","kind":"ble"}]')
    assert.equal(count, 1)
    cancel()
    const session = listenMidi(
      { device: { id: 'ble:0', name: 'test', kind: 'ble' }, channel: 0, transpose: 0 },
      attacks,
      0,
      (e) => pages.push(e.entry.page),
      () => (ready = true),
      (e) => (error = e),
      (s) => states.push(s),
    )
    const receive = window.__folioMidi!
    receive(active, 'ready', '')
    assert.ok(ready)
    const send = (n: number, t: number) => receive(active, 'bytes', btoa(String.fromCharCode(144, n, 80)), t)
    send(60, 100)
    session.seek(2)
    send(62, 450)
    receive(active, 'error', '断开')
    send(65, 600)
    assert.deepEqual(pages, [0, 2])
    assert.equal(error, '断开')
    assert.equal(active, closed)
    assert.deepEqual(states.at(-1)?.keys, [62])
    assert.equal(window.__folioMidi, undefined)
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})

test('下一拍重复和弦内的键时，当前和弦不抢拍', () => {
  const events = timeline([
    {
      bars: [
        {
          row: 0,
          x: 0,
          y: 0,
          w: 200,
          h: 100,
          beats: 2,
          notes: [
            [60, 0],
            [64, 0],
            [64, 1],
          ].map(([m, t]) => ({ m, t, d: 1, x: t, y: 1 })),
        },
      ],
    },
  ]).attacks
  const matcher = new ScoreMatcher(events, 0, undefined, true)
  assert.equal(matcher.push([60], 1)?.at, 0)
  assert.equal(matcher.push([64], 1.008), undefined)
  assert.equal(matcher.push([64], 1.07)?.at, 1)
})
