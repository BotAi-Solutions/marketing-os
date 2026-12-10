// Asset viewer: the stored image or PDF at full size with download and open actions, or the external link, plus any long notes.
import { Download, ExternalLink, FileX, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { FileThumb } from '@/components/data/FileThumb'
import { str } from '@/components/preview/values'
import { Button } from '@/components/ui/button'
import { useDownloadUrl, useFileUrls } from '@/hooks/useRecords'
import { fileSummary, isPdf, triggerDownload } from '@/lib/files'
import { shortUrl } from '@/lib/format'
import { isFileRef, type Row, type SectionDef } from '@/lib/schema'

export function AssetPreview({ section, row }: { section: SectionDef; row: Row }) {
  const value = section.gallery ? row[section.gallery.field] : null
  const file = isFileRef(value) ? value : null
  const { data: urls, isPending } = useFileUrls(file ? [file.path] : [])
  const url = file ? urls?.[file.path] : undefined
  const download = useDownloadUrl()
  const linkField = section.fields.find((f) => f.type === 'url')
  const link = linkField ? str(row, linkField.name) : ''
  const notes = section.fields.filter((f) => f.type === 'longtext' && str(row, f.name))

  async function handleDownload() {
    if (!file) return
    try {
      triggerDownload(await download.mutateAsync(file), file.name)
    } catch (e) {
      toast.error(`Couldn’t download: ${(e as Error).message}`)
    }
  }

  return (
    <article className="mx-auto w-full max-w-4xl space-y-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-heading text-xl font-semibold tracking-tight wrap-break-word">{row.title || `Untitled ${section.singular}`}</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {file ? `${file.name} · ${fileSummary(file)}` : link ? shortUrl(link) : 'No file yet'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {file && (
            <Button variant="outline" size="sm" disabled={download.isPending} onClick={() => void handleDownload()}>
              <Download />
              Download
            </Button>
          )}
          {file && url && (
            <Button variant="ghost" size="sm" asChild>
              <a href={url} target="_blank" rel="noreferrer">
                <ExternalLink />
                Open
              </a>
            </Button>
          )}
          {!file && link && (
            <Button variant="outline" size="sm" asChild>
              <a href={link} target="_blank" rel="noreferrer">
                <Link2 />
                Open link
              </a>
            </Button>
          )}
        </div>
      </header>

      {file ? (
        isPdf(file) && url ? (
          <iframe src={url} title={file.name} className="h-[75svh] w-full rounded-xl border bg-background" />
        ) : (
          <div className="flex max-h-[75svh] min-h-64 items-center justify-center overflow-hidden rounded-xl border bg-[repeating-conic-gradient(var(--color-muted)_0_25%,transparent_0_50%)] bg-size-[20px_20px]">
            <FileThumb file={file} url={url ?? (isPending ? undefined : '')} fit="contain" className="max-h-[75svh]" />
          </div>
        )
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-16 text-center text-sm text-muted-foreground">
          {link ? <Link2 className="size-6" aria-hidden /> : <FileX className="size-6" aria-hidden />}
          <p>{link ? 'This asset lives outside the console.' : 'Edit this asset to upload an image or PDF.'}</p>
        </div>
      )}

      {notes.map((f) => (
        <section key={f.name} className="space-y-1.5">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{f.label}</h3>
          <pre className="rounded-xl border bg-card p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-card-foreground">{str(row, f.name)}</pre>
        </section>
      ))}
    </article>
  )
}
