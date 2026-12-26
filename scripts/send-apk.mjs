// Local handoff of one signed package. No directory listing or path-based file reads.
import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const lan = networkInterfaces().en0?.find(
  (n) =>
    n.family === 'IPv4' &&
    !n.internal &&
    n.netmask === '255.255.255.0' &&
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
)
if (!lan) throw Error('需要连接到私有 Wi-Fi')
const address = lan.address
const subnet = address.slice(0, address.lastIndexOf('.') + 1)
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const file = `ScoreFlow-${version}.apk`
const data = readFileSync('output/android/' + file)
const path = '/' + randomBytes(24).toString('hex') + '/' + file
const ttl = 30 * 60 * 1000
const expires = Date.now() + ttl
const server = createServer((req, res) => {
  if (
    !req.socket.remoteAddress?.startsWith(subnet) ||
    req.headers.host !== address + ':' + server.address().port ||
    !['GET', 'HEAD'].includes(req.method) ||
    req.url !== path ||
    Date.now() >= expires
  ) {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': data.length,
    'Content-Disposition': 'attachment; filename="' + file + '"',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(req.method === 'GET' ? data : undefined)
})
server.listen(0, address, async () => {
  const url = 'http://' + address + ':' + server.address().port + path
  try {
    const response = await fetch(url)
    if (!response.ok || !Buffer.from(await response.arrayBuffer()).equals(data)) throw Error('传输校验失败')
    const other = await fetch(new URL('/', url))
    if (other.status !== 404) throw Error('意外的访问范围')
    console.log("手机下载链接", url)
    execFileSync('qrencode', ['-m', '4', '-s', '6', '-o', `output/android/install-${version}.png`, url])
    console.log('APK SHA-256', createHash('sha256').update(data).digest('hex'))
    console.log(
      '仅限同一局域网内使用，失效时间',
      new Date(expires).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
    )
    setTimeout(() => {
      server.close()
      server.closeAllConnections()
    }, ttl)
  } catch (error) {
    server.close()
    throw error
  }
})
