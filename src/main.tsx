import 'core-js/actual/array/at.js'
import 'core-js/actual/array/find-last.js'
import 'core-js/actual/array/find-last-index.js'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowDownAZ,
  BookOpen,
  ChevronRight,
  Clock3,
  Ellipsis,
  Folder,
  FolderPlus,
  Heart,
  LibraryBig,
  LoaderCircle,
  Plus,
  Search,
  HardDrive,
  Trash2,
  X,
  AudioLines,
} from 'lucide-react'
import { prepareLayout, prepareRhythm, importScore, library, remove, store } from './library'
import { needsLayout } from './margins'
import { Reader } from './Reader'
import type { Sheet } from './model'
import { ImportDialog } from './ImportDialog'
import { sortImages, type ImageGroup } from './importFiles'
import { BatchDialog } from './BatchDialog'
import { importError, missingPages, type Job } from './batch'
import './style.css'

const tabs = [
  { name: '全部曲谱', icon: LibraryBig },
  { name: '最近打开', icon: Clock3 },
  { name: '我的收藏', icon: Heart },
]
function App() {
  const [scores, setScores] = useState<Sheet[]>([])
  const [active, setActive] = useState<Sheet>()
  const [status, setStatus] = useState('正在打开曲谱库')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState('全部曲谱')
  const [edit, setEdit] = useState<Sheet>()
  const [confirm, setConfirm] = useState(false)
  const [newFolder, setNewFolder] = useState(false)
  const [folders, setFolders] = useState<string[]>(() => JSON.parse(localStorage.folders || '[]'))
  const [alphabet, setAlphabet] = useState(false)
  const [batch, setBatch] = useState<Job[]>([])
  const [picking, setPicking] = useState(false)
  useEffect(() => {
    library()
      .then(setScores)
      .catch(() => setError('曲谱库未能载入，请检查浏览器存储权限'))
      .finally(() => setStatus(''))
  }, [])
  const featured = [...scores].sort((a, b) => b.opened - a.opened || b.created - a.created)[0]
  const visible = scores
    .filter(
      (s) =>
        (tab === '全部曲谱' ||
          (tab === '最近打开' && s.opened) ||
          (tab === '我的收藏' && s.favorite) ||
          tab === 'folder:' + s.folder) &&
        (s.title + ' ' + s.author).toLowerCase().includes(search.trim().toLowerCase()),
    )
    .sort((a, b) =>
      alphabet
        ? a.title.localeCompare(b.title, 'zh')
        : tab === '最近打开'
          ? b.opened - a.opened
          : b.created - a.created,
    )
  function save(s: Sheet) {
    setScores((list) => [s, ...list.filter((item) => item.id !== s.id)])
    store(s).catch(() => setError('本机空间不足，修改可能无法保留'))
  }
  async function open(s: Sheet) {
    if (s.pages.some((p) => needsLayout(p.layout))) {
      setStatus('正在整理谱面')
      for (const [i, page] of s.pages.entries()) await prepareLayout(page, i === 0)
    }
    // Reader persists the upgraded score together with its new opening time.
    const sheet = await prepareRhythm(s, setStatus)
    setStatus('')
    setActive({ ...sheet, opened: Date.now() })
  }
  async function upload(f: File, group?: ImageGroup) {
    let stage = '正在导入曲谱'
    function progress(message: string) {
      stage = message
      setStatus(message)
    }
    progress(stage)
    setError('')
    try {
      const s = await importScore(f, progress, false, undefined, group?.images)
      if (group) s.title = group.name
      if (tab.startsWith('folder:')) s.folder = tab.slice(7)
      progress('正在保存到曲谱库')
      await store(s)
      setSearch('')
      if (!s.folder) setTab('全部曲谱')
      progress('正在打开曲谱')
      await open(s)
    } catch (err) {
      const reason = importError(err)
      setError('导入失败（' + stage.replace(/^正在/, '') + '） ' + reason)
    } finally {
      setStatus('')
    }
  }
  if (active)
    return (
      <Reader
        initial={active}
        close={async (s) => {
          await store(s)
          setScores((list) => [s, ...list.filter((item) => item.id !== s.id)])
          setActive(undefined)
        }}
      />
    )
  const go = (t: string) => {
    setTab(t)
    setSearch('')
  }
  return (
    <div className="app">
      <aside>
        <div className="brand">
          <img src="/icon.svg" alt="" />
          自由钢琴谱
        </div>
        <nav>
          {tabs.map(({ name, icon: Icon }) => (
            <button key={name} className={name === tab ? 'chosen' : ''} onClick={() => go(name)}>
              <Icon />
              {name}
            </button>
          ))}
        </nav>
        <div className="folders">
          <h4>
            文件夹
            <button title="新建文件夹" onClick={() => setNewFolder(true)}>
              <FolderPlus size={17} />
            </button>
          </h4>
          {folders.map((f) => (
            <button
              className={'folder:' + f === tab ? 'chosen' : ''}
              key={f}
              onClick={() => go('folder:' + f)}
            >
              <Folder />
              {f}
            </button>
          ))}
          {!folders.length && (
            <button className="small" onClick={() => setNewFolder(true)}>
              <Plus />
              新建文件夹
            </button>
          )}
        </div>
        <div className="local">
          <HardDrive size={17} /> 本机曲谱库
        </div>
      </aside>
      <main className="home">
        <div className="homebar">
          <div className="mobileBrand">
            <img src="/icon.svg" alt="" />
            自由钢琴谱
          </div>
          <label className="search">
            <Search size={19} />
            <input
              type="search"
              placeholder="搜索曲名或作者"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button className="primary" disabled={!!status} onClick={() => setPicking(true)}>
            <Plus />
            导入曲谱
          </button>
        </div>
        {visible.some(missingPages) && (
          <div className="batchHint">
            <button onClick={() => setBatch(visible.filter(missingPages))}>批量补识别</button>
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
            <button onClick={() => setError('')}>
              <X size={18} />
            </button>
          </div>
        )}
        {featured && !search && tab === '全部曲谱' && (
          <section className="feature">
            <div className="featuredText">
              <div className="eyebrow">
                <AudioLines size={17} />
                {featured.opened ? '继续阅读' : '最近添加'}
              </div>
              <h1>{featured.title}</h1>
              <p>
                {featured.author && featured.author + '　·　'}第 {featured.page + 1} / {featured.pages.length}{' '}
                页
              </p>
              <div className="featureActions">
                <button className="primary" onClick={() => open(featured)}>
                  <BookOpen size={18} />
                  {featured.opened ? '继续看谱' : '打开曲谱'}
                </button>
              </div>
            </div>
            <button className="bookArt" aria-label={'打开 ' + featured.title} onClick={() => open(featured)}>
              <img src={featured.cover} alt="" />
            </button>
          </section>
        )}
        <div className="sectionHead">
          <h2>
            {search ? '搜索结果' : tab.replace(/^folder:/, '')} <span>{visible.length}</span>
          </h2>
          <button className="mobileFolder" onClick={() => setNewFolder(true)} title="文件夹">
            <FolderPlus size={19} />
          </button>
          <button className="sort" onClick={() => setAlphabet(!alphabet)}>
            <ArrowDownAZ size={18} />
            {alphabet ? '按曲名' : tab === '最近打开' ? '最近打开' : '最近添加'}
          </button>
        </div>
        <div className="sheetlist">
          {visible.map((s) => (
            <div className="item" key={s.id}>
              <button className="openItem" onClick={() => open(s)}>
                <img src={s.cover} alt="" />
                <span className="title">
                  <b>{s.title}</b>
                  <small>{[s.author, s.folder].filter(Boolean).join(' · ') || s.format}</small>
                </span>
                <span className="format">{s.format}</span>
                <span className="pages">{s.pages.length} 页</span>
              </button>
              <button
                className={'star ' + (s.favorite ? 'liked' : '')}
                aria-label={s.favorite ? '取消收藏' : '收藏'}
                onClick={() => save({ ...s, favorite: !s.favorite })}
              >
                <Heart fill={s.favorite ? 'currentColor' : 'none'} />
              </button>
              <button
                aria-label="管理曲谱"
                onClick={() => {
                  setEdit(s)
                  setConfirm(false)
                }}
              >
                <Ellipsis />
              </button>
              <button className="openArrow" aria-label="打开曲谱" onClick={() => open(s)}>
                <ChevronRight />
              </button>
            </div>
          ))}
        </div>
        {!visible.length && !status && (
          <div className="empty">
            <LibraryBig size={32} />
            <p>
              {search
                ? '没有找到匹配的曲谱'
                : tab === '我的收藏'
                  ? '点击爱心收藏曲谱'
                  : tab === '最近打开'
                    ? '还没有打开过曲谱'
                    : '导入你的第一份曲谱'}
            </p>
          </div>
        )}
      </main>
      {picking && (
        <ImportDialog
          close={() => setPicking(false)}
          choose={(files, image) => {
            setPicking(false)
            setError('')
            if (image) setBatch([{ name: '', images: sortImages(files) }])
            else if (files.length > 1) setBatch(files)
            else upload(files[0])
          }}
        />
      )}
      {!!batch.length && (
        <BatchDialog
          jobs={batch}
          singleGroup={(group) => {
            setBatch([])
            upload(group.images[0], group)
          }}
          folder={tab.startsWith('folder:') ? tab.slice(7) : ''}
          saved={(updates) => {
            const ids = new Set(updates.map((s) => s.id))
            setScores((prev) => [...updates, ...prev.filter((item) => !ids.has(item.id))])
            const s = updates[0]
            if (!('id' in batch[0])) go(s.folder ? 'folder:' + s.folder : '全部曲谱')
          }}
          close={() => setBatch([])}
        />
      )}
      {status && (
        <div className="mask">
          <div className="busy">
            <LoaderCircle className="spin" />
            {status}
          </div>
        </div>
      )}
      {newFolder && (
        <div className="mask">
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault()
              const name = String(new FormData(e.currentTarget).get('folder')).trim()
              if (!name) return
              const next = [...new Set([...folders, name])]
              localStorage.folders = JSON.stringify(next)
              setFolders(next)
              go('folder:' + name)
              setNewFolder(false)
            }}
          >
            <h3>
              文件夹
              <button type="button" onClick={() => setNewFolder(false)}>
                <X />
              </button>
            </h3>
            {folders.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  go('folder:' + f)
                  setNewFolder(false)
                }}
              >
                <Folder />
                {f}
              </button>
            ))}
            <input name="folder" placeholder="新文件夹名称" maxLength={36} required autoFocus />
            <button className="primary">新建文件夹</button>
          </form>
        </div>
      )}
      {edit && (
        <div className="mask">
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault()
              if (edit.title.trim()) {
                save(edit)
                setEdit(undefined)
              }
            }}
          >
            <h3>
              管理曲谱
              <button type="button" onClick={() => setEdit(undefined)}>
                <X />
              </button>
            </h3>
            <label>
              曲名
              <input
                required
                value={edit.title}
                onChange={(e) => setEdit({ ...edit, title: e.target.value })}
              />
            </label>
            <label>
              作者
              <input value={edit.author} onChange={(e) => setEdit({ ...edit, author: e.target.value })} />
            </label>
            <label>
              文件夹
              <select value={edit.folder} onChange={(e) => setEdit({ ...edit, folder: e.target.value })}>
                <option value="">未分类</option>
                {folders.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
            <button className="primary">保存</button>
            <button
              type="button"
              className="danger"
              onClick={async () => {
                if (!confirm) {
                  setConfirm(true)
                  return
                }
                await remove(edit.id)
                setScores((list) => list.filter((s) => s.id !== edit.id))
                setEdit(undefined)
              }}
            >
              <Trash2 size={17} />
              {confirm ? '再次点击删除曲谱和所有标注' : '删除曲谱'}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
