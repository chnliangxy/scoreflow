import { KeyActivity } from './keyActivity'
import { PianoFollower } from './follow'
import { listenAndroid } from './androidMic'
import type { Attack } from './model'

let context: AudioContext
const cache = new Map<number, Promise<AudioBuffer>>()
function audio() {
  if (!context || context.state === 'closed') context = new AudioContext()
  return context
}
function rootKey(m: number) {
  return m < 23 ? 21 : Math.round(m / 6) * 6
}
function sample(key: number) {
  if (!cache.has(key)) {
    const name = key === 21 ? 'A0' : (key % 12 ? 'Fs' : 'C') + (Math.floor(key / 12) - 1)
    cache.set(
      key,
      fetch('/piano/' + name + '.mp3')
        .then((r) => r.arrayBuffer())
        .then((data) => audio().decodeAudioData(data))
        .catch((e) => {
          cache.delete(key)
          throw e
        }),
    )
  }
  return cache.get(key)!
}
export function sound(m: number, sustain = false) {
  const ctx = audio()
  const root = rootKey(m)
  return Promise.all([sample(root), ctx.resume()]).then(([buffer]) => {
    playKey(ctx.destination, buffer, m, ctx.currentTime, 0.9, 0.77, sustain)
  })
}
function playKey(
  out: AudioNode,
  buffer: AudioBuffer,
  m: number,
  when: number,
  duration: number,
  volume: number,
  sustain: boolean,
) {
  const ctx = audio()
  const player = ctx.createBufferSource(),
    gain = ctx.createGain()
  player.buffer = buffer
  player.playbackRate.value = 2 ** ((m - rootKey(m)) / 12)
  player.connect(gain).connect(out)
  gain.gain.setValueAtTime(volume, when)
  // Lengthen only the release tail. The attack clock and key lights stay exact.
  gain.gain.setTargetAtTime(0, when + duration, sustain ? 0.43 : 0.11)
  player.start(when)
  player.stop(when + duration + (sustain ? 2.58 : 0.65))
}

export function playback(
  events: Attack[],
  start: number,
  end: number,
  bpm: number,
  update: (beat: number, pitches: number[]) => void,
  failed: () => void,
  sustain: () => boolean,
) {
  const ctx = audio(),
    master = ctx.createGain()
  master.connect(ctx.destination)
  let stopped = false,
    interval = 0
  async function run() {
    await ctx.resume()
    const buffers = new Map<number, AudioBuffer>()
    const keys = Array.from(new Set(events.flatMap((e) => e.notes.map((n) => rootKey(n.m)))))
    await Promise.all(keys.map(async (k) => buffers.set(k, await sample(k))))
    if (stopped) return
    const activity = new KeyActivity()
    let cursor = events.findIndex((e) => e.at >= start - 0.005)
    const sec = 60 / bpm,
      base = ctx.currentTime + 0.045
    function step() {
      const now = ctx.currentTime
      const beat = start + (now - base) / sec
      while (cursor >= 0 && cursor < events.length && events[cursor].at < beat + 0.19 / sec) {
        const ev = events[cursor++]
        if (ev.at < beat - 0.15 / sec) continue
        activity.schedule(ev)
        for (const n of ev.notes)
          playKey(
            master,
            buffers.get(rootKey(n.m))!,
            n.m,
            base + (ev.at - start + (n.roll ?? 0)) * sec,
            (n.d - (n.roll ?? 0)) * sec * 0.96,
            (n.m < 59 ? 0.55 : 0.78) / Math.sqrt(ev.notes.length),
            sustain(),
          )
      }
      const position = Math.min(end, Math.max(start, beat))
      update(position, position >= end ? [] : activity.at(position))
    }
    interval = window.setInterval(step, 32)
    step()
  }
  run().catch(() => {
    if (!stopped) failed()
  })
  return () => {
    stopped = true
    clearInterval(interval)
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.012)
    window.setTimeout(() => master.disconnect(), 120)
  }
}

export function listen(
  events: Attack[],
  start: number,
  tracked: (event: Attack) => void,
  ready: () => void,
  onError: (s: string) => void,
  level: (db: number) => void,
  heard: (notes: number[]) => void,
) {
  const follower = new PianoFollower(events, start, heard)
  if (window.FolioMic) return listenAndroid(window.FolioMic, follower, tracked, ready, onError, level)
  let stopped = false,
    frame = 0,
    stream: MediaStream | undefined,
    source: MediaStreamAudioSourceNode | undefined
  async function begin() {
    if (!navigator.mediaDevices?.getUserMedia) throw Error('需要在 HTTPS 或本机 localhost 下使用麦克风')
    const ctx = audio()
    await ctx.resume()
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    if (stopped) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 8192
    analyser.smoothingTimeConstant = 0
    source = ctx.createMediaStreamSource(stream)
    source.connect(analyser)
    const data = new Float32Array(analyser.frequencyBinCount)
    stream.getAudioTracks()[0].onended = () => {
      if (!stopped) onError('麦克风连接已断开')
    }
    ready()
    function check() {
      analyser.getFloatFrequencyData(data)
      let peak = -Infinity
      for (const db of data) peak = Math.max(peak, db)
      level(peak + 13.5)
      const ev = follower.frame(data, ctx.sampleRate / analyser.fftSize, ctx.currentTime)
      if (ev) tracked(ev)
      if (!stopped) frame = requestAnimationFrame(check)
    }
    check()
  }
  begin().catch((e) => {
    if (stopped) return
    const messages: Record<string, string> = {
      NotAllowedError: '浏览器未获得麦克风访问权限，请检查网站权限和系统麦克风开关',
      NotFoundError: '没有找到可用的麦克风，请检查输入设备',
      NotReadableError: '无法读取麦克风，请关闭其他录音应用后重试',
      AbortError: '录音启动被中断，请重新开启翻谱',
    }
    onError(e instanceof DOMException ? (messages[e.name] ?? '麦克风启动失败（' + e.name + '）') : e.message)
  })
  return {
    seek: (beat: number) => follower.seek(beat),
    stop() {
      stopped = true
      cancelAnimationFrame(frame)
      source?.disconnect()
      stream?.getTracks().forEach((t) => t.stop())
    },
  }
}
