// The user's MCP tokens with access, last use and expiry, each revocable after a confirmation.
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useRevokeMcpToken } from '@/hooks/useMcpTokens'
import type { McpToken } from '@/lib/auth'
import { formatTimestamp } from '@/lib/format'

export function McpTokenTable({ tokens }: { tokens: McpToken[] }) {
  const revoke = useRevokeMcpToken()
  const [toRevoke, setToRevoke] = useState<McpToken | null>(null)
  // Read once per mount: enough to mark tokens that have already expired.
  const [now] = useState(() => Date.now())

  // Revokes the chosen token and reports the outcome.
  const handleRevoke = (token: McpToken) =>
    revoke.mutate(token.id, {
      onSuccess: () => toast.success(`“${token.name}” revoked`),
      onError: (e) => toast.error(`Could not revoke: ${e.message}`),
    })

  return (
    <>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Token</TableHead>
              <TableHead>Access</TableHead>
              <TableHead>Last used</TableHead>
              <TableHead>Expires</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tokens.map((token) => {
              const expired = Date.parse(token.expiresAt) <= now
              return (
                <TableRow key={token.id}>
                  <TableCell>
                    <div className="font-medium">{token.name}</div>
                    <div className="text-xs text-muted-foreground">Created {formatTimestamp(token.createdAt)}</div>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{token.prefix}…</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={token.scope === 'write' ? 'secondary' : 'outline'}>{token.scope === 'write' ? 'Read & write' : 'Read only'}</Badge>
                      {token.includeProspects && <Badge variant="outline">Prospects</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground tabular-nums">{token.lastUsedAt ? formatTimestamp(token.lastUsedAt, true) : 'Never'}</TableCell>
                  <TableCell className="text-sm tabular-nums">
                    {expired ? <Badge variant="destructive">Expired</Badge> : <span className="text-muted-foreground">{formatTimestamp(token.expiresAt)}</span>}
                  </TableCell>
                  <TableCell>
                    <Button variant="ghost" size="icon-sm" aria-label={`Revoke ${token.name}`} onClick={() => setToRevoke(token)}>
                      <Trash2 />
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <AlertDialog open={toRevoke !== null} onOpenChange={(open) => !open && setToRevoke(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke “{toRevoke?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>Apps using this token lose access within a minute. This can't be undone; create a new token to reconnect.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => toRevoke && handleRevoke(toRevoke)}>
              Revoke
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
