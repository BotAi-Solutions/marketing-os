// Centered card frame shared by the sign-in, set-password and access-pending screens.
import type { ReactNode } from 'react'
import { BrandMark } from '@/components/layout/BrandMark'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type AuthLayoutProps = { title: string; description: ReactNode; children: ReactNode }

export function AuthLayout({ title, description, children }: AuthLayoutProps) {
  return (
    <main className="relative flex min-h-svh items-center justify-center bg-background bg-glow px-4">
      <ThemeToggle className="absolute top-4 right-4" />
      <Card className="w-full max-w-sm shadow-xl shadow-primary/5">
        <CardHeader className="space-y-3">
          <BrandMark />
          <div className="space-y-1">
            <CardTitle className="font-heading text-xl tracking-tight">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </CardHeader>
        {children}
      </Card>
    </main>
  )
}
