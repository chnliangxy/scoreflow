import { useEffect, useRef, useState } from 'react'
import { fillMissing, missingPages, runBatch, type Job, type Result } from './batch'
import { importScore, scanImage, store, type ImportSession } from './library'
import type { Sheet } from './model'

export function BatchDialog({
  jobs,
  folder,
  saved,
  close,
}: {
  jobs: Job[]
  folder: string
  saved: (s: Sheet[]) => void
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
  const [merge, setMerge] = useState(false)
  const [order, setOrder] = useState(jobs)
  const [title, setTitle] = useState('')
  const images = order.filter(
    (j): j is File => selected.includes(j) && !('id' in j) && /\.(png|jpe?g|webp)$/i.test(j.name),
  )
  const canMerge = images.length === selected.length && images.length > 1
  const joined = merge && canMerge
  const queue = joined ? [images[0]] : selected
  const failed = results.filter((r) => r.failed).length
  const incomplete = results.filter((r) => r.missing).length
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  async function start() {
    setPhase('running')
    const session: ImportSession = {}
    const updates: Sheet[] = []
    try {
      await runBatch(
        queue,
        async (job, progress) => {
          if ('id' in job) return fillMissing(job, scanImage, progress)
          const sheet = await importScore(job, progress, false, session, joined ? images : undefined)
          if (joined && title.trim()) sheet.title = title.trim()
          sheet.folder = folder
          return sheet
        },
        async (sheet) => {
          await store(sheet)
          updates.push(sheet)
        },
        (i, stage) => {
          const job = queue[i]
          setCurrent(
            (joined && title.trim() ? title.trim() : 'id' in job ? job.title : job.name) + ' · ' + stage,
          )
        },
        (result) =>
          setResults((prev) => [
            joined && title.trim() ? { ...result, name: title.trim() } : result,
            ...prev,
          ]),
        stop.current.signal,
      )
    } finally {
      session.worker?.destroy()
      if (updates.length) saved(updates.reverse())
      setPhase('done')
    }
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
        {phase === 'done' ? (results.length < queue.length ? '已停止识别' : '识别结束') : '批量识谱'}
      </h3>
      {phase === 'choose' ? (
        <>
          <p>
            {joined
              ? '按列表从上到下合并，可调整页序。'
              : importing
                ? '每个文件单独存为一份曲谱，保存到「' + (folder || '全部曲谱') + '」。'
                : '仅列出有未识别页的曲谱。只补识别空缺页，保留已识别页和标注。'}
          </p>
          {canMerge && (
            <label className="check">
              <input
                type="checkbox"
                checked={merge}
                onChange={(e) => {
                  setMerge(e.target.checked)
                  if (e.target.checked)
                    setOrder(
                      [...jobs].sort((a, b) =>
                        ('name' in a ? a.name : '').localeCompare('name' in b ? b.name : '', 'zh', {
                          numeric: true,
                        }),
                      ),
                    )
                }}
              />
              合并成一份多页曲谱
            </label>
          )}
          {joined && (
            <input
              aria-label="合并曲名"
              placeholder={images[0].name.replace(/\.[^.]+$/, '')}
              value={title}
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
          {!joined && (
            <button
              className="batchSelect"
              onClick={() => setSelected(selected.length === jobs.length ? [] : jobs)}
            >
              {selected.length === jobs.length ? '取消全选' : '全选'} · 已选 {selected.length} / {jobs.length}
            </button>
          )}
          <div className="batchList">
            {joined
              ? images.map((image, i) => (
                  <div className="imageOrder" key={image.name + i}>
                    <span>
                      {i + 1}. {image.name}
                    </span>
                    {[-1, 1].map((delta) => (
                      <button
                        key={delta}
                        aria-label={(delta < 0 ? '上移' : '下移') + image.name}
                        disabled={!images[i + delta]}
                        onClick={() => {
                          const next = [...order],
                            from = next.indexOf(image),
                            to = next.indexOf(images[i + delta])
                          next[from] = images[i + delta]
                          next[to] = image
                          setOrder(next)
                        }}
                      >
                        {delta < 0 ? '↑' : '↓'}
                      </button>
                    ))}
                  </div>
                ))
              : order.map((job, i) => (
                  <label key={i} className="check">
                    <input
                      type="checkbox"
                      checked={selected.includes(job)}
                      onChange={(e) =>
                        setSelected(e.target.checked ? [...selected, job] : selected.filter((j) => j !== job))
                      }
                    />
                    <span>
                      {'id' in job ? job.title + ' · ' + missingPages(job) + ' 页待识别' : job.name}
                    </span>
                  </label>
                ))}
          </div>
          <div className="batchActions">
            <button onClick={close}>取消</button>
            <button disabled={!selected.length} className="primary" onClick={start}>
              {joined ? '合并识别' : '开始识别'}（{selected.length}）
            </button>
          </div>
        </>
      ) : (
        <>
          <progress max={queue.length} value={results.length} aria-label="处理进度" />
          <p role="status">
            已处理 {results.length} / {queue.length} 份 · 完整识别 {results.length - failed - incomplete} ·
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
