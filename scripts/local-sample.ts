import type { Connect } from 'vite'
import { existsSync, createReadStream } from 'node:fs'
import { resolve } from 'node:path'

// The user's personal PDF is a local fixture. Do not bundle it into dist or the service worker.
export const localSample: Connect.NextHandleFunction = (req, res, next) => {
  const file = req.url === '/river.pdf' ? 'river.pdf' : req.url === '/river.json' ? 'river.json' : ''
  if (!file) return next()
  const path = resolve('output/sample', file)
  if (
    !existsSync(path) ||
    !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '')
  ) {
    res.statusCode = 204
    res.end()
    return
  }
  res.setHeader('Content-Type', file.endsWith('pdf') ? 'application/pdf' : 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  createReadStream(path)
    .on('error', () => res.destroy())
    .pipe(res)
}
