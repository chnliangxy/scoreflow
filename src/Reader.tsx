import { InputDialog } from './InputDialog'
import { listenMidi, type InputChoice, type MidiState } from './midi'
import { NoteEditor } from './NoteEditor'
import { editHit, reviseBar, suggestNote } from './noteEdit'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Waves,
  Paintbrush,
  GalleryHorizontal,
  AudioLines,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  Scan,
  Highlighter,
  Mic,
  Minus,
  Music2,
  Pause,
  PenLine,
  Piano,
  Play,
  Plus,
  RotateCcw,
  ScanLine,
  Settings2,
  SkipBack,
  Type,
  Undo2,
  X,
  Check,
} from 'lucide-react'
import {
  atBeat,
  firstPassBeat,
  measureAt,
  clamp,
  type Note,
  type Bar,
  nameOf,
  timeline,
  type Ink,
  type Page,
  type Point,
  type Sheet,
} from './model'
import { exportPDF, recognizePage, store } from './library'
import { listen, playback } from './audio'
import { SingleLine } from './SingleLine'
import { fitBook } from './pageFit'
import { previewAnchor } from './pageTurn'
import { Paper, type Tool } from './Paper'
import { PianoKeyboard } from './PianoKeyboard'
import { noteAt } from './noteHit'
import { fromTiedHead, playingHeads, simultaneousHeads } from './keyActivity'

type Input = { initial: Sheet; close: (s: Sheet) => Promise<void> }
type Mode = 'off' | 'play' | 'mic'
type Panel = '' | 'speed' | 'options' | 'tools' | 'mic' | 'note' | 'text'
export function Reader({ initial, close }: Input) {
  const [s, set] = useState(initial)
  const [mode, setMode] = useState<Mode>('off')
  const [micReady, ready] = useState(false)
  const [single, setSingle] = useState(false)
  const [lineZoom, setLineZoom] = useState(() => clamp(Number(localStorage.lineZoom) || 100, 60, 150))
  const resizeLine = (step: number) => {
    const next = step ? clamp(lineZoom + step, 60, 150) : 100
    localStorage.lineZoom = String(next)
    setLineZoom(next)
  }
  const [pure, setPure] = useState(false)
  const [located, locate] = useState(0)
  useEffect(() => {
    if (!located) return
    const timer = setTimeout(() => locate(0), 1200)
    return () => clearTimeout(timer)
  }, [located])
  const [panel, panelTo] = useState<Panel>('')
  const [busy, setBusy] = useState('')
  const [message, msg] = useState('')
  const [tool, select] = useState<Tool>('')
  const [color, paint] = useState('#c44b39')
  const [target, setTarget] = useState({ page: 0, index: 0, note: 0, x: 0, y: 0 })
  const [zoom, zoomTo] = useState(1)
  const [keyboard, showKeyboard] = useState(localStorage.pianoKeyboard !== 'no')
  const [sustain, setSustain] = useState(localStorage.pianoSustain === 'yes')
  const pedal = useRef(sustain)
  const [horizontal, setHorizontal] = useState(localStorage.turnDirection !== 'vertical')
  const swipe = useRef<{ x: number; y: number; top: boolean; bottom: boolean } | null>(null)
  const [dual, dualTo] = useState(localStorage.dual !== 'no')
  const [size, resize] = useState({ w: innerWidth, h: innerHeight })
  const [pos, move] = useState<{ page: number; beat: number; picked?: Note; pitches?: number[] }>({
    page: 0,
    beat: 0,
  })
  const exportDialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const live = useRef(true)
  const history = useRef<{ page: number; ink?: Ink[]; bars?: Bar[] }[]>([])
  const [input, setInput] = useState<InputChoice>()
  const [midiState, setMidiState] = useState<MidiState>({ keys: [], velocity: 0, pedal: false })
  const micSession = useRef<ReturnType<typeof listen> | null>(null)
  const micLevel = useRef<HTMLMeterElement>(null)
  const [heard, setHeard] = useState('')
  const [matched, setMatched] = useState(false)
  const [silent, setSilent] = useState(false)
  const playing = mode === 'play',
    listening = mode === 'mic'
  const { page, beat } = pos
  const p = s.pages[page],
    count = s.pages.length
  const update = (changes: Partial<Sheet>) => set((prev) => ({ ...prev, ...changes }))
  const changePage = (i: number, changes: Partial<Page>) =>
    set((prev) => ({
      ...prev,
      pages: prev.pages.map((sheet, k) => (k === i ? { ...sheet, ...changes } : sheet)),
    }))
  const score = useMemo(() => timeline(s.pages), [s.pages])
  const { attacks, entries, total } = score
  const active = atBeat(entries, beat, (e) => e.start)
  const hit = atBeat(attacks, beat, (a) => a.at)
  const picked =
    !tool && active?.page === page && pos.picked && active.bar.notes.includes(pos.picked)
      ? pos.picked
      : undefined
  const currentHit = hit?.entry === active && hit?.entry.page === page ? hit : undefined
  const simultaneous = picked ? simultaneousHeads(picked, currentHit) : []
  const pitches = picked
    ? [picked.m, ...simultaneous.map((n) => n.m)]
    : (pos.pitches ?? currentHit?.notes.filter((n) => beat < currentHit.at + n.d).map((n) => n.m) ?? [])
  const showCursor = !picked && !tool && (listening ? matched : playing || !pure || located)
  const marker =
    showCursor && active?.page === page
      ? listening
        ? currentHit
        : playingHeads(active, beat, pitches)
      : undefined
  const missing = useMemo(
    () => (s.format === 'MusicXML' ? [] : s.pages.flatMap((a, i) => (a.bars.length ? [] : [i + 1]))),
    [s.pages, s.format],
  )
  const hasNotes = !!attacks.length && !busy
  const available = entries.find((e) => e.page >= page) ?? entries[0]
  const missingLabel = '第 ' + missing.slice(0, 6).join('、') + (missing.length > 6 ? ' 等' : '') + ' 页'
  const double = !single && dual && innerWidth > innerHeight && count > 1 && zoom === 1
  const first = double ? page - (page % 2) : page
  const showing = double && first + 1 < count ? [first, first + 1] : [first]
  const span = double ? 2 : 1
  const columnWidth = Math.max(1, size.w / span)
  const fits = useMemo(() => fitBook(s.pages, columnWidth, size.h), [s.pages, columnWidth, size.h])
  const rolling = !single && zoom === 1 && count > span && (playing || listening)
  const autoTurn = rolling && (playing || matched)
  const [preview, setPreview] = useState<number | null>(null)
  const followingPage = useMemo(() => {
    const result = new Map<(typeof attacks)[number], number>()
    let next: number | undefined
    for (let i = attacks.length - 1; i >= 0; i--) {
      const here = attacks[i].entry,
        after = attacks[i + 1]?.entry
      if (
        after &&
        after !== here &&
        (after.page !== here.page || (after.segment ?? after.number) <= (here.segment ?? here.number))
      )
        next = after.page
      if (next !== undefined) result.set(attacks[i], next)
    }
    return result
  }, [attacks])
  useLayoutEffect(() => {
    const current = autoTurn && hit?.entry === active ? hit : undefined
    setPreview((prev) =>
      previewAnchor(prev, s.pages, current, span, current ? followingPage.get(current) : undefined),
    )
  }, [autoTurn, active, hit, span, followingPage, s.pages])
  const offset = autoTurn && preview !== null ? preview / span + 0.5 : first / span
  const spreads = rolling ? [first - span, first, first + span].filter((n) => n >= 0 && n < count) : [first]
  const targetBar = s.pages[target.page]?.bars[target.index]
  const note =
    target.note === -1 && targetBar ? suggestNote(targetBar, target) : targetBar?.notes[target.note]
  const snapshot = () => ({ ...s, page: 0, beat: 0 })
  const latest = useRef(snapshot())
  latest.current = snapshot()
  function stop() {
    setMode('off')
    ready(false)
  }
  function resetUI() {
    stop()
    panelTo('')
    select('')
  }
  function leave() {
    resetUI()
    setBusy('正在保存')
    void close(snapshot()).catch(() => {
      setBusy('')
      msg('保存失败，请检查设备空间后重试')
    })
  }
  function positionAt(page: number, target: number, picked?: Note) {
    const beat = firstPassBeat(entries, target)
    if (panel === 'options' || panel === 'speed') panelTo('')
    if (listening) {
      setMatched(false)
      setHeard('')
      micSession.current?.seek(beat)
    } else stop()
    move({ page, beat, picked })
  }
  function seekBar(bar: Bar, note?: Note) {
    const entry = entries.find((e) => e.bar === bar)
    if (entry) positionAt(entry.page, entry.start + (note?.t ?? 0), note)
  }
  function flip(to: number) {
    const dest = clamp(to, 0, count - 1)
    if (dest === page) return
    positionAt(dest, entries.find((e) => e.page === dest)?.start ?? 0)
  }
  const turn = (delta: number) => {
    if (single && active) {
      const next = entries.find((e) => e.number === active.number + delta)
      if (next) positionAt(next.page, next.start)
    } else flip(first + delta * (double ? 2 : 1))
  }
  function startRun(mode: 'play' | 'mic') {
    if (!p.bars.length && available) move({ page: available.page, beat: available.start })
    else if (!picked && beat >= total - 0.01) move({ page: entries[0].page, beat: 0 })
    else if (active) {
      const from = mode === 'mic' && !picked ? active.start : beat
      move({ page: active.page, beat: firstPassBeat(entries, from), picked })
    }
    if (missing.length) msg('将跳过' + missingLabel + '，可在设置中重试识谱')
    setMode(mode)
  }
  function play() {
    if (playing) {
      stop()
      return
    }
    if (!hasNotes || busy) {
      msg('识别谱页后即可播放')
      return
    }
    select('')
    panelTo('')
    startRun('play')
  }
  function mic() {
    if (listening) {
      stop()
      return
    }
    if (!hasNotes) {
      msg('没有可跟随的音符，请先识谱或补音')
      return
    }
    resetUI()
    panelTo('mic')
  }
  function tools() {
    if (panel === 'tools' || tool) {
      panelTo('')
      select('')
      return
    }
    stop()
    panelTo('tools')
    select('pen')
  }
  function toggle(which: Panel) {
    select('')
    panelTo(panel === which ? '' : which)
  }
  function choose(i: number, pt: Point, renderedWidth: number, lineBar?: Bar) {
    if (tool === 'text') {
      setTarget({ ...target, page: i, ...pt })
      panelTo('text')
      return
    }
    const sheet = s.pages[i]
    if (!tool) {
      if (panel) {
        panelTo('')
        return
      }
      const exact = noteAt(entries, i, pt, sheet.w, renderedWidth, active)
      if (lineBar && !exact) return seekBar(lineBar)
      const chosen = exact?.entry ?? measureAt(entries, i, pt, active)
      if (chosen) {
        positionAt(i, chosen.start + (exact?.note.t ?? 0), exact?.note)
        if (pure) locate(Date.now())
        return
      }
      if (pt.x < fits[i].left + fits[i].width * 0.07 && first > 0) turn(-1)
      else if (pt.x > fits[i].left + fits[i].width * 0.93 && first + span < count) turn(1)
      return
    }
    if (tool === 'add' || tool === 'notes') {
      const hit = editHit(sheet.bars, pt, sheet.w / renderedWidth, tool === 'add')
      const index =
        hit?.index ??
        sheet.bars.findIndex((b) => pt.x >= b.x && pt.x < b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h)
      if (!hit && tool === 'notes') {
        msg('请点击要修改的符头')
        return
      }
      if (index < 0) {
        msg('请在已识别的小节内点击补音位置')
        return
      }
      setTarget({ page: i, index, note: hit?.note ?? -1, ...pt })
      panelTo('note')
    }
  }
  function mark(i: number, ink: Ink[]) {
    history.current.push({ page: i, ink: s.pages[i].ink })
    if (history.current.length > 40) history.current.shift()
    changePage(i, { ink })
  }
  function correct(value?: Note) {
    const bars = s.pages[target.page].bars
    history.current.push({ page: target.page, bars })
    if (history.current.length > 40) history.current.shift()
    const entry = entries.find((e) => e.page === target.page && e.index === target.index)
    move({ page: target.page, beat: (entry?.start ?? 0) + (value?.t ?? note?.t ?? 0) })
    changePage(target.page, {
      bars: bars.map((b, k) => (k === target.index ? reviseBar(b, target.note, value) : b)),
    })
    panelTo('tools')
    if (!value) msg('已删除补音，可点撤销恢复')
  }
  async function recognize() {
    resetUI()
    history.current = history.current.filter((h) => h.ink)
    const pending = s.pages.map((p, i) => ({ p, i })).filter(({ p }) => !p.bars.length)
    let failed = 0
    const updatedPages = [...s.pages]
    try {
      for (const { p, i } of pending) {
        setBusy('正在按最新规则更新')
        try {
          const bars = await recognizePage(p, updatedPages[i - 1]?.bars.at(-1)?.beats ?? 4, i === 0)
          if (!live.current) return
          if (!bars.length) {
            failed++
            continue
          }
          const changes = { bars, local: import.meta.env.MODE === 'tablet' ? ('image' as const) : undefined }
          updatedPages[i] = { ...p, ...changes }
          changePage(i, changes)
        } catch (e) {
          if (!live.current) return
          if (e instanceof Error && e.message.startsWith('未能识别')) failed++
          else throw e
        }
      }
      // A previously unrecognized page now has a new absolute start time.
      const result = timeline(updatedPages)
      move((previous) => ({
        page: previous.page,
        beat: result.entries.find((e) => e.page === previous.page)?.start ?? 0,
      }))
      msg(failed ? failed + ' 页未识别，可继续手动翻页' : '已识别，请在编辑中校对音符和节奏')
    } catch (e) {
      msg(e instanceof Error ? e.message : '识谱失败')
    } finally {
      setBusy('')
    }
  }
  async function download() {
    if (!exportDialog.current?.open || busy) return
    exportDialog.current.close()
    resetUI()
    setBusy('正在导出标注版 PDF')
    try {
      await exportPDF(s)
    } catch {
      msg('导出失败，请检查设备可用空间')
    } finally {
      setBusy('')
    }
  }
  useLayoutEffect(() => {
    const el = stage.current!
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      resize({ w: width, h: height })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])
  const readerFiles = (
    window as Window & {
      FolioFiles?: {
        setReaderFullscreen?: (on: boolean) => void
        setReaderOrientation?: (mode: string) => void
      }
    }
  ).FolioFiles
  const [orientation, setOrientation] = useState(() => {
    const mode = localStorage.readerOrientation
    return mode === 'landscape' || mode === 'portrait' ? mode : 'auto'
  })
  useEffect(() => {
    live.current = true
    const files = readerFiles
    files?.setReaderFullscreen?.(true)
    files?.setReaderOrientation?.(orientation)
    const hide = (event: Event) => {
      if (document.hidden || event.type === 'folio-background') {
        stop()
        panelTo((p) => (p === 'mic' ? '' : p))
        void store(latest.current)
      }
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('folio-background', hide)
    return () => {
      live.current = false
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('folio-background', hide)
      files?.setReaderFullscreen?.(false)
    }
  }, [])
  useEffect(() => {
    const id = setTimeout(() => store(latest.current).catch(() => msg('保存失败，请检查本机空间')), 80)
    return () => clearTimeout(id)
  }, [s])
  useEffect(() => {
    let lock: WakeLockSentinel | undefined,
      disposed = false
    navigator.wakeLock
      ?.request('screen')
      .then((l) => {
        if (disposed) void l.release()
        else lock = l
      })
      .catch(() => {})
    return () => {
      disposed = true
      void lock?.release()
    }
  }, [])
  useEffect(() => {
    if (message) {
      const id = setTimeout(() => msg(''), 4200)
      return () => clearTimeout(id)
    }
  }, [message])
  useEffect(() => {
    if (mode === 'off') return
    if (mode === 'play')
      return playback(
        picked?.tie && active ? fromTiedHead(attacks, active, picked) : attacks,
        beat,
        total,
        s.bpm,
        (time, pitches) => {
          const entry = atBeat(entries, time, (e) => e.start)
          move({ beat: time, page: entry?.page ?? 0, pitches })
          if (time >= total) stop()
        },
        () => {
          stop()
          msg('音色加载失败，请重新播放')
        },
        () => pedal.current,
      )
    setSilent(false)
    setMatched(false)
    setHeard('')
    if (input) {
      setMidiState({ keys: [], velocity: 0, pedal: false })
      const session = listenMidi(
        input,
        attacks,
        beat,
        (ev) => {
          setMatched(true)
          move({ page: ev.entry.page, beat: ev.at })
        },
        () => ready(true),
        (err) => {
          stop()
          msg(err)
        },
        setMidiState,
      )
      micSession.current = session
      return () => {
        micSession.current = null
        session.stop()
      }
    }
    let zeroSince = 0
    let noSignal = false
    let clearHeard: number | undefined
    const session = listen(
      attacks,
      beat,
      (ev) => {
        setMatched(true)
        move({ page: ev.entry.page, beat: ev.at })
      },
      () => ready(true),
      (err) => {
        stop()
        msg(err)
      },
      (db) => {
        if (micLevel.current) micLevel.current.value = Math.max(-72, Math.min(0, db))
        const now = performance.now()
        zeroSince = Number.isFinite(db) ? 0 : zeroSince || now
        const silentNow = !!zeroSince && now - zeroSince >= 3500
        if (noSignal !== silentNow) {
          noSignal = silentNow
          setSilent(noSignal)
        }
      },
      (notes) => {
        setHeard(notes.map(nameOf).join(' '))
        window.clearTimeout(clearHeard)
        clearHeard = window.setTimeout(() => setHeard(''), 1200)
      },
    )
    micSession.current = session
    return () => {
      window.clearTimeout(clearHeard)
      micSession.current = null
      session.stop()
    }
  }, [mode, playing ? s.bpm : 0, score, input])
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (exportDialog.current?.open) return
      if (ev.key === 'Escape') {
        if (panel === 'options' || panel === 'speed') panelTo('')
        else if (panel || tool) resetUI()
        else if (pure) setPure(false)
        else if (single) setSingle(false)
        else leave()
        return
      }
      if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return
      if (panel === 'mic' || panel === 'note' || panel === 'text') return
      if (ev.code === 'Space' && !tool && !(ev.target instanceof HTMLButtonElement)) {
        ev.preventDefault()
        if (listening) mic()
        else play()
      }
      if (single && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) ev.preventDefault()
      if (ev.key === 'ArrowRight') turn(1)
      if (ev.key === 'ArrowLeft') turn(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // The moving frame always has the height of the reading area. Long scores
  // scroll inside it so the last and first systems meet during a half turn.
  useLayoutEffect(() => {
    const el = stage.current!
    if (single) {
      el.scrollTop = el.scrollLeft = 0
      return
    }
    const paper = el.querySelector<HTMLElement>('[data-page="' + page + '"]')
    if (!paper) return
    if (rolling) {
      el.scrollTop = el.scrollLeft = 0
      if (preview !== null) {
        for (const spread of el.querySelectorAll<HTMLElement>('.spread')) {
          spread.scrollTop = Number(spread.dataset.start) === preview ? spread.scrollHeight : 0
        }
        return
      }
    }
    const viewport = rolling ? paper.parentElement! : el
    const bar = active?.page === page ? active.bar : null
    if (!bar || bar.row === p.bars[0]?.row) {
      viewport.scrollTop = 0
      return
    }
    const fit = fits[page]
    const relative = paper.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    const top = relative + (fit.y(bar.y) * paper.clientHeight) / fit.height
    const bottom = relative + (fit.y(bar.y + bar.h) * paper.clientHeight) / fit.height
    if (bar.row === p.bars.at(-1)?.row) viewport.scrollTop = viewport.scrollHeight
    else if (top < 0 || bottom > viewport.clientHeight - 10)
      viewport.scrollTop += top - viewport.clientHeight * 0.24
  }, [active?.bar.row, page, zoom, size.w, size.h, double, rolling, preview, single])
  const zoomBy = (by: number) => zoomTo((z) => clamp(Math.round((z + by) * 10) / 10, 1, 2.6))
  const position = active?.page === page ? '第 ' + active.number + ' 小节' : '第 ' + (page + 1) + ' 页'
  const subtitle =
    tool === 'notes'
      ? '点符头校音，点补音可删除'
      : tool === 'add'
        ? '点谱面补音，点补音可删除'
        : picked
          ? '第 ' + active?.number + ' 小节 · 选中 ' + nameOf(picked.m)
          : playing && active
            ? [position, active.signature, pitches.map(nameOf).join('  ')].filter(Boolean).join(' · ')
            : p.local
              ? [position, active?.signature].filter(Boolean).join(' · ')
              : s.author || s.format
  const playButton = (
    <button className="bigplay" aria-label={playing ? '暂停' : '播放'} disabled={!hasNotes} onClick={play}>
      {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
    </button>
  )
  const micButton = (
    <button
      className={'mic' + (listening ? ' listening' : '')}
      aria-pressed={listening}
      title={listening ? '停止跟谱' : '麦克风或 MIDI 跟谱'}
      aria-label={listening ? '停止跟谱' : '麦克风或 MIDI 跟谱'}
      disabled={!!busy}
      onClick={mic}
    >
      {input ? <Piano /> : listening ? <AudioLines /> : <Mic />}
    </button>
  )
  const followStatus = listening && (
    <div className="followPosition" aria-label="听音位置">
      <span>{position}</span>
      {!input && micReady && (
        <meter ref={micLevel} min="-72" max="0" value="-72" aria-label="麦克风输入电平" />
      )}
      <small>
        {!micReady
          ? '连接中'
          : input
            ? 'MIDI · ' +
              (midiState.keys.length
                ? midiState.keys.map(nameOf).join(' ') + ' · 力度 ' + midiState.velocity
                : '等待按键') +
              (midiState.pedal ? ' · 延音' : '')
            : silent
              ? '未收到声音'
              : heard
                ? '听到 ' + heard
                : '等待琴声'}
      </small>
    </div>
  )
  return (
    <div className={'reader' + (pure ? ' pure' : '')}>
      <dialog
        className="dialog exportDialog"
        ref={exportDialog}
        aria-labelledby="exportTitle"
        aria-describedby="exportHint"
      >
        <h3 id="exportTitle">导出 PDF</h3>
        <p id="exportHint">
          将整份曲谱（共 {s.pages.length} 页）导出为 PDF，保留手写标注{s.black ? '和黑键标注' : ''}
          。原曲谱不会改变。
          {import.meta.env.MODE === 'tablet' ? '生成后请选择保存位置。' : '生成后将自动下载。'}
        </p>
        <div className="exportActions">
          <button onClick={() => exportDialog.current?.close()}>取消</button>
          <button className="primary" onClick={download}>
            确认导出
          </button>
        </div>
      </dialog>
      {!single && !pure && (
        <header className="readerHead">
          <button aria-label="返回曲谱库" title="返回曲谱库" disabled={busy === '正在保存'} onClick={leave}>
            <ArrowLeft />
          </button>
          <div className="readerTitle">
            <b title={s.title}>{s.title.replace(/[_-]\d{13}$/, '') || s.title}</b>
            {listening ? followStatus : <small>{subtitle}</small>}
          </div>
          <div className="transport">
            <div className="pageNav">
              <button disabled={first === 0} aria-label="上一页" onClick={() => turn(-1)}>
                <ChevronLeft />
              </button>
              <label className="pageCounter">
                {double && showing.length > 1 ? first + 1 + '–' + (first + 2) : page + 1} / {count}{' '}
                <ChevronDown size={16} />
                <select aria-label="跳到指定页" value={page} onChange={(e) => flip(Number(e.target.value))}>
                  {s.pages.map((_, i) => (
                    <option key={i} value={i}>
                      第 {i + 1} 页
                    </option>
                  ))}
                </select>
              </label>
              <button disabled={showing.at(-1) === count - 1} aria-label="下一页" onClick={() => turn(1)}>
                <ChevronRight />
              </button>
            </div>
            <div className="playGroup">
              <button
                className="restart"
                disabled={!hasNotes}
                aria-label="回到开头"
                onClick={() => positionAt(0, 0)}
              >
                <SkipBack />
              </button>
              {playButton}
              <button
                className="bpm"
                title="调速"
                aria-label="调速"
                aria-expanded={panel === 'speed'}
                disabled={!hasNotes}
                onClick={() => toggle('speed')}
              >
                <b>
                  ♩ {s.bpm}
                  <ChevronDown size={12} />
                </b>
                <small>调速</small>
              </button>
            </div>
          </div>
          <div className="topActions">
            <button
              title="导出 PDF"
              aria-label="导出标注版 PDF"
              disabled={!!busy}
              onClick={() => exportDialog.current?.showModal()}
            >
              <Download />
              <span>导出 PDF</span>
            </button>
            <button
              title="编辑"
              aria-label="编辑"
              aria-pressed={!!tool}
              className={tool ? 'selected' : ''}
              onClick={tools}
            >
              <PenLine />
              <span>编辑</span>
            </button>
            <button
              title="显示设置"
              aria-label="显示设置"
              aria-expanded={panel === 'options'}
              className={panel === 'options' ? 'selected' : ''}
              onClick={() => toggle('options')}
            >
              <Settings2 />
              <span>设置</span>
            </button>
          </div>
        </header>
      )}
      {(busy || (!pure && !single && missing.includes(page + 1))) && (
        <div className="recognition">
          {busy || (
            <button onClick={recognize}>
              <ScanLine />第 {page + 1} 页未识别 · 重试识谱
            </button>
          )}
        </div>
      )}
      <div className="scoreControls">
        {pure ? (
          <div className="pureTools">
            <button aria-label="退出净谱模式" title="退出净谱模式" onClick={() => setPure(false)}>
              <ArrowLeft />
            </button>
          </div>
        ) : single ? (
          <header className="lineHead">
            <button aria-label="退出单行演奏" onClick={() => setSingle(false)}>
              <ArrowLeft />
            </button>
            <div className="lineInfo">
              {listening ? (
                followStatus
              ) : (
                <>
                  <b>{position}</b>
                  <small>单行演奏</small>
                </>
              )}
            </div>
            <div className="lineSteps">
              <button aria-label="上一小节" onClick={() => turn(-1)} disabled={active?.number === 1}>
                <ChevronLeft />
              </button>
              <button
                aria-label="下一小节"
                onClick={() => turn(1)}
                disabled={active?.number === entries.at(-1)?.number}
              >
                <ChevronRight />
              </button>
            </div>
            {playButton}
          </header>
        ) : null}
        <div className="scoreFloat" role="group" aria-label="谱面快捷操作">
          {micButton}
          <button
            title={single ? '恢复整页' : '单行演奏'}
            aria-label={single ? '恢复整页' : '单行演奏'}
            aria-pressed={single}
            disabled={!!busy}
            onClick={() => {
              if (!single && !entries.length) {
                msg('暂无可拼接的谱行，请先识谱')
                return
              }
              panelTo('')
              select('')
              if (!single && !p.bars.length && available) positionAt(available.page, available.start)
              if (!single && missing.length) msg('单行将跳过' + missingLabel + '，可在设置中重试识谱')
              setSingle(!single)
            }}
          >
            <GalleryHorizontal />
          </button>
          <button
            aria-label={pure ? '显示工具栏' : '净谱模式'}
            title={pure ? '显示工具栏' : '净谱模式'}
            aria-pressed={pure}
            onClick={() => {
              panelTo('')
              select('')
              locate(0)
              setPure(!pure)
            }}
          >
            <Scan />
          </button>
        </div>
      </div>
      <div
        onClick={(e) => {
          if (
            !tool &&
            (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('spread'))
          ) {
            if (panel) panelTo('')
          }
        }}
        className={'stage' + (single ? ' lineStage' : rolling ? ' rolling' : '')}
        ref={stage}
        onTouchStart={(e) => {
          swipe.current = null
          if (single || tool || zoom !== 1 || e.touches.length !== 1 || count < 2) return
          const el = rolling ? (e.target as Element).closest('.spread') : e.currentTarget
          if (!el) return
          const t = e.touches[0]
          swipe.current = {
            x: t.clientX,
            y: t.clientY,
            top: el.scrollTop <= 2,
            bottom: el.scrollTop + el.clientHeight >= el.scrollHeight - 2,
          }
        }}
        onTouchCancel={() => {
          swipe.current = null
        }}
        onTouchEnd={(e) => {
          const a = swipe.current
          swipe.current = null
          if (!a || e.touches.length || tool || single || zoom !== 1) return
          const t = e.changedTouches[0],
            dy = t.clientY - a.y
          if (
            Math.abs(dy) > 54 &&
            Math.abs(dy) > Math.abs(t.clientX - a.x) * 1.35 &&
            (dy < 0 ? a.bottom : a.top)
          )
            turn(dy < 0 ? 1 : -1)
        }}
      >
        {single ? (
          <SingleLine
            zoom={lineZoom}
            pages={s.pages}
            width={size.w}
            height={size.h}
            black={s.black}
            listen={listening}
            current={active?.bar}
            picked={picked}
            simultaneous={simultaneous}
            attack={marker}
            cursor={picked?.x ?? currentHit?.notes[0]?.x}
            choose={choose}
            seek={seekBar}
          />
        ) : (
          spreads.map((start) => (
            <div
              key={start}
              data-start={start}
              className="spread"
              aria-hidden={rolling && Math.abs(start / span - offset) >= 1}
              style={
                rolling
                  ? {
                      transform: horizontal
                        ? `translate3d(${(start / span - offset) * 100}%,0,0)`
                        : `translate3d(0,${(start / span - offset) * 100}%,0)`,
                      transition: autoTurn ? undefined : 'none',
                    }
                  : { width: 'max-content', minWidth: '100%' }
              }
            >
              {Array.from({ length: Math.min(span, count - start) }, (_, j) => start + j).map((i) => {
                const sheet = s.pages[i]
                const fit = fits[i]
                // Keep both leaves inside the usable height after a landscape resize.
                const scale = double && size.h > 0 ? Math.min(1, size.h / fit.displayHeight) : zoom
                const width = columnWidth * scale
                const height = fit.displayHeight * scale
                return (
                  <div key={i} data-page={i} style={{ width, height }}>
                    <Paper
                      page={sheet}
                      fit={fit}
                      number={i + 1}
                      count={count}
                      pan={width > size.w + 1}
                      tool={tool}
                      black={s.black}
                      color={color}
                      current={active?.page === i ? active.bar : undefined}
                      simultaneous={simultaneous}
                      picked={page === i && (!pure || located || listening) ? picked : undefined}
                      attack={page === i ? marker : undefined}
                      listen={listening}
                      add={(ink) => mark(i, ink)}
                      turn={turn}
                      choose={(point, renderedWidth) => choose(i, point, renderedWidth)}
                    />
                  </div>
                )
              })}
            </div>
          ))
        )}
      </div>
      {single && !pure && (
        <div className="lineScale" role="group" aria-label="单行谱缩放">
          <button disabled={lineZoom <= 60} onClick={() => resizeLine(-5)} aria-label="缩小单行谱">
            <Minus />
          </button>
          <button onClick={() => resizeLine(0)} aria-label="恢复单行谱默认大小">
            {lineZoom}%
          </button>
          <button disabled={lineZoom >= 150} onClick={() => resizeLine(5)} aria-label="放大单行谱">
            <Plus />
          </button>
        </div>
      )}
      {!single && !pure && keyboard && !tool && hasNotes && (
        <PianoKeyboard
          pitches={listening && input ? midiState.keys : listening && !matched && !picked ? [] : pitches}
          selected={picked?.m}
        />
      )}
      {panel === 'tools' && (
        <div className="popover palette">
          {(['pen', 'highlighter', 'eraser', 'text', 'notes', 'add'] as const).map((type, i) => {
            if ((type === 'notes' || type === 'add') && !showing.some((i) => s.pages[i].bars.length))
              return null
            const Icon = [PenLine, Highlighter, Eraser, Type, Music2, Plus][i]
            return (
              <button key={type} className={tool === type ? 'selected' : ''} onClick={() => select(type)}>
                <Icon />
                {['画笔', '荧光笔', '橡皮', '文字', '校音', '补音'][i]}
              </button>
            )
          })}
          {(tool === 'pen' || tool === 'text') && (
            <div className="colors">
              {['#c44b39', '#255fa1', '#162824'].map((c) => (
                <button
                  key={c}
                  aria-label={'颜色 ' + c}
                  style={{ background: c }}
                  className={color === c ? 'picked' : ''}
                  onClick={() => paint(c)}
                />
              ))}
            </div>
          )}
          <button
            aria-label="撤销"
            disabled={!history.current.length}
            onClick={() => {
              const a = history.current.pop()
              if (a) {
                changePage(a.page, a.bars ? { bars: a.bars } : { ink: a.ink! })
                msg('')
                flip(a.page)
              }
            }}
          >
            <Undo2 />
            撤销
          </button>
          <button onClick={resetUI} className="selected">
            <Check />
            完成
          </button>
        </div>
      )}
      {panel === 'speed' && (
        <div className="popover speed">
          <button title="恢复原速" onClick={() => update({ bpm: initial.originalBpm ?? initial.bpm })}>
            <RotateCcw size={17} />
          </button>
          <button title="减速" onClick={() => update({ bpm: Math.max(25, s.bpm - 1) })}>
            <Minus />
          </button>
          <label>
            {s.bpm} BPM
            <input
              type="range"
              aria-label="速度"
              min="25"
              max="240"
              value={s.bpm}
              onChange={(e) => update({ bpm: +e.target.value })}
            />
          </label>
          <button title="加速" onClick={() => update({ bpm: Math.min(240, s.bpm + 1) })}>
            <Plus />
          </button>
          <button title="完成" onClick={() => panelTo('')}>
            <Check />
          </button>
        </div>
      )}
      {panel === 'options' && (
        <section className="popover options" aria-label="读谱设置">
          <div className={'optionGrid' + (count === 1 ? ' singlePageOptions' : '')}>
            {readerFiles?.setReaderOrientation && (
              <label className="turnDirection readerOrientation">
                读谱方向
                <span>
                  {orientation === 'landscape' ? '横屏' : orientation === 'portrait' ? '竖屏' : '自动'}
                  <ChevronDown size={16} />
                </span>
                <select
                  aria-label="读谱方向"
                  value={orientation}
                  onChange={(e) => {
                    const mode = e.target.value
                    localStorage.readerOrientation = e.target.value
                    setOrientation(mode)
                    readerFiles.setReaderOrientation?.(mode)
                  }}
                >
                  <option value="auto">自动旋转</option>
                  <option value="landscape">固定横屏</option>
                  <option value="portrait">固定竖屏</option>
                </select>
              </label>
            )}
            <label className="turnDirection">
              自动翻页
              <span>
                {horizontal ? '左右' : '上下'}
                <ChevronDown size={16} />
              </span>
              <select
                aria-label="自动翻页方向"
                value={horizontal ? 'horizontal' : 'vertical'}
                onChange={(e) => {
                  localStorage.turnDirection = e.target.value
                  setHorizontal(e.target.value === 'horizontal')
                  setPreview(null)
                }}
              >
                <option value="horizontal">左右衔接</option>
                <option value="vertical">上下衔接</option>
              </select>
            </label>
            <button aria-pressed={s.black} onClick={() => update({ black: !s.black })}>
              <Paintbrush />
              黑键标注
            </button>
            {count > 1 && (
              <button
                aria-pressed={dual}
                onClick={() => {
                  localStorage.dual = dual ? 'no' : 'yes'
                  dualTo(!dual)
                  zoomTo(1)
                }}
              >
                <BookOpen />
                横屏双页
              </button>
            )}
            <button
              aria-pressed={keyboard}
              onClick={() => {
                localStorage.pianoKeyboard = keyboard ? 'no' : 'yes'
                showKeyboard(!keyboard)
              }}
            >
              <Piano />
              虚拟键盘
            </button>
            <button
              aria-pressed={sustain}
              onClick={() => {
                pedal.current = !sustain
                localStorage.pianoSustain = sustain ? 'no' : 'yes'
                setSustain(!sustain)
              }}
            >
              <Waves />
              延音踏板
            </button>
            <div className="zoomGroup" role="group" aria-label="谱面缩放">
              <button disabled={zoom <= 1} aria-label="缩小" onClick={() => zoomBy(-0.2)}>
                <Minus />
              </button>
              <button title="恢复原始大小" onClick={() => zoomTo(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <button disabled={zoom >= 2.6} aria-label="放大" onClick={() => zoomBy(0.2)}>
                <Plus />
              </button>
            </div>
            <button className="finishOptions" title="关闭设置" onClick={() => panelTo('')}>
              <Check />
              完成
            </button>
            {missing.length > 0 && (
              <button className="retryPages" disabled={!!busy} onClick={recognize}>
                <ScanLine />
                <span>{missingLabel}未识别</span>
                <strong>重试识谱</strong>
              </button>
            )}
          </div>
        </section>
      )}
      {panel === 'mic' && (
        <InputDialog
          last={input}
          close={resetUI}
          start={(choice) => {
            setInput(choice)
            panelTo('')
            startRun('mic')
          }}
        />
      )}
      {panel === 'text' && (
        <div className="mask">
          <form
            className="dialog"
            onSubmit={(ev) => {
              ev.preventDefault()
              const label = String(new FormData(ev.currentTarget).get('label')).trim()
              const sheet = s.pages[target.page]
              if (label)
                mark(target.page, [
                  ...sheet.ink,
                  { color, size: sheet.w * 0.018, points: [{ x: target.x, y: target.y }], label },
                ])
              panelTo('tools')
            }}
          >
            <h3>
              文字标注
              <button type="button" onClick={() => panelTo('tools')}>
                <X />
              </button>
            </h3>
            <input name="label" autoFocus required maxLength={64} placeholder="输入指法或笔记" />
            <button className="primary">添加标注</button>
          </form>
        </div>
      )}
      {panel === 'note' && note && targetBar && (
        <NoteEditor
          page={s.pages[target.page]}
          key={target.note}
          note={note}
          bar={targetBar}
          number={entries.find((e) => e.bar === targetBar)!.number}
          index={target.note}
          sustain={sustain}
          save={correct}
          choose={(i) => setTarget({ ...target, note: i })}
          close={() => panelTo('tools')}
        />
      )}
      {message && (
        <span className="message" role="status">
          {message}
        </span>
      )}
    </div>
  )
}
