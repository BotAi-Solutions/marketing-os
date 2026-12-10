// MCP access: the server address, how to connect ChatGPT and Claude, and the user's personal tokens (create with read or write access, revoke).
import { KeyRound, Plug, Plus } from 'lucide-react'
import { useState } from 'react'
import { CopyField } from '@/components/mcp/CopyField'
import { CreateMcpTokenDialog } from '@/components/mcp/CreateMcpTokenDialog'
import { McpTokenTable } from '@/components/mcp/McpTokenTable'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/shared/States'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useMcpTokens } from '@/hooks/useMcpTokens'
import { claudeCodeCommand, mcpServerUrl } from '@/lib/mcp'

const CLIENTS = [
  { name: 'ChatGPT and claude.ai', how: 'Add a custom connector with the connector URL shown when you create a token, and choose no authentication.' },
  { name: 'Claude Code', how: 'Run the command shown when you create a token, or the Claude Code command on this page with your token in place of <token>.' },
  { name: 'Claude Desktop, Cursor and others', how: 'Use the server URL with the header Authorization: Bearer <token>.' },
]

export function McpAccess() {
  const tokens = useMcpTokens()
  const [creating, setCreating] = useState(false)

  return (
    <div className="space-y-6 px-4 py-6 sm:px-6 lg:py-8">
      <PageHeader
        title="MCP access"
        icon={<Plug />}
        description="Let ChatGPT, Claude and other AI apps read and update your Marketing OS projects over MCP. They see only what you can see, and change things only with a read-and-write token."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> Create token
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Connect an app</CardTitle>
          <CardDescription>Each app needs its own token. Create one, then paste it where the app asks.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-4">
            <CopyField id="mcp-server-url" label="Server URL" value={mcpServerUrl()} />
            <CopyField id="mcp-claude-code-template" label="Claude Code command" value={claudeCodeCommand()} />
          </div>
          <ul className="space-y-3 text-sm">
            {CLIENTS.map((c) => (
              <li key={c.name}>
                <span className="font-medium">{c.name}</span>
                <p className="text-muted-foreground">{c.how}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <section className="space-y-3">
        <h2 className="font-heading text-lg font-semibold tracking-tight">Your tokens</h2>
        {tokens.isPending ? (
          <TableSkeleton rows={2} />
        ) : tokens.error ? (
          <ErrorState message={tokens.error.message} onRetry={() => void tokens.refetch()} />
        ) : tokens.data.length === 0 ? (
          <EmptyState
            icon={<KeyRound />}
            title="No tokens yet"
            description="Create a token for each AI app you want to connect. You can revoke it at any time."
            action={
              <Button variant="outline" onClick={() => setCreating(true)}>
                <Plus /> Create token
              </Button>
            }
          />
        ) : (
          <McpTokenTable tokens={tokens.data} />
        )}
      </section>

      <CreateMcpTokenDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}
