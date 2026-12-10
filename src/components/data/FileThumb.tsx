// Visual for one stored file: the image itself, a PDF tile, or a placeholder while its URL loads or when it is unavailable.
import { FileText, ImageOff, Image as ImageIcon } from 'lucide-react'
import { isImage, isPdf } from '@/lib/files'
import type { FileRef } from '@/lib/schema'
import { cn } from '@/lib/utils'

type Props = { file: FileRef; url?: string; fit?: 'cover' | 'contain'; className?: string }

export function FileThumb({ file, url, fit = 'cover', className }: Props) {
  if (isImage(file) && url) {
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        className={cn('size-full', fit === 'cover' ? 'object-cover' : 'object-contain', className)}
      />
    )
  }
  const Icon = isPdf(file) ? FileText : url === undefined ? ImageIcon : ImageOff
  return (
    <div className={cn('flex size-full flex-col items-center justify-center gap-1 bg-muted text-muted-foreground', className)}>
      <Icon className="size-7" aria-hidden />
      <span className="text-[0.7rem] font-medium tracking-wide uppercase">{isPdf(file) ? 'PDF' : isImage(file) ? 'Image' : 'File'}</span>
    </div>
  )
}
