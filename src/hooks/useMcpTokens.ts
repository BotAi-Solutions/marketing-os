// React Query hooks for the signed-in user's MCP tokens: list, create (secret returned once) and revoke.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/hooks/useAuth'
import { auth } from '@/lib/auth'

// Keyed by user, so another account signing in on this browser never sees these tokens.
const tokensKey = (userId: string | null) => ['mcp-tokens', userId] as const

function useTokensKey() {
  const { session } = useAuth()
  return tokensKey(session?.user.id ?? null)
}

export function useMcpTokens() {
  const key = useTokensKey()
  return useQuery({ queryKey: key, queryFn: () => auth.listMcpTokens(), enabled: key[1] !== null })
}

export function useCreateMcpToken() {
  const qc = useQueryClient()
  const key = useTokensKey()
  return useMutation({
    mutationFn: ({ name, days }: { name: string; days: number }) => auth.createMcpToken(name, days),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
}

export function useRevokeMcpToken() {
  const qc = useQueryClient()
  const key = useTokensKey()
  return useMutation({
    mutationFn: (id: string) => auth.revokeMcpToken(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
}
