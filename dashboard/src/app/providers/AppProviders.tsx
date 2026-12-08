import type { ReactNode } from 'react'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { ToastProvider } from '@/components/common/Toast'
import { AuthProvider } from '@/features/auth/context/AuthContext'
import { WorkspaceProvider } from '@/features/workspace/context/WorkspaceContext'
import { queryClient as defaultQueryClient } from '@/lib/query/queryClient'

export interface AppProvidersProps {
  children: ReactNode
  client?: QueryClient
}

export function AppProviders({
  children,
  client = defaultQueryClient,
}: AppProvidersProps) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AuthProvider>
          <WorkspaceProvider>{children}</WorkspaceProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  )
}
