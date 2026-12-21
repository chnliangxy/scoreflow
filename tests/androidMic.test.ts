import { test } from 'node:test'
import assert from 'node:assert/strict'
import { listenAndroid } from '../src/androidMic.ts'
import { Follower } from '../src/follow.ts'
import { timeline } from '../src/model.ts'

function startMic() {
  const { attacks } = timeline(
    [69, 69].map((m) => ({
      bars: [
        { beats: 1, notes: [{ x: 1, y: 1, m, t: 0, d: 1 }], x: 0, y: 0, w: 10, h: 10, row: 0, repeat: '' },
      ],
    })),
  )
  const log: (string | number)[] = []
  let id = 0
  const session = listenAndroid(
    {
      start: (token) => {
        id = token
      },
      stop: (token) => log.push('stop ' + token),
    },
    new Follower(attacks, 0),
    (hit) => log.push('page ' + hit.entry.page),
    () => log.push('ready'),
    (err) => log.push(err),
    (db) => log.push(Math.round(db)),
  )
  const emit = window.__folioAudio!
  const frame = (time: number, note: boolean) => {
    const bytes = Buffer.alloc(754)
    if (note) bytes[75] = 216
    emit(id, 'frame', bytes.toString('base64'), 48000 / 8192, time - 32, note ? 16384 : 0)
    emit(id, 'frame', bytes.toString('base64'), 48000 / 8192, time, note ? 16384 : 0)
  }
  return { id, session, log, emit, frame }
}

test('Recording waits for the first frame, survives a seek and ignores stale callbacks', (t) => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { setTimeout, clearTimeout } })
  t.after(() => Reflect.deleteProperty(globalThis, 'window'))
  const a = startMic()
  a.emit(a.id, 'permission', '', 0, 0, 0)
  a.emit(a.id, 'starting', '', 0, 0, 0)
  assert.deepEqual(a.log, [])
  a.frame(1000, true)
  a.session.seek(1)
  a.frame(1200, true)
  a.frame(1500, false)
  a.frame(1700, true)
  a.session.stop()
  a.frame(1900, false)
  assert.deepEqual(a.log, [
    'ready',
    -6,
    -6,
    'page 0',
    -6,
    -6,
    -Infinity,
    -Infinity,
    -6,
    -6,
    'page 1',
    'stop ' + a.id,
  ])
  assert.equal(window.__folioAudio, undefined)
  for (const [kind, code] of Object.entries({
    denied: 'M01',
    muted: 'M02',
    silenced: 'M03',
    restricted: 'M04',
    init: 'M05',
    start: 'M06',
    read: 'M07',
    timeout: 'M08',
  })) {
    const next = startMic()
    next.emit(a.id, 'denied', '', 0, 0, 0)
    assert.deepEqual(next.log, [])
    next.emit(next.id, kind, '', 0, 0, 0)
    assert.equal(next.log.length, 2)
    assert.match(String(next.log[1]), new RegExp(code))
    next.session.stop()
    assert.equal(window.__folioAudio, undefined)
  }
})
