// Dialog that creates an MCP token (lifetime, read or write, prospects or not), then shows it once with ready-to-paste connector URL and Claude Code command.
import { LoaderCircle, TriangleAlert } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { CopyField } from '@/components/mcp/CopyField'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useCreateMcpToken } from '@/hooks/useMcpTokens'
import type { McpToken, NewMcpToken } from '@/lib/auth'
import { formatTimestamp } from '@/lib/format'
import { claudeCodeCommand, mcpConnectorUrl } from '@/lib/mcp'

const LIFETIMES = [
  { days: '30', label: '30 days' },
  { days: '90', label: '90 days' },
  { days: '365', label: '1 year' },
]

type Props = { open: boolean; onOpenChange: (open: boolean) => void }

export function CreateMcpTokenDialog({ open, onOpenChange }: Props) {
  const create = useCreateMcpToken()
  const [name, setName] = useState('')
  const [days, setDays] = useState('90')
  const [scope, setScope] = useState<McpToken['scope']>('read')
  const [includeProspects, setIncludeProspects] = useState(false)
  const [created, setCreated] = useState<NewMcpToken | null>(null)

  // Forgets the form and the secret whenever the dialog closes, so the token is never shown twice.
  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setName('')
      setDays('90')
      setScope('read')
      setIncludeProspects(false)
      setCreated(null)
      create.reset()
    }
    onOpenChange(next)
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    create.mutate({ name, days: Number(days), scope, includeProspects }, { onSuccess: setCreated })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        // While the token is on screen, only Done or the close button dismisses it, so a stray click cannot lose it.
        onInteractOutside={(e) => created && e.preventDefault()}
      >
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Copy your token now</DialogTitle>
              <DialogDescription>
                “{created.name}” {created.scope === 'write' ? 'can read and change' : 'can read'} your projects{created.includeProspects ? ', prospects included,' : ''} until{' '}
                {formatTimestamp(created.expiresAt)}. This is the only time it is shown: paste it into the app that will use it.
              </DialogDescription>
            </DialogHeader>
            <div className="min-w-0 space-y-4">
              <CopyField id="mcp-token" label="Token" value={created.secret} hint="For apps that take a bearer token: send it as Authorization: Bearer <token>." />
              <CopyField
                id="mcp-connector-url"
                label="Connector URL"
                value={mcpConnectorUrl(created.secret)}
                hint="For ChatGPT, claude.ai and other apps that only take a URL. Choose no authentication."
              />
              <CopyField id="mcp-claude-code" label="Claude Code command" value={claudeCodeCommand(created.secret)} />
              <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                Anyone with the token or the connector URL can {created.scope === 'write' ? 'read and change' : 'read'} your projects as you. Don't share them; revoke the token if one leaks.
              </p>
            </div>
            <DialogFooter>
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Create MCP token</DialogTitle>
              <DialogDescription>The token lets one AI app use your projects as you, with the access you choose here.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-token-name">Name</Label>
              <Input id="mcp-token-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ChatGPT" maxLength={60} autoComplete="off" autoFocus />
              <p className="text-xs text-muted-foreground">Name it after the app that will use it, so you know what to revoke.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-token-lifetime">Expires after</Label>
              <Select value={days} onValueChange={setDays}>
                <SelectTrigger id="mcp-token-lifetime" className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {LIFETIMES.map((l) => (
                    <SelectItem key={l.days} value={l.days}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-token-access">Access</Label>
              <Select value={scope} onValueChange={(v) => setScope(v as McpToken['scope'])}>
                <SelectTrigger id="mcp-token-access" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="read">Read only</SelectItem>
                  <SelectItem value="write">Read and write</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {scope === 'write'
                  ? 'The app can create, edit and delete records and upload files in your projects, as you could in the console.'
                  : 'The app can read your projects and open their files, but not change them.'}
              </p>
            </div>
            <div className="flex items-start gap-2.5">
              <Checkbox id="mcp-token-prospects" className="mt-0.5" checked={includeProspects} onCheckedChange={(c) => setIncludeProspects(c === true)} />
              <div className="space-y-0.5">
                <Label htmlFor="mcp-token-prospects">Include prospects</Label>
                <p className="text-xs text-muted-foreground">Names, emails and LinkedIn profiles in Prospects become visible to the app and its AI provider.</p>
              </div>
            </div>
            {create.error && (
              <p role="alert" className="text-sm text-destructive">
                {create.error.message}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <LoaderCircle className="animate-spin" />}
                Create token
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
