import type { Shape } from './localScore.ts'
type Matrix = number[]
function compose(a: Matrix, b: Matrix) {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}
// PDF.js 5 supplies a local bounding box for each constructPath. Keep it
// in page pixels, including the viewport flip, graphics state and Form CTMs.
export function pdfPaths(
  list: { fnArray: number[]; argsArray: unknown[][] },
  ops: typeof import('pdfjs-dist').OPS,
  viewport: Matrix,
) {
  const stack: Matrix[] = [],
    shapes: Shape[] = []
  let m = viewport
  for (let i = 0; i < list.fnArray.length; i++) {
    const op = list.fnArray[i],
      args = list.argsArray[i]
    if (op === ops.save) stack.push(m)
    else if (op === ops.restore || op === ops.paintFormXObjectEnd) m = stack.pop() ?? viewport
    else if (op === ops.transform) m = compose(m, args as Matrix)
    else if (op === ops.paintFormXObjectBegin) {
      stack.push(m)
      if (args[0]) m = compose(m, args[0] as Matrix)
    } else if (op === ops.constructPath && args[2] && args[0] !== ops.endPath) {
      const [x, y, u, v] = args[2] as Matrix
      const ax = m[0] * x + m[2] * y + m[4],
        ay = m[1] * x + m[3] * y + m[5]
      const dx = m[0] * (u - x),
        ex = m[2] * (v - y),
        dy = m[1] * (u - x),
        ey = m[3] * (v - y)
      const w = Math.abs(dx) + Math.abs(ex),
        h = Math.abs(dy) + Math.abs(ey)
      if (w < 3 && h < 3) continue
      shapes.push({
        x: ax + Math.min(0, dx) + Math.min(0, ex),
        y: ay + Math.min(0, dy) + Math.min(0, ey),
        w,
        h,
      })
      if (shapes.length > 12000) return []
    }
  }
  return shapes
}
