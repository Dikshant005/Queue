import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'

export const ownedBusinessesQueryKey = ['workspace', 'owned-businesses'] as const

export function useOwnedBusinesses(hasOwnedBusinesses = true) {
  const { isAuthenticated, user } = useAuth()

  return useQuery({
    queryKey: workspaceKeys.ownedBusinesses(user?.id),
    queryFn: () => businessApi.listOwnedBusinesses({ page: 1, limit: 50 }),
    enabled: isAuthenticated && Boolean(user?.id) && hasOwnedBusinesses,
  })
}
