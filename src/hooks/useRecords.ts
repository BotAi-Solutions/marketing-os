// React Query hooks: the only way UI code reads or writes records, always within the current project.
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useCurrentProject } from '@/hooks/useWorkspace'
import { repository, type FileRef, type Row } from '@/lib/data'
import { fileProblem, titleFromFileName } from '@/lib/files'
import { fileFieldsOf, statusFieldOf, type SectionDef } from '@/lib/schema'

// Record caches are keyed by project, so switching workspaces never shows another project's rows.
const keys = {
  projects: (userId: string | null) => ['projects', userId] as const,
  rows: (projectId: string, sectionKey: string) => ['rows', projectId, sectionKey] as const,
  lookup: (projectId: string, sectionKey: string) => ['lookup', projectId, sectionKey] as const,
}

export type SaveInput = { id: string | null; values: Partial<Row> }

// The signed-in user's projects (memberships); idle until there is a user.
export function useProjects(userId: string | null) {
  return useQuery({ queryKey: keys.projects(userId), queryFn: () => repository.listProjects(), enabled: userId !== null })
}

export function useRows(sectionKey: string) {
  const { id: projectId } = useCurrentProject()
  return useQuery({ queryKey: keys.rows(projectId, sectionKey), queryFn: () => repository.list(projectId, sectionKey) })
}

// Rows for several sections at once (dashboard, backlinks); `isPending` is true until all have loaded.
export function useManyRows(sectionKeys: readonly string[]) {
  const { id: projectId } = useCurrentProject()
  return useQueries({
    queries: sectionKeys.map((key) => ({ queryKey: keys.rows(projectId, key), queryFn: () => repository.list(projectId, key) })),
    combine: (results) => ({
      data: Object.fromEntries(sectionKeys.map((key, i) => [key, results[i].data ?? []])) as Record<string, Row[]>,
      isPending: results.some((r) => r.isPending),
      error: results.find((r) => r.error)?.error ?? null,
      refetch: () => results.forEach((r) => void r.refetch()),
    }),
  })
}

export function useLookup(sectionKey: string) {
  const { id: projectId } = useCurrentProject()
  return useQuery({ queryKey: keys.lookup(projectId, sectionKey), queryFn: () => repository.lookup(projectId, sectionKey) })
}

// Create or partially update a record; existing rows update optimistically and roll back on error.
export function useSaveRow(sectionKey: string) {
  const qc = useQueryClient()
  const { id: projectId } = useCurrentProject()
  const rowsKey = keys.rows(projectId, sectionKey)
  return useMutation({
    mutationFn: ({ id, values }: SaveInput) => repository.save(projectId, sectionKey, id, values),
    onMutate: async ({ id, values }) => {
      if (!id) return { previous: undefined }
      await qc.cancelQueries({ queryKey: rowsKey })
      const previous = qc.getQueryData<Row[]>(rowsKey)
      qc.setQueryData<Row[]>(rowsKey, (rows) => rows?.map((r) => (r.id === id ? { ...r, ...values } : r)))
      return { previous }
    },
    onError: (_error, _input, context) => {
      if (context?.previous) qc.setQueryData(rowsKey, context.previous)
    },
    // Put the saved row (with fresh formulas) in the cache right away so a new record can open immediately.
    onSuccess: (saved) => {
      qc.setQueryData<Row[]>(rowsKey, (rows = []) =>
        rows.some((r) => r.id === saved.id) ? rows.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...rows],
      )
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: rowsKey }),
        qc.invalidateQueries({ queryKey: keys.lookup(projectId, sectionKey) }),
      ]),
  })
}

// Deleting can clear references in other sections, so everything is refetched.
export function useDeleteRow(sectionKey: string) {
  const qc = useQueryClient()
  const { id: projectId } = useCurrentProject()
  return useMutation({
    mutationFn: (id: string) => repository.remove(projectId, sectionKey, id),
    // Not awaited: the caller closes the sheet first, then lists refetch in the background.
    onSettled: () => void qc.invalidateQueries(),
  })
}

// Signed URLs last an hour; reuse each one for 45 minutes so thumbnails keep their browser cache between renders.
const URL_REUSE_MS = 45 * 60 * 1000
const signedUrls = new Map<string, { url: string; at: number }>()

// Display URLs for files in the current project, keyed by path; only paths without a fresh URL hit the backend.
export function useFileUrls(paths: readonly string[]) {
  const { id: projectId } = useCurrentProject()
  const unique = [...new Set(paths)].sort()
  return useQuery({
    queryKey: ['file-urls', projectId, unique],
    enabled: unique.length > 0,
    staleTime: URL_REUSE_MS,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const now = Date.now()
      const cached = (p: string) => signedUrls.get(`${projectId}:${p}`)
      const missing = unique.filter((p) => !cached(p) || now - (cached(p)?.at ?? 0) > URL_REUSE_MS)
      const fresh = missing.length ? await repository.fileUrls(projectId, missing) : {}
      for (const [p, url] of Object.entries(fresh)) signedUrls.set(`${projectId}:${p}`, { url, at: now })
      return Object.fromEntries(unique.flatMap((p) => (cached(p) ? [[p, cached(p)?.url as string]] : [])))
    },
  })
}

// Uploads one file into the current project's storage; the caller puts the returned FileRef on a record.
export function useUploadFile() {
  const { id: projectId } = useCurrentProject()
  return useMutation({ mutationFn: (file: File) => repository.uploadFile(projectId, file) })
}

// Plain async function (not a mutation) so it can run from effect cleanups after unmount.
export function useRemoveFiles() {
  const { id: projectId } = useCurrentProject()
  return useCallback((paths: string[]) => repository.removeFiles(projectId, paths), [projectId])
}

export function useDownloadUrl() {
  const { id: projectId } = useCurrentProject()
  return useMutation({ mutationFn: (file: FileRef) => repository.downloadUrl(projectId, file) })
}

// One record per file in a gallery section: upload, then create; the upload is deleted if the record can't be saved.
export function useCreateFromFile(section: SectionDef) {
  const qc = useQueryClient()
  const { id: projectId } = useCurrentProject()
  const field = fileFieldsOf(section).find((f) => f.name === section.gallery?.field)
  return useMutation({
    mutationFn: async (file: File) => {
      if (!field) throw new Error(`${section.plural} has no gallery file field`)
      const problem = fileProblem(field, file)
      if (problem) throw new Error(problem)
      const ref = await repository.uploadFile(projectId, file)
      const status = statusFieldOf(section)
      const values: Partial<Row> = {
        title: titleFromFileName(file.name),
        ...(status && { [status.name]: status.options[0] }),
        ...section.gallery?.defaults?.(ref),
        [field.name]: ref,
      }
      try {
        return await repository.save(projectId, section.key, null, values)
      } catch (error) {
        await repository.removeFiles(projectId, [ref.path]).catch(() => undefined)
        throw error
      }
    },
    onSuccess: (saved) => qc.setQueryData<Row[]>(keys.rows(projectId, section.key), (rows = []) => [saved, ...rows]),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.rows(projectId, section.key) }),
        qc.invalidateQueries({ queryKey: keys.lookup(projectId, section.key) }),
      ]),
  })
}

export const canResetDemoData = typeof repository.resetDemoData === 'function'

// Restores seed data in every project (mock backend only) and refetches everything.
export function useResetDemoData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      await repository.resetDemoData?.()
    },
    onSuccess: () => qc.resetQueries(),
  })
}
