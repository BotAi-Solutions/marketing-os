// Sign-in page with a forgot-password mode; redirects back to where the user was headed.
import { LoaderCircle, MailCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from '@/components/layout/AuthLayout'
import { FullPageSpinner } from '@/components/shared/FullPageSpinner'
import { Button } from '@/components/ui/button'
import { CardContent, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'

type Mode = 'signIn' | 'reset' | 'sent'

const COPY: Record<Mode, { title: string; description: string }> = {
  signIn: { title: 'Sign in', description: 'Use the email your team invited.' },
  reset: { title: 'Reset your password', description: "Enter your email and we'll send you a link to choose a new password." },
  sent: { title: 'Check your email', description: 'If an account exists for that address, a reset link is on its way.' },
}

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

export function Login() {
  const { session, loading, signIn, sendPasswordReset, linkError } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const [mode, setMode] = useState<Mode>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  // An expired or used invite/reset link is reported here until the user tries again.
  const [error, setError] = useState<string | null>(() => {
    const message = linkError()
    return message ? `${message}. Use "Forgot password?" to get a new one.` : null
  })
  const [submitting, setSubmitting] = useState(false)

  if (loading) return <FullPageSpinner />
  if (session && !submitting) return <Navigate to={from} replace />

  // Switches between sign-in and reset forms, keeping the typed email.
  const switchMode = (next: Mode) => {
    setMode(next)
    setError(null)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    if (!looksLikeEmail(email)) return setError('Enter a valid email address.')
    if (mode === 'signIn' && !password) return setError('Enter your password.')
    setSubmitting(true)
    try {
      if (mode === 'signIn') {
        await signIn(email, password)
        navigate(from, { replace: true })
        return
      }
      await sendPasswordReset(email)
      setMode('sent')
    } catch (e) {
      setError((e as Error).message)
    }
    setSubmitting(false)
  }

  const { title, description } = COPY[mode]

  if (mode === 'sent') {
    return (
      <AuthLayout title={title} description={description}>
        <CardContent className="flex items-center gap-3 py-4 text-sm text-muted-foreground">
          <MailCheck className="size-5 shrink-0 text-primary" aria-hidden />
          <span className="break-all">{email.trim()}</span>
        </CardContent>
        <CardFooter>
          <Button variant="outline" className="w-full" onClick={() => switchMode('signIn')}>
            Back to sign in
          </Button>
        </CardFooter>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title={title} description={description}>
      <form onSubmit={handleSubmit} noValidate>
        <CardContent className="space-y-4 py-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          {mode === 'signIn' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <Button type="button" variant="link" className="h-auto p-0 text-xs" onClick={() => switchMode('reset')}>
                  Forgot password?
                </Button>
              </div>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </CardContent>
        <CardFooter className="flex-col gap-2">
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting && <LoaderCircle className="animate-spin" />}
            {mode === 'signIn' ? 'Sign in' : 'Send reset link'}
          </Button>
          {mode === 'reset' && (
            <Button type="button" variant="ghost" className="w-full" onClick={() => switchMode('signIn')}>
              Back to sign in
            </Button>
          )}
        </CardFooter>
      </form>
    </AuthLayout>
  )
}
