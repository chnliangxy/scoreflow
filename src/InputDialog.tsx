import { useEffect, useState } from 'react'
import { Mic, Piano, X, RefreshCw } from 'lucide-react'
import { discoverMidi, type MidiChoice, type InputChoice } from './midi'

const labels = { usb: 'USB MIDI', ble: '蓝牙 MIDI', system: '系统 MIDI' }
type Mode = 'mic' | keyof typeof labels
export function InputDialog({
  close,
  start,
  last,
}: {
  close: () => void
  start: (input?: InputChoice) => void
  last?: InputChoice
}) {
  const [mode, select] = useState<Mode>(last?.device.kind ?? 'mic')
  const [ports, list] = useState<MidiChoice[]>([])
  const [id, pick] = useState(last?.device.id ?? '')
  const [channel, setChannel] = useState(last?.channel ?? 0)
  const [transpose, setTranspose] = useState(last?.transpose ?? 0)
  const [error, fail] = useState('')
  const [refresh, retry] = useState(0)
  const [searching, scan] = useState(false)
  const native = !!window.FolioMidi
  useEffect(() => {
    if (mode === 'mic') return
    list([])
    fail('')
    scan(true)
    const ble = native && mode === 'ble'
    return discoverMidi(
      ble,
      (devices) => {
        list(devices)
        if (!ble) scan(false)
      },
      (s) => {
        fail(s)
        scan(false)
      },
      () => scan(false),
    )
  }, [mode, refresh, native])
  const choices = ports.filter((p) => !native || p.kind === mode)
  const selected = choices.find((p) => p.id === id) ?? choices[0]
  return (
    <div className="mask">
      <section className="dialog inputDialog" role="dialog" aria-label="跟谱输入">
        <h3>
          跟谱输入
          <button aria-label="关闭" onClick={close}>
            <X />
          </button>
        </h3>
        <div className="inputModes">
          {(['mic', 'usb', 'ble', 'system'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={mode === k}
              onClick={() => {
                if (mode !== k) {
                  list([])
                  fail('')
                  select(k)
                }
              }}
            >
              {k === 'mic' ? '麦克风' : labels[k]}
            </button>
          ))}
        </div>
        {mode === 'mic' ? (
          <p>使用麦克风在本机分析琴声，不保存或上传录音。点击谱面可重新定位，演奏时自动跟谱翻页。</p>
        ) : (
          <>
            <p>
              {mode === 'usb'
                ? '连接电钢琴的 USB TO HOST 端口，或使用 USB 接口转换五针 DIN、TRS MIDI。'
                : mode === 'ble'
                  ? native
                    ? '请开启琴上的蓝牙 MIDI。扫描附近设备约 12 秒，旧版安卓需开启定位。'
                    : '请先在系统中连接蓝牙 MIDI 设备，再选择输入端口。'
                  : '可选虚拟琴键、DAW、系统网络 MIDI 端口。RTP-MIDI 需先通过系统或桥接应用建立会话。'}
              {!native ? ' 浏览器统一列出系统可见的 MIDI 输入。' : ''}
            </p>
            <div className="portRow">
              <label>
                输入端口
                <select
                  value={selected?.id ?? ''}
                  disabled={!choices.length}
                  onChange={(e) => pick(e.target.value)}
                >
                  {!choices.length && (
                    <option value="">{searching ? '正在查找设备…' : '未找到可用端口'}</option>
                  )}
                  {choices.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                aria-label="刷新 MIDI 设备"
                onClick={() => {
                  list([])
                  retry((x) => x + 1)
                }}
              >
                <RefreshCw />
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="inputModes">
              <label>
                通道
                <select value={channel} onChange={(e) => setChannel(+e.target.value)}>
                  {Array.from({ length: 17 }, (_, i) => (
                    <option key={i} value={i}>
                      {i || '全部通道'}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                移调（半音）
                <select value={transpose} onChange={(e) => setTranspose(+e.target.value)}>
                  {Array.from({ length: 49 }, (_, i) => (
                    <option key={i} value={i - 24}>
                      {i > 24 ? '+' : ''}
                      {i - 24}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p>仅接收按键和踏板，不开启麦克风或播放琴声。点击音符可调整跟谱位置。</p>
          </>
        )}
        <button
          className="primary"
          disabled={mode !== 'mic' && (!selected || !!error)}
          onClick={() =>
            start(
              mode === 'mic' || !selected
                ? undefined
                : { device: { ...selected, kind: mode }, channel, transpose },
            )
          }
        >
          {mode === 'mic' ? (
            <>
              <Mic />
              开始听音
            </>
          ) : (
            <>
              <Piano />
              开始 MIDI 跟谱
            </>
          )}
        </button>
      </section>
    </div>
  )
}
