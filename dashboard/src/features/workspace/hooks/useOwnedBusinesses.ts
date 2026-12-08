import { useQuery } from '@tanstack/react-query'
import { businessApi } from '@/features/workspace/api/businessApi'
import { useAuth } from '@/features/auth/hooks/useAuth'

export const ownedBusinessesQueryKey = ['workspace', 'owned-businesses'] as const

export function useOwnedBusinesses() {
  const { isAuthenticated, user } = useAuth()

  return useQuery({
    queryKey: [...ownedBusinessesQueryKey, user?.id ?? 'anonymous'],
    queryFn: () => businessApi.listOwnedBusinesses({ page: 1, limit: 20 }),
    enabled: isAuthenticated && Boolean(user?.id),
  })
}
