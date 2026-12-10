// One list page for all sections: header, search/filter toolbar, and table, board or gallery view; records open as full pages.
import { Columns3, LayoutGrid, Plus, Search, TableProperties } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { DataTable } from '@/components/data/DataTable'
import { FileGallery } from '@/components/data/FileGallery'
import { KanbanBoard } from '@/components/data/KanbanBoard'
import { UploadButton, UploadDropZone } from '@/components/data/UploadControls'
import { PageHeader } from '@/components/shared/PageHeader'
import { SectionIcon } from '@/components/shared/SectionIcon'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/shared/States'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useGalleryUpload } from '@/hooks/useGalleryUpload'
import { usePersistentState } from '@/hooks/usePersistentState'
import { useRows, useSaveRow } from '@/hooks/useRecords'
import { getSection, statusFieldOf, type SectionDef } from '@/lib/schema'
import { NotFound } from '@/pages/NotFound'

const ALL = '__all__'
const VIEWS = ['gallery', 'table', 'board'] as const
type View = (typeof VIEWS)[number]

// Route entry: resolves the registry entry and remounts the page when the section changes.
export function SectionRoute() {
  const { sectionKey = '' } = useParams()
  const section = getSection(sectionKey)
  if (!section) return <NotFound />
  return <SectionPage key={section.key} section={section} />
}

function SectionPage({ section }: { section: SectionDef }) {
  const { data: rows, isPending, error, refetch } = useRows(section.key)
  const save = useSaveRow(section.key)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const gallery = useGalleryUpload(section)
  const [view, setView] = usePersistentState<View>(`botai-console:view:${section.key}`, section.gallery ? 'gallery' : 'table', VIEWS)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState(ALL)

  const status = statusFieldOf(section)
  const views = VIEWS.filter((v) => v === 'table' || (v === 'board' ? section.board && status : gallery.enabled))
  const activeView = views.includes(view) ? view : views[0]
  const filterByStatus = Boolean(status) && activeView !== 'board'
  // Old drawer links (?record=<id>) redirect to the record page.
  const legacyRecord = params.get('record')

  const query = search.trim().toLowerCase()
  const filtered = (rows ?? []).filter(
    (row) =>
      (!query || row.title.toLowerCase().includes(query)) &&
      (!filterByStatus || !status || statusFilter === ALL || row[status.name] === statusFilter),
  )
  const filtersActive = Boolean(query) || (filterByStatus && statusFilter !== ALL)
  const onFiles = (files: File[]) => void gallery.upload(files)

  const openRecord = (id: string) => navigate(`/${section.key}/${id}`)

  // Board drop: optimistic status change, toast only if it fails.
  const moveRow = (id: string, next: string | null) => {
    if (!status) return
    save.mutate(
      { id, values: { [status.name]: next } },
      { onError: (e) => toast.error(`Couldn’t move card: ${e.message}`) },
    )
  }

  if (legacyRecord) return <Navigate to={`/${section.key}/${legacyRecord}`} replace />

  const newButton = (
    <Button variant={gallery.enabled ? 'outline' : 'default'} onClick={() => openRecord('new')}>
      <Plus />
      New {section.singular}
    </Button>
  )
  const actions = gallery.enabled ? (
    <>
      {newButton}
      <UploadButton accept={gallery.accept} onFiles={onFiles} />
    </>
  ) : (
    newButton
  )

  const content = isPending ? (
    <TableSkeleton />
  ) : error ? (
    <ErrorState message={error.message} onRetry={() => void refetch()} />
  ) : rows.length === 0 && gallery.pending.length === 0 ? (
    <EmptyState
      icon={<SectionIcon name={section.icon} className="size-5" />}
      title={`No ${section.plural} yet`}
      description={gallery.enabled ? `Drop files here or upload them. ${section.description}` : section.description}
      action={
        gallery.enabled ? (
          <div className="flex flex-wrap justify-center gap-2">
            <UploadButton accept={gallery.accept} onFiles={onFiles} label="Upload files" />
            <Button variant="outline" onClick={() => openRecord('new')}>
              <Plus />
              Add without a file
            </Button>
          </div>
        ) : (
          <Button onClick={() => openRecord('new')}>
            <Plus />
            Create the first one
          </Button>
        )
      }
    />
  ) : filtered.length === 0 && filtersActive ? (
    <EmptyState
      icon={<Search className="size-5" />}
      title="No matches"
      description="Try a different search or status."
      action={
        <Button
          variant="outline"
          onClick={() => {
            setSearch('')
            setStatusFilter(ALL)
          }}
        >
          Clear filters
        </Button>
      }
    />
  ) : activeView === 'gallery' ? (
    <FileGallery section={section} rows={filtered} pending={gallery.pending} onOpen={openRecord} />
  ) : activeView === 'board' ? (
    <KanbanBoard section={section} rows={filtered} onOpen={openRecord} onMove={moveRow} />
  ) : (
    <DataTable section={section} rows={filtered} onOpen={openRecord} />
  )

  return (
    <div className="space-y-6 px-4 py-6 sm:px-6 lg:py-8">
      <PageHeader
        title={section.plural}
        description={section.description}
        icon={<SectionIcon name={section.icon} />}
        actions={actions}
      />

      {rows && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${section.plural}…`}
              aria-label={`Search ${section.plural} by ${section.titleLabel}`}
              className="bg-card pl-8"
            />
          </div>
          {status && filterByStatus && (
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-44 bg-card" aria-label={`Filter by ${status.label.toLowerCase()}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={ALL}>All statuses</SelectItem>
                {status.options.map((o) => (
                  <SelectItem key={o} value={o}>
                    {o}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <span className="text-sm text-muted-foreground tabular-nums">
            {filtered.length} of {rows.length}
          </span>
          {views.length > 1 && (
            <ToggleGroup
              type="single"
              variant="outline"
              value={activeView}
              onValueChange={(v) => v && setView(v as View)}
              className="ml-auto"
              aria-label="View"
            >
              {views.includes('gallery') && (
                <ToggleGroupItem value="gallery" aria-label="Gallery view">
                  <LayoutGrid />
                  <span className="hidden sm:inline">Gallery</span>
                </ToggleGroupItem>
              )}
              <ToggleGroupItem value="table" aria-label="Table view">
                <TableProperties />
                <span className="hidden sm:inline">Table</span>
              </ToggleGroupItem>
              {views.includes('board') && (
                <ToggleGroupItem value="board" aria-label="Board view">
                  <Columns3 />
                  <span className="hidden sm:inline">Board</span>
                </ToggleGroupItem>
              )}
            </ToggleGroup>
          )}
        </div>
      )}

      {gallery.enabled ? (
        <UploadDropZone onFiles={onFiles} label={`Drop files to add them to ${section.plural}`} className="min-h-40">
          {content}
        </UploadDropZone>
      ) : (
        content
      )}
    </div>
  )
}
