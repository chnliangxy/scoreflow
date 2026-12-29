import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Paper } from './Paper'
import { shiftPosition } from './stripMotion'
import { stripLayout, stripOffset, stripSelection } from './stripLayout'
import type { Bar, Page, Point, Note } from './model'

type Props = Pick<
  ComponentProps<typeof Paper>,
  'current' | 'picked' | 'attack' | 'simultaneous' | 'black' | 'listen'
> & {
  pages: Page[]
  width: number
  height: number
  zoom: number
  cursor?: number
  choose: (page: number, point: Point, width: number, bar: Bar) => void
  seek: (bar: Bar, note?: Note) => void
}

export function SingleLine({
  pages,
  width,
  height,
  zoom,
  cursor,
  choose,
  seek,
  current,
  picked,
  attack,
  simultaneous,
  black,
  listen,
}: Props) {
  const layout = useMemo(() => stripLayout(pages, width, height, zoom / 100), [pages, width, height, zoom])
  const viewport = useRef<HTMLDivElement>(null)
  const measure = current && layout.lookup.get(current)
  const target = measure ? stripOffset(measure, width, cursor, listen) : 0
  const [windowX, setWindowX] = useState(target)
  const previous = useRef<typeof layout | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const manual = useRef(false)
  const touching = useRef(false)
  const touchLeft = useRef(0)
  const [revision, bump] = useState(0)
  const latestSeek = useRef(seek)
  latestSeek.current = seek
  useLayoutEffect(() => {
    const el = viewport.current!
    const resized = previous.current !== layout
    previous.current = layout
    if (resized) {
      el.scrollTop = layout.extra
      manual.current = false
      touching.current = false
      clearTimeout(timer.current)
    }
    if (manual.current || touching.current) return
    const start = el.scrollLeft
    const distance = Math.abs(start - target)
    const instant =
      resized ||
      distance > width * (listen ? 1.2 : 2) ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    if (instant) setWindowX(target)
    if (!listen || instant || distance < 1) {
      el.scrollTo({ left: target, behavior: instant || listen ? 'instant' : 'smooth' })
      return
    }
    // The target is constant between section boundaries. Finish each
    // short turn and keep the paper completely still until the next one.
    el.scrollLeft = start
    const began = performance.now()
    let frame = 0
    function advance(now: number) {
      if (touching.current || manual.current) return
      const next = shiftPosition(start, target, now - began)
      el.scrollLeft = next
      if (next !== target) frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [layout, target, revision, width, listen])
  useLayoutEffect(() => () => clearTimeout(timer.current), [])

  // Let native touch momentum finish before moving the listening anchor.
  function settle() {
    clearTimeout(timer.current)
    if (touching.current || !manual.current) return
    timer.current = window.setTimeout(() => {
      const el = viewport.current
      if (!el) return
      manual.current = false
      const center = el.scrollLeft + width / 2
      const { bar, note } = stripSelection(layout.measures, center, width, listen)
      latestSeek.current(bar, note)
      bump((i) => i + 1)
    }, 160)
  }

  return (
    <div
      className="lineViewport"
      ref={viewport}
      aria-label="单行演奏谱面"
      onTouchStart={(e) => {
        touchLeft.current = e.currentTarget.scrollLeft
        touching.current = true
        clearTimeout(timer.current)
      }}
      onTouchEnd={() => {
        touching.current = false
        if (listen && !manual.current) bump((i) => i + 1)
        settle()
      }}
      onTouchCancel={() => {
        touching.current = false
        if (listen && !manual.current) bump((i) => i + 1)
        settle()
      }}
      onWheel={(e) => {
        if (e.ctrlKey) return
        manual.current = true
        if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY
        settle()
      }}
      onScroll={(e) => {
        const left = e.currentTarget.scrollLeft
        if (Math.abs(left - windowX) > width * 0.45) setWindowX(left)
        if (touching.current && Math.abs(left - touchLeft.current) > 4) manual.current = true
        settle()
      }}
    >
      <div className="lineTrack" style={{ width: layout.length, height: height + 2 * layout.extra }}>
        {layout.rows.map((row, i) => {
          if (row.left + row.width < windowX - width * 1.5 || row.left > windowX + width * 2.5) return null
          const isHere = !!current && row.bars.includes(current)
          const { page, fit, left, top, width: w, height: h } = row
          return (
            <div className="lineSystem" key={i} style={{ left, top, width: w, height: h }}>
              <Paper
                page={pages[page]}
                system={row.bars}
                number={page + 1}
                count={pages.length}
                fit={fit}
                pan
                tool=""
                color=""
                black={black}
                current={isHere ? current : undefined}
                listen={listen}
                picked={isHere ? picked : undefined}
                simultaneous={simultaneous}
                attack={isHere ? attack : undefined}
                add={() => {}}
                turn={() => {}}
                choose={(pt, rendered) => {
                  clearTimeout(timer.current)
                  manual.current = false
                  const bar = row.bars.find((b) => pt.x < b.x + b.w) ?? row.bars.at(-1)!
                  choose(page, pt, rendered, bar)
                  bump((i) => i + 1)
                }}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
