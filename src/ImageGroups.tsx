import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowDown, Plus, Trash2, ImagePlus } from 'lucide-react'
import { formats, groupName, moveImages, sortImages, validateFiles, type ImageGroup } from './importFiles'

function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(file)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  return <img loading="lazy" decoding="async" alt="" src={url || undefined} />
}

export function ImageGroups({
  initial,
  start,
}: {
  initial: ImageGroup
  start: (groups: ImageGroup[]) => void
}) {
  const [groups, setGroups] = useState([initial])
  const [active, setActive] = useState(0)
  const [selected, setSelected] = useState(new Set<File>())
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const group = groups[active],
    pages = group.images
  const total = groups.reduce((n, g) => n + g.images.length, 0)
  const invalid = groups.findIndex((g) => !g.images.length || g.images.length > 100)
  function change(index: number) {
    setActive(index)
    setSelected(new Set())
    setError('')
    setDeleting(false)
    if (list.current) list.current.scrollTop = 0
  }
  function update(patch: Partial<ImageGroup>) {
    setDeleting(false)
    setGroups(groups.map((g, i) => (i === active ? { ...g, ...patch } : g)))
  }
  function move(to: number) {
    const next = moveImages(groups, active, to, selected)
    if (to >= 0 && !next[active].images.length) {
      next.splice(active, 1)
      if (to > active) to--
    }
    setGroups(next)
    change(to < 0 ? active : to)
  }
  return (
    <>
      <small>每组保存为一份曲谱，最多 100 页。勾选图片可移到其他组。</small>
      <div className="groupBar">
        <select aria-label="切换图片组" value={active} onChange={(e) => change(+e.target.value)}>
          {groups.map((g, i) => (
            <option key={i} value={i}>
              第 {i + 1} 组 · {groupName(g)}（{g.images.length} 页）
            </option>
          ))}
        </select>
        <button
          className="batchSelect"
          onClick={() => {
            if (selected.size && selected.size < pages.length) return move(groups.length)
            setGroups([...groups, { name: '', images: [] }])
            change(groups.length)
          }}
        >
          <Plus size={17} />
          {selected.size && selected.size < pages.length ? '移到新组' : '新建组'}
        </button>
      </div>
      <div className="groupBar">
        <input
          aria-label="曲名"
          maxLength={100}
          placeholder={'曲名 · ' + groupName({ ...group, name: '' })}
          value={group.name}
          onChange={(e) => update({ name: e.target.value })}
        />
        {groups.length > 1 && (
          <button aria-label="删除本组" className="danger" onClick={() => setDeleting(true)}>
            <Trash2 size={18} />
          </button>
        )}
      </div>
      {deleting && (
        <div className="groupBar">
          <small>移除本组及 {pages.length} 张图片？</small>
          <button onClick={() => setDeleting(false)}>取消</button>
          <button
            className="danger"
            onClick={() => {
              setGroups(groups.filter((_, i) => i !== active))
              change(Math.max(0, active - 1))
            }}
          >
            确认移除
          </button>
        </div>
      )}
      <input
        type="file"
        multiple
        hidden
        ref={picker}
        accept={formats.image.accept}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (!files.length) return
          const warning = validateFiles(files, 'image')
          setError(warning)
          if (!warning) update({ images: [...pages, ...sortImages(files)] })
        }}
      />
      <div className="groupTools">
        <button onClick={() => picker.current?.click()}>
          <ImagePlus size={17} />
          添加图片
        </button>
        {pages.length > 1 && (
          <button
            onClick={() => {
              const next = groups.slice()
              next.splice(active, 1, ...pages.map((f, i) => ({ name: i ? '' : group.name, images: [f] })))
              setGroups(next)
              change(active)
            }}
          >
            每张单独成组
          </button>
        )}
        {!!pages.length && (
          <button onClick={() => setSelected(new Set(selected.size === pages.length ? [] : pages))}>
            {selected.size === pages.length ? '取消全选' : '全选'}
          </button>
        )}
      </div>
      {!!selected.size && (
        <div className="groupBar moveTools">
          <small>已选 {selected.size} 页</small>
          <select aria-label="移动所选图片" value="" onChange={(e) => move(+e.target.value)}>
            <option value="" disabled>
              移动到…
            </option>
            <option value={groups.length} disabled={pages.length === selected.size}>
              新组
            </option>
            {groups.map(
              (g, i) =>
                i !== active && (
                  <option key={i} value={i}>
                    第 {i + 1} 组 · {groupName(g)}
                  </option>
                ),
            )}
          </select>
          <button className="danger" onClick={() => move(-1)}>
            移除
          </button>
        </div>
      )}
      <div className="batchList groupPages" ref={list}>
        {!pages.length && (
          <button onClick={() => picker.current?.click()}>
            <Plus />
            为本组选择图片
          </button>
        )}
        {pages.map((file, i) => (
          <div key={i} className="imageOrder">
            <label className="check">
              <input
                type="checkbox"
                checked={selected.has(file)}
                onChange={(e) => {
                  const next = new Set(selected)
                  if (e.target.checked) next.add(file)
                  else next.delete(file)
                  setSelected(next)
                }}
              />
              <Thumbnail file={file} />
              <span>
                <small>第 {i + 1} 页</small>
                {file.name}
              </span>
            </label>
            {[-1, 1].map((delta) => (
              <button
                key={delta}
                disabled={!pages[i + delta]}
                aria-label={(delta < 0 ? '上移' : '下移') + '第' + (i + 1) + '页'}
                onClick={() => {
                  const next = [...pages]
                  next.splice(i, 1)
                  next.splice(i + delta, 0, file)
                  update({ images: next })
                }}
              >
                {delta < 0 ? <ArrowUp size={18} /> : <ArrowDown size={18} />}
              </button>
            ))}
          </div>
        ))}
      </div>
      {(error || invalid >= 0) && (
        <small role="alert" className="batchWarning">
          {error ||
            '第 ' +
              (invalid + 1) +
              ' 组' +
              (groups[invalid].images.length ? '超过 100 页，请拆分。' : '还没有图片，请添加或删除该组。')}
        </small>
      )}
      <div className="batchActions">
        <small>
          共 {groups.length} 组 · {total} 页
        </small>
        <button
          className="primary"
          disabled={invalid >= 0 || deleting}
          onClick={() => start(groups.map((g) => ({ ...g, name: groupName(g) })))}
        >
          导入 {groups.length} 份曲谱
        </button>
      </div>
    </>
  )
}
