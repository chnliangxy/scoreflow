export const formats = {
  pdf: {
    name: 'PDF 文档',
    accept: '.pdf,application/pdf',
    description: '保留原版谱面，逐页识谱。请选择未加密的 PDF。',
  },
  image: {
    name: '图片',
    accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    description: '照片或截图可分成多组，每组按页序合成一份曲谱。',
  },
  xml: {
    name: 'MusicXML',
    accept:
      '.musicxml,.xml,.mxl,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml,application/xml,text/xml,application/zip,application/octet-stream',
    description: '读取音符和节奏，重新排版，适合播放和跟谱。',
  },
  midi: {
    name: 'MIDI 文件',
    accept: '.mid,.midi,audio/midi,audio/x-midi,audio/mid,application/octet-stream',
    description: '将演奏数据转为钢琴双行谱，保留按键时值，谱面节奏为近似排版。',
  },
}

export type ImageGroup = { name: string; images: File[] }
export function extensions(kind: keyof typeof formats) {
  return formats[kind].accept.split(',').filter((s) => s.startsWith('.'))
}
export function validateFiles(files: File[], kind: keyof typeof formats) {
  const allowed = extensions(kind)
  const wrong = files.find((f) => !allowed.some((ext) => f.name.toLowerCase().endsWith(ext)))
  if (wrong) return '「' + wrong.name + '」格式不符，请选择 ' + allowed.join('、') + ' 文件。'
  const large = files.find((f) => f.size > 80 * 1024 * 1024)
  if (large) return '「' + large.name + '」超过 80 MB，请压缩后再选择。'
  return ''
}
export function sortImages(files: File[]) {
  return [...files].sort((a, b) => a.name.localeCompare(b.name, 'zh', { numeric: true }))
}
export function groupName(group: ImageGroup) {
  return group.name.trim() || group.images[0]?.name.replace(/\.[^.]+$/, '') || '未命名曲谱'
}
export function moveImages(groups: ImageGroup[], from: number, to: number, selected: Set<File>) {
  if (from === to || !selected.size) return groups
  const next = groups.slice()
  const source = groups[from]
  const moved = source.images.filter((f) => selected.has(f))
  next[from] = { ...source, images: source.images.filter((f) => !selected.has(f)) }
  if (to === groups.length) next.push({ name: '', images: moved })
  else if (to >= 0) next[to] = { ...groups[to], images: [...groups[to].images, ...moved] }
  return next
}
