// Thumbnail grid for a gallery section: one card per record with its file preview, status and a download/delete menu.
import { Download, EllipsisVertical, Link2, LoaderCircle, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { FileThumb } from '@/components/data/FileThumb'
import { StatusBadge } from '@/components/data/StatusBadge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { PendingUpload } from '@/hooks/useGalleryUpload'
import { useDeleteRow, useDownloadUrl, useFileUrls } from '@/hooks/useRecords'
import { fileSummary, isImage, triggerDownload } from '@/lib/files'
import { isFileRef, statusFieldOf, type FileRef, type Row, type SectionDef } from '@/lib/schema'

type Props = { section: SectionDef; rows: Row[]; pending: PendingUpload[]; onOpen: (id: string) => void }

export function FileGallery({ section, rows, pending, onOpen }: Props) {
  const fieldName = section.gallery?.field ?? ''
  const linkField = section.fields.find((f) => f.type === 'url')
  const status = statusFieldOf(section)
  const fileOf = (row: Row): FileRef | null => {
    const value = row[fieldName]
    return isFileRef(value) ? value : null
  }
  const imagePaths = rows.flatMap((r) => {
    const file = fileOf(r)
    return file && isImage(file) ? [file.path] : []
  })
  const { data: urls = {} } = useFileUrls(imagePaths)
  const download = useDownloadUrl()
  const remove = useDeleteRow(section.key)
  const [toDelete, setToDelete] = useState<Row | null>(null)

  async function handleDownload(file: FileRef) {
    try {
      triggerDownload(await download.mutateAsync(file), file.name)
    } catch (e) {
      toast.error(`Couldn’t download: ${(e as Error).message}`)
    }
  }

  async function handleDelete(row: Row) {
    setToDelete(null)
    try {
      await remove.mutateAsync(row.id)
      toast.success(`Deleted “${row.title}”`)
    } catch (e) {
      toast.error(`Couldn’t delete: ${(e as Error).message}`)
    }
  }

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label={`${section.plural} gallery`}>
        {pending.map((p) => (
          <li key={p.key} className="overflow-hidden rounded-xl border bg-card" aria-busy>
            <div className="flex aspect-4/3 items-center justify-center bg-muted text-muted-foreground">
              <LoaderCircle className="size-6 animate-spin" aria-hidden />
            </div>
            <div className="space-y-1 p-3">
              <p className="truncate text-sm font-medium">{p.name}</p>
              <p className="text-xs text-muted-foreground">Uploading…</p>
            </div>
          </li>
        ))}
        {rows.map((row) => {
          const file = fileOf(row)
          const linkValue = linkField ? row[linkField.name] : null
          const link = typeof linkValue === 'string' && linkValue ? linkValue : null
          return (
            <li
              key={row.id}
              className="group relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-sm"
            >
              <div className="aspect-4/3 overflow-hidden border-b bg-muted">
                {file ? (
                  <FileThumb file={file} url={urls[file.path]} className="transition-transform duration-300 group-hover:scale-[1.02]" />
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground">
                    <Link2 className="size-7" aria-hidden />
                    <span className="text-[0.7rem] font-medium tracking-wide uppercase">{link ? 'Link' : 'No file'}</span>
                  </div>
                )}
              </div>
              <div className="space-y-1.5 p-3">
                <button
                  type="button"
                  onClick={() => onOpen(row.id)}
                  className="block w-full truncate pr-6 text-left text-sm font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                  title={row.title}
                >
                  {row.title}
                </button>
                <p className="truncate text-xs text-muted-foreground tabular-nums">{file ? fileSummary(file) : link ? 'External link' : 'Details only'}</p>
                {status && <StatusBadge status={(row[status.name] as string | null) ?? null} />}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    size="icon-xs"
                    className="absolute top-2 right-2 z-10 opacity-0 shadow-xs group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-sm:opacity-100"
                    aria-label={`Actions for “${row.title}”`}
                  >
                    <EllipsisVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {file && (
                    <DropdownMenuItem onSelect={() => void handleDownload(file)}>
                      <Download />
                      Download
                    </DropdownMenuItem>
                  )}
                  {link && (
                    <DropdownMenuItem asChild>
                      <a href={link} target="_blank" rel="noreferrer">
                        <Link2 />
                        Open link
                      </a>
                    </DropdownMenuItem>
                  )}
                  {(file || link) && <DropdownMenuSeparator />}
                  <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(row)}>
                    <Trash2 />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          )
        })}
      </ul>

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{toDelete?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the {section.singular}, its stored file and links to it from other records. This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toDelete && void handleDelete(toDelete)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
