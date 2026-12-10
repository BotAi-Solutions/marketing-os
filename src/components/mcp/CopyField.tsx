// Read-only, labelled value with a copy button, for MCP addresses, tokens and setup commands.
import { Copy } from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'

type CopyFieldProps = { id: string; label: string; value: string; hint?: ReactNode }

// Copies text to the clipboard and reports the result.
async function copy(label: string, text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(`${label} copied`)
  } catch {
    toast.error('Could not copy. Select the text and copy manually.')
  }
}

export function CopyField({ id, label, value, hint }: CopyFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <InputGroup>
        <InputGroupInput id={id} readOnly value={value} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy(label, value)}>
            <Copy />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
