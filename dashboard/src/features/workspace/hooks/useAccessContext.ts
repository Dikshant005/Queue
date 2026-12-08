import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'

export const accessContextQueryKey = ['workspace', 'access-context'] as const

export function useAccessContext() {
  const { isAuthenticated, user } = useAuth()

  return useQuery({
    queryKey: workspaceKeys.accessContext(user?.id),
    queryFn: () => accessContextApi.getAccessContext(),
    enabled: isAuthenticated && Boolean(user?.id),
  })
}
