import { useEffect, useRef, useState } from 'react'
import { fillMissing, missingPages, runBatch, type Job, type Result } from './batch'
import { importScore, scanImage, store } from './library'
import type { Sheet } from './model'

export function BatchDialog({
  jobs,
  folder,
  saved,
  close,
}: {
  jobs: Job[]
  folder: string
  saved: (s: Sheet) => void
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState(jobs)
  const [results, setResults] = useState<Result[]>([])
  const [current, setCurrent] = useState('')
  const [stopping, setStopping] = useState(false)
  const [phase, setPhase] = useState<'choose' | 'running' | 'done'>('choose')
  const stop = useRef(new AbortController())
  const importing = !('id' in jobs[0])
  const failed = results.filter((r) => r.failed).length
  const incomplete = results.filter((r) => r.missing).length
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function start() {
    setPhase('running')
    await runBatch(
      selected,
      async (job, progress) => {
        if ('id' in job) return fillMissing(job, scanImage, progress)
        const sheet = await importScore(job, progress)
        sheet.folder = folder
        return sheet
      },
      async (sheet) => {
        await store(sheet)
        saved(sheet)
      },
      (i, stage) => {
        const job = selected[i]
        setCurrent(('id' in job ? job.title : job.name) + ' · ' + stage)
      },
      (result) => setResults((prev) => [result, ...prev]),
      stop.current.signal,
    )
    setPhase('done')
  }
  return (
    <dialog
      className="dialog batch"
      ref={dialog}
      aria-labelledby="batchTitle"
      onCancel={(e) => {
        e.preventDefault()
        if (phase !== 'running') close()
      }}
    >
      <h3 id="batchTitle">
        {phase === 'done' ? (results.length < selected.length ? '已停止识别' : '识别结束') : '批量识谱'}
      </h3>
      {phase === 'choose' ? (
        <>
          <p>
            {importing
              ? '每个文件单独存为一份曲谱，保存到「' + (folder || '全部曲谱') + '」。'
              : '仅列出有未识别页的曲谱。只补识别空缺页，保留已识别页和标注。'}
          </p>
          <button
            className="batchSelect"
            onClick={() => setSelected(selected.length === jobs.length ? [] : jobs)}
          >
            {selected.length === jobs.length ? '取消全选' : '全选'} · 已选 {selected.length} / {jobs.length}
          </button>
          <div className="batchList">
            {jobs.map((job, i) => (
              <label key={i} className="check">
                <input
                  type="checkbox"
                  checked={selected.includes(job)}
                  onChange={(e) =>
                    setSelected(e.target.checked ? [...selected, job] : selected.filter((j) => j !== job))
                  }
                />
                <span>{'id' in job ? job.title + ' · ' + missingPages(job) + ' 页待识别' : job.name}</span>
              </label>
            ))}
          </div>
          <div className="batchActions">
            <button onClick={close}>取消</button>
            <button disabled={!selected.length} className="primary" onClick={start}>
              开始识别（{selected.length}）
            </button>
          </div>
        </>
      ) : (
        <>
          <progress max={selected.length} value={results.length} aria-label="处理进度" />
          <p role="status">
            已处理 {results.length} / {selected.length} 份 · 完整识别 {results.length - failed - incomplete} ·
            有未识别页 {incomplete} · 失败 {failed}
          </p>
          {phase === 'running' && <p>{current}</p>}
          {!!results.length && (
            <div className="batchList">
              {results.map((r, i) => (
                <div key={results.length - i}>
                  {r.name}
                  <small className={r.failed || r.missing ? 'batchWarning' : ''}>
                    {r.failed ? '失败 · ' : ''}
                    {r.detail}
                  </small>
                </div>
              ))}
            </div>
          )}
          {phase === 'done' ? (
            <button className="primary" onClick={close}>
              返回曲谱库
            </button>
          ) : (
            <button
              disabled={stopping}
              onClick={() => {
                stop.current.abort()
                setStopping(true)
              }}
            >
              {stopping ? '正在完成当前曲谱…' : '完成当前曲谱后停止'}
            </button>
          )}
        </>
      )}
    </dialog>
  )
}
