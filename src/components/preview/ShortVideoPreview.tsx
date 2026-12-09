// Vertical 9:16 preview of a Reel / Short: on-screen hook, action rail, caption and CTA, plus the script with a spoken-length check.
import { Bookmark, Heart, MessageCircle, Play, Send } from 'lucide-react'
import { list, num, str, type PreviewProps } from '@/components/preview/values'
import { formatCompact, formatDate, isoDay } from '@/lib/format'

// Conversational Hindi/English runs at roughly 2.5 words a second.
const WORDS_PER_SECOND = 2.5

const spokenSeconds = (script: string) => {
  const words = script.trim() ? script.trim().split(/\s+/).length : 0
  return Math.round(words / WORDS_PER_SECOND)
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

function RailItem({ icon: Icon, value, label }: { icon: typeof Heart; value: number | null; label: string }) {
  return (
    <span className="flex flex-col items-center gap-0.5 text-[11px] font-medium" aria-label={`${label}: ${value ?? 0}`}>
      <Icon className="size-6" aria-hidden />
      {value ? formatCompact(value) : label}
    </span>
  )
}

export function ShortVideoPreview({ row }: PreviewProps) {
  const hook = str(row, 'hook_first_seconds')
  const script = str(row, 'script')
  const caption = str(row, 'caption')
  const cta = str(row, 'cta')
  const duration = num(row, 'duration_seconds')
  const spoken = spokenSeconds(script)
  const platforms = list(row, 'platforms')
  const date = str(row, 'publish_date')
  const when = !date ? 'Draft' : date > isoDay() ? `Scheduled · ${formatDate(date)}` : formatDate(date)
  const tags = [str(row, 'language'), str(row, 'variant') && `Variant ${str(row, 'variant')}`, str(row, 'format')].filter(Boolean)

  return (
    <div className="mx-auto flex w-full max-w-[320px] flex-col gap-4">
      <article className="relative aspect-[9/16] w-full overflow-hidden rounded-[2rem] border-4 border-foreground/80 bg-foreground text-background shadow-lg">
        <header className="absolute inset-x-0 top-0 flex items-center gap-1.5 p-4 text-[11px] font-medium">
          {(platforms.length ? platforms : ['Reels / Shorts']).map((p) => (
            <span key={p} className="rounded-full bg-background/15 px-2 py-0.5">
              {p}
            </span>
          ))}
          {duration ? <span className="ml-auto tabular-nums">{clock(duration)}</span> : null}
        </header>

        <div className="absolute inset-x-0 top-1/4 flex flex-col items-center gap-3 px-8 text-center">
          {hook ? (
            <p className="font-heading text-xl leading-snug font-semibold tracking-tight wrap-break-word">{hook}</p>
          ) : (
            <p className="text-sm text-background/70">The first 3 seconds decide whether anyone keeps watching. Write the hook.</p>
          )}
          <Play className="mt-2 size-10 text-background/40" aria-hidden />
        </div>

        <div className="absolute right-3 bottom-28 flex flex-col items-center gap-4">
          <RailItem icon={Heart} value={num(row, 'likes')} label="Like" />
          <RailItem icon={MessageCircle} value={num(row, 'comments')} label="Comment" />
          <RailItem icon={Send} value={num(row, 'shares')} label="Share" />
          <RailItem icon={Bookmark} value={num(row, 'saves')} label="Save" />
        </div>

        <footer className="absolute inset-x-0 bottom-0 space-y-2 p-4 pr-16 text-xs">
          <p className="font-semibold">{str(row, 'creator') || 'Your channel'}</p>
          {caption && <p className="line-clamp-3 whitespace-pre-line text-background/85">{caption}</p>}
          {cta && <p className="inline-block rounded-md bg-background px-2 py-1 font-semibold text-foreground">{cta}</p>}
          <p className="text-[11px] text-background/60">
            {when}
            {num(row, 'views') ? ` · ${formatCompact(num(row, 'views') ?? 0)} views` : ''}
          </p>
        </footer>
      </article>

      {tags.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5">
          {tags.map((t) => (
            <span key={t} className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
              {t}
            </span>
          ))}
        </div>
      )}

      <section aria-label="Script" className="space-y-2 rounded-xl border bg-card p-4 text-card-foreground">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">Script</h3>
          {script && (
            <span className={duration && spoken > duration ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
              ≈ {spoken}s spoken{duration ? ` / ${duration}s planned` : ''}
            </span>
          )}
        </div>
        <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
          {script || 'No script yet. Aim for one idea, said in under 30 seconds.'}
        </p>
      </section>
    </div>
  )
}
