import { inset } from './margins'
import type { PageFit } from './pageFit'
import { useMemo, useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  clamp,
  keyBlue,
  headRadii,
  isBlack,
  nameOf,
  type Attack,
  type Bar,
  type Ink,
  type Note,
  type Page,
  type Point,
} from './model'

export type Tool = 'pen' | 'highlighter' | 'eraser' | 'text' | 'notes' | 'add' | ''
// Adjacent systems can share a 2500px-wide source page. Keep one image
// URL per visible blob and release it when its last slice goes off screen.
const visiblePages = new WeakMap<Blob, { url: string; users: number }>()
type Props = {
  system?: Bar[]

  number: number
  count: number
  page: Page
  fit: PageFit
  pan: boolean
  tool: Tool
  color: string
  black: boolean
  current?: Bar
  attack?: Attack & { cursorX?: number }
  simultaneous: Note[]
  picked?: Note
  listen: boolean
  add: (ink: Ink[]) => void
  turn: (delta: number) => void
  choose: (point: Point, renderedWidth: number) => void
}
export function Paper({
  system,
  number,
  count,
  page,
  fit,
  pan,
  tool,
  color,
  black,
  current,
  attack,
  picked,
  simultaneous,
  listen,
  add,
  turn,
  choose,
}: Props) {
  const [url, setUrl] = useState('')
  const stroke = useRef<Ink | null>(null),
    first = useRef<Point | null>(null)
  const [, redraw] = useState(0)
  const { w, h, ink } = page
  const bars = system ?? page.bars
  const u = w / 1000
  const layout = page.layout
  const viewBox = `${fit.left} 0 ${fit.width} ${fit.height}`
  const y = fit.y
  const barHeight = current ? y(current.y + current.h) - y(current.y) : 0
  useEffect(() => {
    const image = page.image
    const item = visiblePages.get(image) ?? { url: URL.createObjectURL(image), users: 0 }
    visiblePages.set(image, item)
    item.users++
    setUrl(item.url)
    return () => {
      if (--item.users === 0) {
        visiblePages.delete(image)
        URL.revokeObjectURL(item.url)
      }
    }
  }, [page.image])
  const point = (ev: PointerEvent<SVGSVGElement>) => {
    const r = ev.currentTarget.getBoundingClientRect()
    return {
      x: fit.left + clamp((ev.clientX - r.x) / r.width, 0, 1) * fit.width,
      y: fit.fromY(clamp((ev.clientY - r.y) / r.height, 0, 1) * fit.height),
    }
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || e.button !== 0) return
    first.current = point(e)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tool === 'pen' || tool === 'highlighter') {
      stroke.current = {
        color: tool === 'pen' ? color : '#ffcf2580',
        size: (tool === 'pen' ? 2.2 : 16) * u,
        points: [first.current],
      }
    }
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!first.current || !e.isPrimary) return
    const pt = point(e)
    if (stroke.current) {
      stroke.current.points.push(pt)
      redraw((i) => i + 1)
    }
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    if (!first.current || !e.isPrimary) return
    const pt = point(e),
      a = first.current
    first.current = null
    if (stroke.current) {
      const path = stroke.current
      path.points.push({ x: pt.x + 0.01, y: pt.y })
      stroke.current = null
      add([...ink, path])
      return
    }
    if (tool === 'eraser') {
      const at = ink.findLastIndex(
        (mark) =>
          mark.points.some((p) => Math.hypot(pt.x - p.x, pt.y - p.y) < 25 * u) ||
          (mark.label &&
            Math.abs(pt.y - mark.points[0].y) < 25 * u &&
            pt.x >= mark.points[0].x &&
            pt.x < mark.points[0].x + mark.size * mark.label.length),
      )
      if (at !== -1) add(ink.filter((_, i) => i !== at))
      return
    }
    if (
      !tool &&
      !pan &&
      Math.abs(pt.x - a.x) > w * 0.13 &&
      Math.abs(pt.y - a.y) < Math.abs(pt.x - a.x) * 0.8
    ) {
      turn(pt.x < a.x ? 1 : -1)
      return
    }
    if (Math.hypot(pt.x - a.x, pt.y - a.y) < 16 * u)
      choose(pt, (e.currentTarget.getBoundingClientRect().width * w) / fit.width)
  }
  const row = bars.filter((bar) => bar.row === current?.row)
  const notes = useMemo(() => bars.flatMap((b) => b.notes), [bars])
  const blueNotes = useMemo(
    () =>
      black && (
        <svg aria-hidden="true" className="blueNotes" viewBox={viewBox} preserveAspectRatio="none">
          {notes.map(
            (n, i) =>
              !n.mute &&
              !n.added &&
              isBlack(n.m) && (
                <ellipse
                  key={i}
                  cx={n.x}
                  cy={y(n.y)}
                  {...headRadii(n, u)}
                  transform={`rotate(-22 ${n.x} ${y(n.y)})`}
                  fill={keyBlue}
                />
              ),
          )}
        </svg>
      ),
    [black, notes, u, viewBox, y],
  )
  // Reuse one bitmap across clipped bands. Only blank gaps change height.
  const print = useMemo(
    () =>
      url &&
      fit.bands.map((band, index) => {
        const image = {
          width: (100 * w) / fit.width + '%',
          height: (100 * h) / band.height + '%',
          left: (-100 * fit.left) / fit.width + '%',
          top: (-100 * band.source) / band.height + '%',
        }
        return (
          <div
            key={index}
            className="printBand"
            style={{
              top: (100 * band.top) / fit.height + '%',
              height: (100 * band.height) / fit.height + '%',
            }}
          >
            <img
              draggable={false}
              src={url}
              alt={index === 0 ? '钢琴谱' : ''}
              style={{ ...image, clipPath: layout ? inset(layout.music) : undefined }}
            />
            {!system && layout?.title && band.source < (layout.title.y + layout.title.h) * h && (
              <img draggable={false} src={url} alt="" style={{ ...image, clipPath: inset(layout.title) }} />
            )}
          </div>
        )
      }),
    [url, fit, w, h, layout, system],
  )
  return (
    <div className="paper">
      {print}
      {blueNotes}
      <svg
        viewBox={viewBox}
        preserveAspectRatio="none"
        style={{
          touchAction:
            tool && tool !== 'notes' && tool !== 'add'
              ? 'none'
              : pan
                ? 'pan-x pan-y pinch-zoom'
                : 'pan-y pinch-zoom',
          cursor: tool ? 'crosshair' : 'pointer',
        }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          first.current = stroke.current = null
          redraw((i) => i + 1)
        }}
      >
        {fit.pageNumberY !== undefined && (
          <text
            x={fit.left + fit.width / 2}
            y={fit.pageNumberY}
            textAnchor="middle"
            fill="#59615e"
            fontSize={w * 0.014}
          >
            {number} / {count}
          </text>
        )}
        {system && current && !listen && !attack && (
          <rect
            x={current.x}
            y={y(current.y)}
            width={current.w}
            height={barHeight}
            rx={4 * u}
            fill="#17827119"
          />
        )}
        {current && listen && (
          <>
            <rect
              x={row[0].x - 15 * u}
              y={y(current.y)}
              height={barHeight}
              width={row.at(-1)!.x + row.at(-1)!.w - row[0].x + 21 * u}
              rx={9 * u}
              fill="#f49b321f"
            />
            <rect x={current.x} y={y(current.y)} height={barHeight} width={current.w} fill="#f599302b" />
          </>
        )}
        {(tool === 'notes' || tool === 'add') &&
          notes.map(
            (n, i) =>
              (tool === 'notes' || n.added) && (
                <circle
                  key={i}
                  cx={n.x}
                  cy={y(n.y)}
                  r={u * (n.added ? 10 : 7)}
                  fill={n.added ? '#ef8c2a50' : '#219b8728'}
                  stroke={n.added ? '#bb581b' : 'none'}
                  strokeWidth={1.8 * u}
                />
              ),
          )}
        {notes
          .filter((n) => n.added || n.changed)
          .map((n, i) => (
            <g key={i}>
              {n.added && !n.mute && (
                <circle cx={n.x} cy={y(n.y)} r={5 * u} fill={black && isBlack(n.m) ? keyBlue : '#ad4e27'} />
              )}
              {n.changed && (
                <text x={n.x - 6 * u} y={y(n.y) - 10 * u} fill="#ad4e27" fontSize={u * 11} fontWeight="bold">
                  {n.mute ? '×' : nameOf(n.m)}
                </text>
              )}
            </g>
          ))}
        {picked && current && (
          <g className="selectionGuide" pointerEvents="none">
            <line
              x1={picked.x}
              x2={picked.x}
              y1={y(current.y)}
              y2={y(current.y + current.h)}
              stroke="#00816e"
              strokeOpacity={0.76}
              strokeWidth={2.5 * u}
              strokeLinecap="round"
            />
            {simultaneous.map((n, i) => (
              <ellipse
                key={i}
                cx={n.x}
                cy={y(n.y)}
                rx={headRadii(n, u).rx + 3 * u}
                ry={headRadii(n, u).ry + 3 * u}
                transform={`rotate(-22 ${n.x} ${y(n.y)})`}
                fill="#27bc8d44"
                stroke="#00816e"
                strokeWidth={2 * u}
              />
            ))}
          </g>
        )}
        {picked && (
          <g
            className="selectedHead"
            aria-label={'选中 ' + nameOf(picked.m)}
            transform={`translate(${picked.x} ${y(picked.y)})`}
          >
            <circle r={13 * u} fill="#ffb54242" />
            <ellipse
              rx={headRadii(picked, u).rx + 3 * u}
              ry={headRadii(picked, u).ry + 3 * u}
              transform="rotate(-22)"
              fill="#ffb74d66"
              stroke="#e48028"
              strokeWidth={2.3 * u}
            />
          </g>
        )}
        {current && listen && attack && (
          <rect
            key={y(current.y)}
            style={{ transition: 'x 65ms linear' }}
            x={attack.notes[0].x - 1.4 * u}
            y={y(current.y)}
            width={2.8 * u}
            height={barHeight}
            rx={u}
            fill="#df641dcc"
          />
        )}
        {current && !listen && attack && (
          <g>
            <rect
              fill="#17827119"
              x={current.x}
              y={y(current.y)}
              width={current.w}
              height={barHeight}
              rx={u * 4}
            />
            <rect
              fill="#00816eaa"
              x={(attack.cursorX ?? attack.notes[0].x) - u * 1.25}
              y={y(current.y)}
              width={u * 2.5}
              height={barHeight}
              rx={u}
            />
            {attack.notes.map((n, i) => (
              <circle key={i} cx={n.x} cy={y(n.y)} r={9 * u} fill="#3abab474" />
            ))}
          </g>
        )}
        {[...ink, ...(stroke.current ? [stroke.current] : [])].map((path, i) =>
          path.label ? (
            <text key={i} x={path.points[0].x} y={y(path.points[0].y)} fontSize={path.size} fill={path.color}>
              {path.label}
            </text>
          ) : (
            <polyline
              fill="none"
              stroke={path.color}
              key={i}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={path.size}
              points={path.points.map((p) => p.x + ',' + y(p.y)).join(' ')}
            />
          ),
        )}
      </svg>
    </div>
  )
}
