// Shows the current project and switches between the user's projects; switching lands on that project's dashboard.
import { ChevronsUpDown } from 'lucide-react'
import { useNavigate } from 'react-router'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useWorkspace } from '@/hooks/useWorkspace'
import { initials } from '@/lib/format'
import { cn } from '@/lib/utils'

const frame = 'flex w-full items-center gap-2.5 rounded-md border border-sidebar-border px-2.5 py-2 text-left'

function ProjectLabel({ name }: { name: string }) {
  return (
    <>
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground">
        {initials(name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-sidebar-foreground/60">Workspace</span>
        <span className="block text-sm font-medium wrap-break-word">{name}</span>
      </span>
    </>
  )
}

export function WorkspaceSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const { projects, current, setCurrent } = useWorkspace()
  const navigate = useNavigate()
  if (!current) return null

  // A single project needs no menu, only the label.
  if (projects.length < 2) {
    return (
      <div className={frame}>
        <ProjectLabel name={current.name} />
      </div>
    )
  }

  // Record pages belong to the old project, so switching always goes to the new project's dashboard.
  const handleSelect = (slug: string) => {
    if (slug === current.slug) return
    setCurrent(slug)
    navigate('/')
    onNavigate?.()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          frame,
          'hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none data-[state=open]:bg-sidebar-accent',
        )}
      >
        <ProjectLabel name={current.name} />
        <ChevronsUpDown className="size-4 shrink-0 text-sidebar-foreground/50" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
        <DropdownMenuLabel>Switch workspace</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current.slug} onValueChange={handleSelect}>
          {projects.map((project) => (
            <DropdownMenuRadioItem key={project.id} value={project.slug}>
              {project.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
