import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight, Trash2, Volume2, X } from 'lucide-react'
import { nameOf, type Bar, type Note, type Page } from './model'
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
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(page.image)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [page.image])
  const unit = note.headW ?? page.w * 0.01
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
          save({ ...note, m, t: +t, d: +d, mute })
        }}
      >
        <h3>
          {index < 0 ? '补音' : note.added ? '修改补音' : '校音'} · 第 {number} 小节
          <button type="button" aria-label="关闭校音" onClick={close}>
            <X />
          </button>
        </h3>
        <svg
          className="detailNote"
          aria-label="原谱局部放大"
          viewBox={[note.x - 7 * unit, note.y - 2.45 * unit, 14 * unit, 4.9 * unit].join(' ')}
          preserveAspectRatio="xMidYMid slice"
        >
          {url && <image href={url} width={page.w} height={page.h} />}
          <circle
            cx={note.x}
            cy={note.y}
            r={unit * 0.8}
            fill="#28af9430"
            stroke="#11856c"
            strokeWidth={unit * 0.09}
          />
          {note.added && <ellipse cx={note.x} cy={note.y} rx={unit * 0.48} ry={unit * 0.39} fill="#bb581b" />}
        </svg>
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
          <small>±1 半音 · ±12 八度</small>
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
            <button key={v} type="button" aria-pressed={+d === v} onClick={() => duration(String(v))}>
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
