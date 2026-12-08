import { apiClient } from '@/lib/api/client'
import type { UserAccessContext } from '@/types/business'

interface AccessContextEnvelope {
  data: UserAccessContext
}

export const accessContextApi = {
  async getAccessContext(): Promise<UserAccessContext> {
    const response = await apiClient.get<AccessContextEnvelope>('/auth/access-context')
    return response.data.data
  },
}
