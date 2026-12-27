import { isBlack, type Bar, type Note } from './model.ts'
import { staffSpace } from './noteEdit.ts'
import { rhythmMark } from './rhythm.ts'

type Context = CanvasRenderingContext2D
function ellipse(ctx: Context, x: number, y: number, w: number, h: number, angle: number) {
  ctx.beginPath()
  ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2)
  ctx.fill()
}
function line(ctx: Context, x: number, y: number, x2: number, y2: number, width: number) {
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}
function accidental(ctx: Context, sharp: boolean) {
  for (const side of [-1, 1]) {
    const x = side * 0.18
    line(
      ctx,
      x,
      sharp ? -1.27 : -0.52 + (side < 0 ? -0.64 : 0),
      x,
      sharp ? 1.27 : 0.52 + (side > 0 ? 0.64 : 0),
      0.075,
    )
    const y = side * 0.4,
      w = sharp ? 0.42 : 0.21
    line(ctx, -w, y + 0.12, w, y - 0.12, 0.21)
  }
}
export function engrave(ctx: Context, bars: Bar[], focus?: Note, ox = 0, oy = 0) {
  const edits = bars.flatMap((bar) => bar.notes.filter((n) => n.added || n.changed).map((n) => ({ bar, n })))
  if (!edits.length) return
  const { width, height } = ctx.canvas
  const pixels = ctx.getImageData(0, 0, width, height).data
  const pixel = (x: number, y: number) => {
    const i = Math.round(x - ox),
      j = Math.round(y - oy)
    return Number(i >= 0 && i < width && j >= 0 && j < height && pixels[4 * (j * width + i) + 1] < 185)
  }
  ctx.save()
  ctx.translate(-ox, -oy)
  ctx.lineCap = 'butt'
  const draw = edits.map(({ bar, n }) => {
    const u = n.space ?? staffSpace(bar)
    const old = n.printed ?? (n.added ? undefined : n)
    const top = n.staffTop ?? (n.y < bar.y + bar.h / 2 ? bar.y + 2 * u : bar.y + bar.h - 6 * u)
    const mark = old && rhythmMark(old, u, pixel)
    const stem = mark?.stem
    const shared =
      old &&
      bar.notes.some(
        (o) =>
          o !== n &&
          !o.added &&
          Math.abs((o.printed ?? o).x - old.x) < u * 0.32 &&
          Math.abs((o.printed ?? o).y - old.y) < u * 5,
      )
    const join = stem && old && (mark.beams || shared) && n.d === old.d && old.x === n.x && !n.mute
    const neighbour = bar.notes.find(
      (o) =>
        o !== n &&
        !o.added &&
        !o.changed &&
        !o.mute &&
        o.t === n.t &&
        o.d === n.d &&
        Math.abs(o.x - n.x) < 0.25 * u &&
        Math.abs(o.y - n.y) < 5 * u,
    )
    const common = join ? stem : neighbour ? rhythmMark(neighbour, u, pixel).stem : undefined
    if (old) {
      ctx.fillStyle = ctx.strokeStyle = 'white'
      const wide = (old.headW ?? 0) > 1.4 * u
      ellipse(ctx, old.x, old.y, u * (wide ? 0.87 : 0.75), u * 0.55, wide ? 0 : -0.36)
      if (stem && !shared)
        line(ctx, stem.x, old.y, stem.x, stem.tip - stem.dir * u * (mark.beams ? 0.5 : 0), 0.19 * u)
      for (const dot of mark?.dots ?? []) ellipse(ctx, dot.x, dot.y, 0.28 * u, 0.28 * u, 0)
      ctx.strokeStyle = '#191919'
      for (let i = 0; i < 5; i++) {
        const y = top + i * u
        if (Math.abs(y - old.y) < u * 0.56) line(ctx, old.x - u * 0.77, y, old.x + u * 0.77, y, u * 0.065)
        if (stem && !shared && y >= Math.min(old.y, stem.tip) && y <= Math.max(old.y, stem.tip))
          line(ctx, stem.x - u * 0.13, y, stem.x + u * 0.13, y, u * 0.065)
      }
      if (stem && shared) line(ctx, stem.x, old.y, stem.x, stem.tip, 0.1 * u)
    }
    return () => {
      if (n.mute) return
      ctx.save()
      ctx.translate(n.x, n.y)
      ctx.scale(u, u)
      ctx.fillStyle = ctx.strokeStyle = n === focus ? '#087966' : '#101010'
      const pos = (n.y - top) / u
      for (let i = -1; i >= pos - 0.08; i--) line(ctx, -0.94, i - pos, 0.94, i - pos, 0.09)
      for (let i = 5; i <= pos + 0.08; i++) line(ctx, -0.94, i - pos, 0.94, i - pos, 0.09)
      const whole = n.d >= 4,
        open = n.d >= 2
      ellipse(ctx, 0, 0, whole ? 0.76 : 0.65, 0.46, whole ? 0 : -0.41)
      if (open) {
        ctx.fillStyle = 'white'
        ellipse(ctx, 0, 0, whole ? 0.39 : 0.49, whole ? 0.26 : 0.19, whole ? 1.18 : -0.5)
        ctx.fillStyle = ctx.strokeStyle
      }
      const natural =
        !isBlack(n.m) &&
        ((old && n.m !== old.m && isBlack(old.m)) ||
          bar.notes.some((o) => o !== n && isBlack(o.m) && (o.m - n.m - 1) % 12 === 0))
      if (isBlack(n.m) || natural) {
        ctx.save()
        // Find space before the chord without overwriting an arpeggio
        // or a neighbouring head. Ignore the horizontal staff rules.
        let offset = 1.25,
          best = Infinity
        for (let distance = 1.25; distance <= 3.25; distance += 0.25) {
          let cost = distance
          for (const dx of [-0.32, 0, 0.32])
            for (let j = -5; j <= 5; j++) {
              const dy = j * 0.21
              if (Math.abs(pos + dy - Math.round(pos + dy)) < 0.09) continue
              cost += pixel(n.x + (dx - distance) * u, n.y + dy * u)
            }
          if (cost < best) {
            best = cost
            offset = distance
          }
        }
        ctx.translate(-offset, 0)
        accidental(ctx, isBlack(n.m))
        ctx.restore()
      }
      if (!whole) {
        const dir = common ? common.dir : pos < 2 ? 1 : -1
        const sx = common ? (common.x - n.x) / u : -dir * 0.55
        const tip = common ? (common.tip - n.y) / u : dir * 3.35
        line(ctx, sx, 0, sx, tip, 0.11)
        if (!common)
          for (let i = 0; i < Math.min(5, Math.max(0, Math.ceil(-Math.log2(n.d)))); i++) {
            const y = tip - dir * i * 0.62
            ctx.beginPath()
            ctx.moveTo(sx, y)
            ctx.bezierCurveTo(sx + 0.08, y - dir * 0.65, sx + 1.35, y - dir * 0.95, sx + 0.68, y - dir * 2.07)
            ctx.bezierCurveTo(sx + 1, y - dir * 1.05, sx + 0.45, y - dir * 0.93, sx, y - dir * 0.61)
            ctx.fill()
          }
      }
      const ratio = n.d / 2 ** Math.floor(Math.log2(n.d))
      const dots = ratio === 1.75 ? 2 : ratio === 1.5 ? 1 : 0
      for (let i = 0; i < dots; i++)
        ellipse(ctx, 1.04 + i * 0.65, Math.abs(pos - Math.round(pos)) < 0.15 ? -0.45 : 0, 0.16, 0.16, 0)
      ctx.restore()
    }
  })
  for (const paint of draw) paint()
  ctx.restore()
}
