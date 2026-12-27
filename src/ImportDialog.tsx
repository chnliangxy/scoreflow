import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, FileText, FolderOpen, Images, Music2, Piano, X } from 'lucide-react'
import { extensions, formats, validateFiles } from './importFiles'

type Kind = keyof typeof formats
const icons = { pdf: FileText, image: Images, xml: Music2, midi: Piano }

function FormatIcon({ kind }: { kind: Kind }) {
  const Icon = icons[kind]
  return (
    <span className="formatIcon" data-kind={kind}>
      <Icon aria-hidden="true" />
    </span>
  )
}

export function ImportDialog({
  close,
  choose,
}: {
  close: () => void
  choose: (files: File[], image: boolean) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const previous = useRef<HTMLButtonElement | null>(null)
  const action = useRef<HTMLButtonElement>(null)
  const [kind, setKind] = useState<Kind>()
  const [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    if (kind) action.current?.focus()
    else previous.current?.focus()
  }, [kind])
  function back() {
    setKind(undefined)
    setError('')
  }
  return (
    <dialog
      className="dialog batch importTypes"
      ref={dialog}
      aria-labelledby="importTitle"
      onCancel={(e) => {
        if (kind) {
          e.preventDefault()
          back()
        } else close()
      }}
    >
      <header>
        {kind && (
          <button aria-label="返回文件类型" onClick={back}>
            <ChevronLeft />
          </button>
        )}
        <h3 id="importTitle">{kind ? formats[kind].name : '选择文件类型'}</h3>
        <button aria-label="关闭" onClick={close}>
          <X size={18} />
        </button>
      </header>
      {!kind ? (
        <div className="formatGrid">
          {(Object.keys(formats) as Kind[]).map((type) => (
            <button
              key={type}
              className="formatOption"
              onClick={(e) => {
                previous.current = e.currentTarget
                setKind(type)
              }}
            >
              <FormatIcon kind={type} />
              {formats[type].name}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="formatDetails" id="formatDetails">
            <FormatIcon kind={kind} />
            <div>
              <strong>
                {extensions(kind)
                  .map((ext) => ext.slice(1).toUpperCase())
                  .join(' · ')}
              </strong>
              <p>{formats[kind].description}</p>
            </div>
          </div>
          <input
            type="file"
            multiple
            hidden
            ref={picker}
            accept={formats[kind].accept}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              if (!files.length) return
              const message = validateFiles(files, kind)
              if (message) setError(message)
              else choose(files, kind === 'image')
            }}
          />
          <div className="formatAction">
            {error ? (
              <small role="alert" className="batchWarning">
                {error}
              </small>
            ) : (
              <small>支持多选，单个文件不超过 80 MB。</small>
            )}
            <button
              ref={action}
              className="primary"
              aria-describedby="formatDetails"
              onClick={() => picker.current?.click()}
            >
              <FolderOpen size={18} />
              {kind === 'image' ? '选择图片' : '选择文件'}
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}
