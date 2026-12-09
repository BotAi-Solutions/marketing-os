// React Query hooks: the only way UI code reads or writes records, always within the current project.
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCurrentProject } from '@/hooks/useWorkspace'
import { repository, type Row } from '@/lib/data'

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
