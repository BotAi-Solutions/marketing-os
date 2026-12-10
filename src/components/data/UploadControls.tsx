// Upload entry points for gallery sections: a button that opens the file picker and a drop zone that accepts files anywhere inside it.
import { Upload } from 'lucide-react'
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

type ButtonProps = { accept: readonly string[]; onFiles: (files: File[]) => void; variant?: 'default' | 'outline'; label?: string }

export function UploadButton({ accept, onFiles, variant = 'default', label = 'Upload' }: ButtonProps) {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={picker}
        type="file"
        multiple
        accept={accept.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <Button variant={variant} onClick={() => picker.current?.click()}>
        <Upload />
        {label}
      </Button>
    </>
  )
}

type ZoneProps = { onFiles: (files: File[]) => void; label: string; className?: string; children: ReactNode }

export function UploadDropZone({ onFiles, label, className, children }: ZoneProps) {
  const [over, setOver] = useState(false)
  return (
    <div
      className={cn('relative', className)}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        onFiles(Array.from(e.dataTransfer.files))
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background/85 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-2 text-sm font-medium text-primary">
            <Upload className="size-6" aria-hidden />
            {label}
          </div>
        </div>
      )}
    </div>
  )
}
