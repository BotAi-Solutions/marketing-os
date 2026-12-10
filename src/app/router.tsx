// Route table: public login and set-password, then auth-guarded shell with dashboard, MCP access, generic section list and record pages.
import { createBrowserRouter } from 'react-router'
import { RequireAuth } from '@/app/RequireAuth'
import { AppShell } from '@/components/layout/AppShell'
import { FullPageSpinner } from '@/components/shared/FullPageSpinner'
import { RouteError } from '@/components/shared/RouteError'

export const router = createBrowserRouter([
  {
    path: '/login',
    hydrateFallbackElement: <FullPageSpinner />,
    errorElement: <RouteError />,
    lazy: () => import('@/pages/Login').then((m) => ({ Component: m.Login })),
  },
  {
    path: '/set-password',
    hydrateFallbackElement: <FullPageSpinner />,
    errorElement: <RouteError />,
    lazy: () => import('@/pages/SetPassword').then((m) => ({ Component: m.SetPassword })),
  },
  {
    element: <RequireAuth />,
    hydrateFallbackElement: <FullPageSpinner />,
    errorElement: <RouteError />,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            // Page errors render inside the shell so the sidebar stays usable.
            errorElement: <RouteError />,
            children: [
              { index: true, lazy: () => import('@/pages/Dashboard').then((m) => ({ Component: m.Dashboard })) },
              { path: 'settings/mcp', lazy: () => import('@/pages/McpAccess').then((m) => ({ Component: m.McpAccess })) },
              { path: ':sectionKey', lazy: () => import('@/pages/SectionPage').then((m) => ({ Component: m.SectionRoute })) },
              {
                path: ':sectionKey/:recordId',
                lazy: () => import('@/pages/RecordPage').then((m) => ({ Component: m.RecordRoute })),
              },
              { path: '*', lazy: () => import('@/pages/NotFound').then((m) => ({ Component: m.NotFound })) },
            ],
          },
        ],
      },
    ],
  },
])
