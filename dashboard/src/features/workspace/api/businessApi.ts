import { apiClient } from '@/lib/api/client'
import type { OwnerBusiness, PaginatedResponse } from '@/types/business'

interface ListOwnedBusinessesEnvelope {
  data: PaginatedResponse<OwnerBusiness>
}

export const businessApi = {
  async listOwnedBusinesses(params: { page?: number; limit?: number } = {}): Promise<PaginatedResponse<OwnerBusiness>> {
    const response = await apiClient.get<ListOwnedBusinessesEnvelope>('/business/businesses', {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },
}
