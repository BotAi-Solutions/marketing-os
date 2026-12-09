// Shown to signed-in users who aren't a member of any project yet, instead of an app full of empty lists.
import { LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { useAuth } from '@/hooks/useAuth'
import { useWorkspace } from '@/hooks/useWorkspace'

export function AccessPending() {
  const { session, signOut } = useAuth()
  const { error, refetch } = useWorkspace()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // Re-reads memberships; once one exists the guard lets the user in, with no sign-out needed.
  const handleCheck = async () => {
    setChecking(true)
    setMessage(null)
    try {
      const projects = await refetch()
      if (!projects.length) setMessage('Still waiting. Ask an admin to add you to a project, then check again.')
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
          account hasn't been added to a project yet.
        </>
      }
    >
      <CardContent className="py-4">
        <p role="status" className="text-sm text-muted-foreground">
          {message ?? error?.message ?? 'Ask an admin to add you to a project, then check again.'}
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
