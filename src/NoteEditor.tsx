import { engrave } from './engrave'
import { placeNote, staffSpace } from './noteEdit'
import { useRef, useLayoutEffect, useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight, Trash2, Volume2, X } from 'lucide-react'
import { clamp, nameOf, type Bar, type Note, type Page } from './model'
import { sound } from './audio'
export function NoteEditor({
  page,
  bar,
  note,
  index,
  number,
  save,
  close,
  choose,
  sustain,
}: {
  page: Page
  bar: Bar
  note: Note
  index: number
  number: number
  save: (n?: Note) => void
  close: () => void
  choose: (i: number) => void
  sustain: boolean
}) {
  const [m, pitch] = useState(note.m),
    [t, start] = useState(String(note.t)),
    [d, duration] = useState(String(note.d)),
    [mute, ignore] = useState(!!note.mute)
  const [error, fail] = useState('')
  const drag = useRef<{ y: number; m: number } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [source, setSource] = useState<HTMLImageElement>()
  useEffect(() => {
    const image = new Image()
    image.onload = () => setSource(image)
    image.src = URL.createObjectURL(page.image)
    return () => {
      image.onload = null
      URL.revokeObjectURL(image.src)
    }
  }, [page.image])
  const unit = staffSpace(bar)
  const draft = {
    ...placeNote(bar, note, m, +t >= 0 && +t < bar.beats ? +t : note.t, +d > 0 ? +d : note.d),
    mute,
  }
  useLayoutEffect(() => {
    if (!source || !canvas.current) return
    const c = canvas.current
    const ctx = c.getContext('2d')!
    const ox = Math.round(clamp(note.x, draft.x - 6 * unit, draft.x + 6 * unit) - c.width / 2)
    const oy = Math.round(clamp(note.y, draft.y - 2.6 * unit, draft.y + 2.6 * unit) - c.height / 2)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(source, -ox, -oy, page.w, page.h)
    const notes = bar.notes.slice()
    notes[index < 0 ? notes.length : index] = draft
    engrave(ctx, [{ ...bar, notes }], draft, ox, oy)
  }, [source, bar, draft, index, page])
  const dirty = m !== note.m || +t !== note.t || +d !== note.d || mute !== !!note.mute
  const order = bar.notes
    .map((_, i) => i)
    .sort((a, b) => bar.notes[a].t - bar.notes[b].t || bar.notes[a].y - bar.notes[b].y)
  const pos = order.indexOf(index)
  const preview = (key: number) => {
    pitch(key)
    void sound(key, sustain).catch(() => fail('暂时无法试听'))
  }
  const adjust = (by: number) => start(String(Math.round((+t + by) * 1000000) / 1000000))
  return (
    <div className="mask noteMask">
      <form
        className="dialog noteEditor"
        role="dialog"
        aria-label="编辑音符"
        onSubmit={(e) => {
          e.preventDefault()
          if (+t >= bar.beats) {
            fail('起始拍必须小于 ' + bar.beats)
            return
          }
          save(draft)
        }}
      >
        <h3>
          {index < 0 ? '补音' : note.added ? '修改补音' : '校音'} · 第 {number} 小节
          <button type="button" aria-label="关闭校音" onClick={close}>
            <X />
          </button>
        </h3>
        <canvas
          ref={canvas}
          onPointerDown={(e) => {
            if (!e.isPrimary || mute) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { y: e.clientY, m }
          }}
          onPointerMove={(e) => {
            if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const next = clamp(drag.current.m + Math.round((drag.current.y - e.clientY) / 10), 21, 108)
            if (m !== next) preview(next)
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          className="detailNote"
          aria-label="修改后的乐谱预览"
          width={Math.round(20 * unit)}
          height={Math.round(8.8 * unit)}
        />
        {index >= 0 && (
          <div className="noteRow">
            <button
              type="button"
              aria-label="上一个音"
              disabled={dirty || pos <= 0}
              onClick={() => choose(order[pos - 1])}
            >
              <ChevronLeft />
            </button>
            <small>
              原值 {nameOf(note.m)} · 第 {pos + 1} / {order.length} 个音
            </small>
            <button
              type="button"
              aria-label="下一个音"
              disabled={dirty || pos === order.length - 1}
              onClick={() => choose(order[pos + 1])}
            >
              <ChevronRight />
            </button>
          </div>
        )}
        <div className="noteRow pitch">
          {[-12, -1, 0, 1, 12].map((by) =>
            by === 0 ? (
              <select key={by} aria-label="音高" value={m} onChange={(e) => preview(+e.target.value)}>
                {Array.from({ length: 88 }, (_, i) => (
                  <option key={i} value={i + 21}>
                    {nameOf(i + 21)}
                  </option>
                ))}
              </select>
            ) : (
              <button
                key={by}
                type="button"
                disabled={m + by < 21 || m + by > 108}
                onClick={() => preview(m + by)}
              >
                {by > 0 ? '+' : ''}
                {by}
              </button>
            ),
          )}
        </div>
        <div className="noteRow">
          <small>上下拖动调音 · ±12 八度</small>
          <button type="button" onClick={() => preview(m)}>
            <Volume2 />
            试听
          </button>
        </div>
        <div className="noteRow">
          <label htmlFor="onset">起始拍</label>
          <button type="button" disabled={+t < 0.25} onClick={() => adjust(-0.25)}>
            −¼
          </button>
          <input
            id="onset"
            type="number"
            required
            min="0"
            step="any"
            value={t}
            onChange={(e) => start(e.target.value)}
          />
          <button type="button" disabled={+t + 0.25 >= bar.beats} onClick={() => adjust(0.25)}>
            +¼
          </button>
        </div>
        <div className="noteRow">
          <label htmlFor="length">时值</label>
          <input
            id="length"
            type="number"
            min=".01"
            max="32"
            required
            step="any"
            value={d}
            onChange={(e) => duration(e.target.value)}
          />{' '}
          拍
        </div>
        <div className="noteRow lengths">
          {[0.25, 0.5, 1, 1.5, 2, 4].map((v, i) => (
            <button
              key={v}
              type="button"
              aria-label={v + ' 拍'}
              aria-pressed={+d === v}
              onClick={() => duration(String(v))}
            >
              {['¼', '½', '1', '1½', '2', '4'][i]}
            </button>
          ))}
        </div>
        <small>小节从 0 拍开始，四分音符为 1 拍。</small>
        {error && <small role="alert">{error}</small>}
        <div className="noteRow">
          {note.added && index >= 0 ? (
            <button type="button" className="deleteNote" onClick={() => save()}>
              <Trash2 />
              删除补音
            </button>
          ) : index >= 0 ? (
            <label className="check">
              <input type="checkbox" checked={mute} onChange={(e) => ignore(e.target.checked)} />
              忽略此音
            </label>
          ) : (
            <button type="button" onClick={close}>
              取消
            </button>
          )}
          <button className="primary">{index < 0 ? '添加音符' : '保存修改'}</button>
        </div>
      </form>
    </div>
  )
}
