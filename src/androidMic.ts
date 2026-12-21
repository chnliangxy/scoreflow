import type { Follower } from './follow'
import type { Attack } from './model'

type Microphone = {
  start: (id: number) => void
  stop: (id: number) => void
}

declare global {
  interface Window {
    FolioMic?: Microphone
    __folioAudio?: (
      id: number,
      kind: string,
      encoded: string,
      binHz: number,
      timeMs: number,
      peak: number,
    ) => void
  }
}

const errors: Record<string, string> = {
  denied: '请在「自由钢琴谱」的应用权限中允许使用麦克风（M01）',
  muted: '系统已将麦克风静音，请打开系统麦克风开关（M02）',
  silenced: '系统暂停了录音，请结束通话或其他录音后重试（M03）',
  restricted: '应用已获授权，但系统限制了录音，请检查隐私设置（M04）',
  init: '麦克风初始化失败，请断开外接音频设备后重试（M05）',
  start: '录音启动失败，请关闭其他录音应用后重试（M06）',
  read: '麦克风数据读取中断，请重新开启翻谱（M07）',
  timeout: '没有收到录音数据，请重新开启翻谱（M08）',
  bridge: '无法连接安卓录音服务，请重新打开自由钢琴谱（M09）',
}

let nextId = 0

export function listenAndroid(
  mic: Microphone,
  follower: Follower,
  tracked: (event: Attack) => void,
  ready: () => void,
  onError: (s: string) => void,
  level: (db: number) => void,
) {
  const id = ++nextId
  let bins = new Float32Array(0)
  let connected = false
  let timer: number | undefined
  let stopped = false

  function stop() {
    if (stopped) return
    stopped = true
    window.clearTimeout(timer)
    if (window.__folioAudio === receive) delete window.__folioAudio
    mic.stop(id)
  }
  function fail(code: string) {
    if (stopped) return
    stop()
    onError(errors[code] ?? errors.bridge)
  }
  function watch() {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => fail('timeout'), 8000)
  }
  const receive: Window['__folioAudio'] = (token, kind, encoded, binHz, timeMs, peak) => {
    if (stopped || token !== id) return
    if (kind === 'permission') {
      window.clearTimeout(timer)
      return
    }
    if (kind === 'starting') return watch()
    if (kind !== 'frame') return fail(kind)
    watch()
    const bytes = atob(encoded)
    if (bins.length !== bytes.length) bins = new Float32Array(bytes.length)
    for (let k = 0; k < bins.length; k++) bins[k] = bytes.charCodeAt(k) / 2 - 128
    if (!connected) {
      connected = true
      ready()
    }
    level(20 * Math.log10(peak / 32768))
    const match = follower.frame(bins, binHz, timeMs / 1000)
    if (match) tracked(match)
  }
  window.__folioAudio = receive
  watch()
  try {
    mic.start(id)
  } catch {
    fail('bridge')
  }
  return { stop, seek: (beat: number) => follower.seek(beat) }
}
