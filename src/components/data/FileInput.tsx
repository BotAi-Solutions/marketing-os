// Form control for a file field: shows the current file, uploads on pick or drop, and offers replace, download and remove.
import { Download, LoaderCircle, Upload, X } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { FileThumb } from '@/components/data/FileThumb'
import { Button } from '@/components/ui/button'
import { useDownloadUrl, useFileUrls, useUploadFile } from '@/hooks/useRecords'
import { fileKindLabel, fileProblem, fileSummary, formatBytes, triggerDownload } from '@/lib/files'
import { isFileRef, type FieldValue, type FileField } from '@/lib/schema'
import { cn } from '@/lib/utils'

type Props = { id: string; field: FileField; value: FieldValue | undefined; onChange: (value: FieldValue) => void }

export function FileInput({ id, field, value, onChange }: Props) {
  const current = isFileRef(value) ? value : null
  const upload = useUploadFile()
  const download = useDownloadUrl()
  const { data: urls } = useFileUrls(current ? [current.path] : [])
  const picker = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  // Validates against the field's limits, uploads, then hands the FileRef to the draft.
  async function take(file: File | undefined) {
    if (!file) return
    const problem = fileProblem(field, file)
    if (problem) return void toast.error(problem)
    try {
      onChange(await upload.mutateAsync(file))
    } catch (e) {
      toast.error(`Upload failed: ${(e as Error).message}`)
    }
  }

  async function handleDownload() {
    if (!current) return
    try {
      triggerDownload(await download.mutateAsync(current), current.name)
    } catch (e) {
      toast.error(`Couldn’t download: ${(e as Error).message}`)
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void take(e.dataTransfer.files[0])
  }

  const accepted = field.accept.map(fileKindLabel).join(', ')

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn('rounded-xl border border-dashed p-3 transition-colors', dragging && 'border-primary bg-accent')}
    >
      <input
        ref={picker}
        id={id}
        type="file"
        accept={field.accept.join(',')}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          void take(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {current ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="size-16 shrink-0 overflow-hidden rounded-lg border bg-muted">
            <FileThumb file={current} url={urls?.[current.path]} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium wrap-break-word">{current.name}</p>
            <p className="text-xs text-muted-foreground tabular-nums">{fileSummary(current)}</p>
          </div>
          <div className="flex items-center gap-1">
            <Button type="button" size="sm" variant="outline" disabled={upload.isPending} onClick={() => picker.current?.click()}>
              {upload.isPending ? <LoaderCircle className="animate-spin" /> : <Upload />}
              Replace
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Download file" disabled={download.isPending} onClick={() => void handleDownload()}>
              <Download />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove file" onClick={() => onChange(null)}>
              <X />
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={upload.isPending}
          onClick={() => picker.current?.click()}
          className="flex w-full flex-col items-center gap-1.5 rounded-lg py-5 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {upload.isPending ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <Upload className="size-5" aria-hidden />}
          <span className="font-medium">{upload.isPending ? 'Uploading…' : 'Drop a file here or click to upload'}</span>
          <span className="text-xs">
            {accepted} · up to {formatBytes(field.maxBytes)}
          </span>
        </button>
      )}
    </div>
  )
}
