import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { accessContextApi } from '@/features/workspace/api/accessContextApi'

export const accessContextQueryKey = ['workspace', 'access-context'] as const

export function useAccessContext() {
  const { isAuthenticated, user } = useAuth()

  return useQuery({
    queryKey: [...accessContextQueryKey, user?.id ?? 'anonymous'],
    queryFn: () => accessContextApi.getAccessContext(),
    enabled: isAuthenticated && Boolean(user?.id),
  })
}
