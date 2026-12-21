import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { promisify } from 'node:util'
import type { Connect } from 'vite'

const run = promisify(execFile)
let busy = false
const binary = process.env.AUDIVERIS_BIN || resolve('.tools/Audiveris/Audiveris.app/Contents/MacOS/Audiveris')

export const recognize: Connect.NextHandleFunction = async (req, res) => {
  const fail = (status: number, msg: string) => {
    res.statusCode = status
    res.end(msg)
  }
  if (
    req.method !== 'POST' ||
    req.headers['content-type'] !== 'image/png' ||
    !req.headers.origin ||
    (req.headers.origin !== 'http://' + req.headers.host &&
      req.headers.origin !== 'https://' + req.headers.host) ||
    req.headers['x-folio'] !== 'page'
  )
    return fail(403, '仅支持从本应用识别')
  if (!existsSync(binary)) return fail(503, '未配置本机 Audiveris，仍可看谱和标注')
  if (busy) return fail(429, '识谱服务正在处理其他谱页，请稍后重试')
  busy = true
  let dir = ''
  try {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 24 * 1024 ** 2) return fail(413, '谱页文件过大')
      chunks.push(chunk)
    }
    const png = Buffer.concat(chunks)
    if (
      png.length < 24 ||
      png.readUInt32BE(0) !== 0x89504e47 ||
      png.readUInt32BE(16) * png.readUInt32BE(20) > 14e6
    )
      return fail(400, '无效的谱页')
    dir = await mkdtemp(join(tmpdir(), 'folio-'))
    const input = join(dir, 'score.png')
    await writeFile(input, png)
    const env = {
      ...process.env,
      JAVA_TOOL_OPTIONS: '-Djava.awt.headless=true -Duser.home="' + dir + '" -Xmx3g',
    }
    await run(binary, ['-batch', '-export', '-save', '-output', dir, '--', input], {
      timeout: 150000,
      env,
      maxBuffer: 4 * 1024 ** 2,
    })
    const { stdout } = await run('python3', [resolve('scripts/omr.py'), join(dir, 'score')], {
      timeout: 15000,
    })
    res.setHeader('Content-Type', 'application/json')
    res.end(stdout)
  } catch (e) {
    console.warn('OMR failed', e instanceof Error ? e.message.slice(0, 240) : e)
    fail(422, '未能识别这页钢琴谱，请检查清晰度及谱表')
  } finally {
    busy = false
    if (dir) await rm(dir, { recursive: true, force: true })
  }
}
