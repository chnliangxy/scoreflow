import { ScoreMatcher } from './matcher.ts'
import type { Attack } from './model.ts'

export type MidiChoice = { id: string; name: string; kind: 'usb' | 'ble' | 'system' }
export type MidiState = { keys: number[]; pedal: boolean; velocity: number }
export type InputChoice = { device: MidiChoice; channel: number; transpose: number }
type Event = { status: number; key: number; value: number; time: number; group?: number }

// A native port may divide one message across buffers or send several
// messages under running status. Real-time bytes can occur between data bytes.
export class MidiBytes {
  private status = 0
  private first = -1
  read(bytes: ArrayLike<number>, time: number, emit: (e: Event) => void) {
    for (let i = 0; i < bytes.length; i++) {
      const byte = bytes[i]
      if (byte >= 248) continue
      if (byte >= 128) {
        this.status = byte < 240 ? byte : 0
        this.first = -1
      } else if (this.status) {
        const kind = this.status >> 4
        if (kind === 12 || kind === 13) continue
        if (this.first < 0) this.first = byte
        else {
          if (kind === 8 || kind === 9 || kind === 11)
            emit({ status: this.status, key: this.first, value: byte, time })
          this.first = -1
        }
      }
    }
  }
}

// Android UMP transport uses network-order words. Skip non-channel packets
// by their defined size so SysEx, utility and flex data never trigger notes.
export class UmpBytes {
  private pending = new Uint8Array(0)
  read(chunk: Uint8Array, time: number, emit: (e: Event) => void) {
    const b = new Uint8Array(this.pending.length + chunk.length)
    b.set(this.pending)
    b.set(chunk, this.pending.length)
    let i = 0
    while (i < b.length) {
      const type = b[i] >> 4
      const size = 4 * [1, 1, 1, 2, 2, 4, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4][type]
      if (i + size > b.length) break
      const status = b[i + 1],
        kind = status >> 4
      if ((type === 2 || type === 4) && [8, 9, 11].includes(kind)) {
        let value = type === 2 ? b[i + 3] & 127 : b[i + 4] >> 1
        if (type === 4 && kind === 9) value = Math.max(1, value)
        emit({ status, key: b[i + 2] & 127, value, time, group: b[i] & 15 })
      }
      i += size
    }
    this.pending = b.slice(i)
  }
}

export class MidiKeys {
  private down = new Set<number>()
  private sustained = new Set<number>()
  private pedals = new Set<number>()
  private velocity = 0
  private channel: number
  private transpose: number
  constructor(channel = 0, transpose = 0) {
    this.channel = channel
    this.transpose = transpose
  }
  get state(): MidiState {
    return {
      keys: [...new Set([...this.down, ...this.sustained].map((k) => k % 128))].sort((a, b) => a - b),
      pedal: this.pedals.size > 0,
      velocity: this.velocity,
    }
  }
  accept({ status, key, value, group = 0 }: Event) {
    const ch = group * 16 + (status & 15),
      kind = status >> 4
    if (this.channel && this.channel !== (ch % 16) + 1) return
    if (kind === 11) {
      if (![64, 120, 121, 123].includes(key)) return
      if (key === 64 && value >= 64) this.pedals.add(ch)
      else {
        if (key === 64 || key === 121) this.pedals.delete(ch)
        if (key !== 123 || !this.pedals.has(ch))
          for (const k of this.sustained) if (k >> 7 === ch) this.sustained.delete(k)
        if (key === 120 || key === 123)
          for (const k of this.down)
            if (k >> 7 === ch) {
              this.down.delete(k)
              if (key === 123 && this.pedals.has(ch)) this.sustained.add(k)
            }
      }
      return {}
    }
    const m = key + this.transpose
    if (m < 21 || m > 108) return
    const id = ch * 128 + m
    if (kind === 9 && value) {
      this.velocity = value
      this.sustained.delete(id)
      this.down.add(id)
      return { attack: m }
    }
    if (this.down.delete(id) && this.pedals.has(ch)) this.sustained.add(id)
    return {}
  }
}

type NativeMidi = {
  scan: (token: number, bluetooth: boolean) => void
  open: (token: number, id: string) => void
  stop: (token: number) => void
}
declare global {
  interface Window {
    FolioMidi?: NativeMidi
    __folioMidi?: (token: number, type: string, data: string, time?: number) => void
  }
}
let token = 0
let access: MIDIAccess | undefined
export function discoverMidi(
  ble: boolean,
  list: (ports: MidiChoice[]) => void,
  fail: (s: string) => void,
  done: () => void,
) {
  const bridge = window.FolioMidi,
    id = ++token
  let live = true
  if (bridge) {
    window.__folioMidi = (t, type, data) => {
      if (t !== id || !live) return
      if (type === 'done') done()
      if (type === 'ports') list(JSON.parse(data))
      if (type === 'error') fail(data)
    }
    bridge.scan(id, ble)
    return () => {
      live = false
      bridge.stop(id)
      if (token === id) delete window.__folioMidi
    }
  }
  const refresh = () => {
    const ports: MidiChoice[] = []
    access?.inputs.forEach((p) => {
      if (p.state === 'connected')
        ports.push({
          id: p.id,
          name: [p.manufacturer, p.name].filter(Boolean).join(' · ') || 'MIDI ' + (ports.length + 1),
          kind: 'system',
        })
    })
    if (live) list(ports)
  }
  if (!navigator.requestMIDIAccess)
    fail('当前浏览器不支持 Web MIDI，请使用支持 MIDI 的浏览器和 HTTPS，或安装安卓版。')
  else
    navigator
      .requestMIDIAccess({ sysex: false })
      .then((a) => {
        if (!live) return
        access = a
        a.addEventListener('statechange', refresh)
        refresh()
      })
      .catch(() => {
        if (live) fail('无法访问 MIDI，请检查网站的 MIDI 权限及系统连接。')
      })
  return () => {
    live = false
    access?.removeEventListener('statechange', refresh)
  }
}

export function listenMidi(
  choice: InputChoice,
  events: Attack[],
  start: number,
  tracked: (event: Attack) => void,
  ready: () => void,
  fail: (s: string) => void,
  changed: (s: MidiState) => void,
) {
  const id = ++token,
    bridge = window.FolioMidi
  const matcher = new ScoreMatcher(events, start, undefined, true)
  let bytes = new MidiBytes(),
    ump = new UmpBytes(),
    keys = new MidiKeys(choice.channel, choice.transpose)
  let stopped = false
  const timer = window.setTimeout(() => error('MIDI 连接超时，请检查设备后重新选择'), 12000)
  const connected = () => {
    window.clearTimeout(timer)
    if (!stopped) ready()
  }
  const error = (s: string) => {
    if (!stopped) {
      stop()
      fail(s)
    }
  }
  const receive = (e: Event) => {
    if (stopped) return
    const result = keys.accept(e)
    if (!result) return
    if (result.attack !== undefined) {
      const hit = matcher.push([result.attack], e.time / 1000)
      if (hit) tracked(hit)
    }
    changed(keys.state)
  }
  const port = bridge ? undefined : access?.inputs.get(choice.device.id)
  const message = (e: MIDIMessageEvent) => {
    if (e.data) bytes.read(e.data, e.timeStamp, receive)
  }
  const check = () => {
    if (port?.state === 'disconnected') error('MIDI 已断开，请重新连接设备')
  }
  function stop() {
    if (stopped) return
    stopped = true
    window.clearTimeout(timer)
    if (bridge) {
      bridge.stop(id)
      if (token === id) delete window.__folioMidi
    }
    if (port) {
      port.removeEventListener('midimessage', message)
      port.removeEventListener('statechange', check)
      void port.close().catch(() => {})
    }
  }
  if (bridge) {
    window.__folioMidi = (t, type, data, time) => {
      if (t !== id || stopped) return
      if (type === 'ready') connected()
      if (type === 'error') error(data)
      if (type === 'bytes' || type === 'ump')
        (type === 'ump' ? ump : bytes).read(
          Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
          time ?? performance.now(),
          receive,
        )
    }
    bridge.open(id, choice.device.id)
  } else if (port && port.state === 'connected') {
    port.addEventListener('statechange', check)
    port
      .open()
      .then(() => {
        if (stopped) {
          if (token === id) void port.close().catch(() => {})
          return
        }
        port.addEventListener('midimessage', message)
        connected()
      })
      .catch(() => error('无法打开 MIDI 端口，请检查连接和权限'))
  } else error('没有找到该 MIDI 端口，请重新选择')
  return {
    stop,
    seek(beat: number) {
      bytes = new MidiBytes()
      ump = new UmpBytes()
      keys = new MidiKeys(choice.channel, choice.transpose)
      changed(keys.state)
      matcher.seek(beat)
    },
  }
}
