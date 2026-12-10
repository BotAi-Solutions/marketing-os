// Creates one gallery record per dropped or picked file, three uploads at a time, with placeholders and a summary toast.
import { useState } from 'react'
import { toast } from 'sonner'
import { useCreateFromFile } from '@/hooks/useRecords'
import { fileProblem } from '@/lib/files'
import { fileFieldsOf, type SectionDef } from '@/lib/schema'

const CONCURRENCY = 3

export type PendingUpload = { key: string; name: string }

export function useGalleryUpload(section: SectionDef) {
  const create = useCreateFromFile(section)
  const field = fileFieldsOf(section).find((f) => f.name === section.gallery?.field)
  const [pending, setPending] = useState<PendingUpload[]>([])

  async function upload(files: File[]) {
    if (!field || files.length === 0) return
    const rejected = files.flatMap((f) => fileProblem(field, f) ?? [])
    const accepted = files.filter((f) => !fileProblem(field, f))
    for (const reason of rejected.slice(0, 3)) toast.error(reason)
    if (rejected.length > 3) toast.error(`${rejected.length - 3} more files were skipped.`)
    if (accepted.length === 0) return

    const jobs = accepted.map((file) => ({ file, key: crypto.randomUUID() }))
    setPending((p) => [...jobs.map((j) => ({ key: j.key, name: j.file.name })), ...p])
    const failures: string[] = []
    let next = 0
    // Each worker takes the next file until none are left, so at most CONCURRENCY run at once.
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++]
        try {
          await create.mutateAsync(job.file)
        } catch (e) {
          failures.push(`${job.file.name}: ${(e as Error).message}`)
        } finally {
          setPending((p) => p.filter((x) => x.key !== job.key))
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker))

    const done = jobs.length - failures.length
    if (done > 0) toast.success(done === 1 ? `Uploaded ${accepted[0].name}` : `Uploaded ${done} files`)
    if (failures.length === 1) toast.error(`Upload failed: ${failures[0]}`)
    else if (failures.length > 1) toast.error(`${failures.length} uploads failed`, { description: failures.slice(0, 3).join('\n') })
  }

  return { upload, pending, accept: field?.accept ?? [], enabled: Boolean(field) }
}
