import type { Sheet, Page } from './model'

import type { ImageGroup } from './importFiles'
export type Job = File | Sheet | ImageGroup
type Progress = (message: string) => void
export function missingPages(s: Sheet) {
  return s.format === 'MusicXML' ? 0 : s.pages.filter((p) => !p.bars.length).length
}

export function importError(err: unknown) {
  if (!(err instanceof Error)) return '请检查文件'
  if (err.name === 'QuotaExceededError') return '本机存储空间不足，请清理空间后重试'
  if (err.name === 'PasswordException') return '暂不支持加密 PDF，请选择无密码版本'
  if (err.name === 'InvalidPDFException') return 'PDF 文件损坏或格式无效'
  return err.message
}

export async function fillMissing(
  s: Sheet,
  scan: (p: Page, beats: number, firstPage: boolean) => Promise<Page['bars']>,
  progress: Progress,
) {
  const pages = [...s.pages]
  let changed = false
  for (const [i, p] of pages.entries()) {
    if (s.format === 'MusicXML' || p.bars.length) continue
    progress('正在识别第 ' + (i + 1) + ' / ' + pages.length + ' 页')
    const bars = await scan(p, pages[i - 1]?.bars.at(-1)?.beats ?? 4, i === 0)
    if (bars.length) {
      pages[i] = { ...p, bars, local: 'image' }
      changed = true
    }
  }
  return changed ? { ...s, pages } : s
}

export type Result = { name: string; detail: string; failed: boolean; missing: number }
export async function runBatch(
  jobs: Job[],
  process: (job: Job, progress: Progress) => Promise<Sheet>,
  save: (s: Sheet) => Promise<void>,
  report: (index: number, stage: string) => void,
  done: (result: Result) => void,
  signal: AbortSignal,
) {
  for (const [i, job] of jobs.entries()) {
    if (signal.aborted) break
    const name = 'id' in job ? job.title : job.name
    const progress = (stage: string) => report(i, stage)
    progress('正在识谱')
    try {
      const sheet = await process(job, progress)
      if (sheet !== job) {
        progress('正在保存到曲谱库')
        await save(sheet)
      }
      const missing = missingPages(sheet)
      done({
        name,
        failed: false,
        missing,
        detail: missing
          ? missing + ' / ' + sheet.pages.length + ' 页未识别，已保留原图'
          : sheet.pages.length + ' 页已识别',
      })
    } catch (err) {
      done({ name, failed: true, missing: 0, detail: importError(err) })
    }
  }
}
