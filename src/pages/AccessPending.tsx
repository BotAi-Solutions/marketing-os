// Shown to signed-in users an admin hasn't approved yet, instead of an app full of empty lists.
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { useAuth } from '@/hooks/useAuth'

export function AccessPending() {
  const { session, refresh, signOut } = useAuth()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // Refreshes the token so a newly granted approval takes effect without signing out.
  const handleCheck = async () => {
    setChecking(true)
    setMessage(null)
    try {
      const next = await refresh()
      if (!next?.user.approved) setMessage('Still waiting. Ask an admin to approve your account, then check again.')
    } catch (e) {
      setMessage((e as Error).message)
    }
    setChecking(false)
  }

  const handleSignOut = async () => {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <AuthLayout
      title="Waiting for access"
      description={
        <>
          You're signed in as <span className="font-medium break-all text-foreground">{session?.user.email}</span>, but this
          account hasn't been approved for the workspace yet.
        </>
      }
    >
      <CardContent className="py-4">
        <p role="status" className="text-sm text-muted-foreground">
          {message ?? 'Ask an admin to approve your account, then check again.'}
        </p>
      </CardContent>
      <CardFooter className="flex-col gap-2">
        <Button className="w-full" disabled={checking} onClick={() => void handleCheck()}>
          {checking && <LoaderCircle className="animate-spin" />}
          Check again
        </Button>
        <Button variant="ghost" className="w-full" onClick={() => void handleSignOut()}>
          Sign out
        </Button>
      </CardFooter>
    </AuthLayout>
  )
}
