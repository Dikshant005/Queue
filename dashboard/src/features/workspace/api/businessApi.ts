import { apiClient } from '@/lib/api/client'
import type {
  AssignBranchServicePayload,
  BusinessCatalogService,
  BusinessCategorySummary,
  BusinessVerificationSummary,
  CreateBranchPayload,
  CreateServicePayload,
  ManagedBranch,
  ManagedBranchService,
  OwnerBusiness,
  OwnerBusinessDetail,
  PaginatedResponse,
  RegisterBusinessPayload,
  UpdateBranchPayload,
  UpdateBranchServicePayload,
  UpdateBranchStatusPayload,
  UpdateBusinessCategoriesPayload,
  UpdateBusinessProfilePayload,
  UpdateBusinessStatusPayload,
  UpdateServicePayload,
} from '@/types/business'

interface DataEnvelope<T> {
  data: T
}

export const businessApi = {
  async listActiveCategories(): Promise<BusinessCategorySummary[]> {
    const response = await apiClient.get<DataEnvelope<BusinessCategorySummary[]>>(
      '/categories',
    )
    return response.data.data
  },

  async listOwnedBusinesses(
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<OwnerBusiness>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<OwnerBusiness>>
    >('/business/businesses', {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async registerBusiness(
    payload: RegisterBusinessPayload,
  ): Promise<OwnerBusiness> {
    const response = await apiClient.post<DataEnvelope<OwnerBusiness>>(
      '/business/businesses',
      payload,
    )
    return response.data.data
  },

  async getOwnedBusinessDetail(
    businessId: string,
  ): Promise<OwnerBusinessDetail> {
    const response = await apiClient.get<DataEnvelope<OwnerBusinessDetail>>(
      `/business/businesses/${businessId}`,
    )
    return response.data.data
  },

  async updateOwnedBusinessProfile(
    businessId: string,
    payload: UpdateBusinessProfilePayload,
  ): Promise<OwnerBusiness> {
    const response = await apiClient.patch<DataEnvelope<OwnerBusiness>>(
      `/business/businesses/${businessId}`,
      payload,
    )
    return response.data.data
  },

  async updateOwnedBusinessCategories(
    businessId: string,
    payload: UpdateBusinessCategoriesPayload,
  ): Promise<OwnerBusiness> {
    const response = await apiClient.put<DataEnvelope<OwnerBusiness>>(
      `/business/businesses/${businessId}/categories`,
      payload,
    )
    return response.data.data
  },

  async updateOwnedBusinessStatus(
    businessId: string,
    payload: UpdateBusinessStatusPayload,
  ): Promise<OwnerBusiness> {
    const response = await apiClient.patch<DataEnvelope<OwnerBusiness>>(
      `/business/businesses/${businessId}/status`,
      payload,
    )
    return response.data.data
  },

  async getVerificationStatus(
    businessId: string,
  ): Promise<BusinessVerificationSummary> {
    const response = await apiClient.get<
      DataEnvelope<BusinessVerificationSummary>
    >(`/business/businesses/${businessId}/verification`)
    return response.data.data
  },

  async submitForVerification(
    businessId: string,
  ): Promise<BusinessVerificationSummary> {
    const response = await apiClient.post<
      DataEnvelope<BusinessVerificationSummary>
    >(`/business/businesses/${businessId}/verification/submit`)
    return response.data.data
  },

  async listBranches(
    businessId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<ManagedBranch>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<ManagedBranch>>
    >(`/business/businesses/${businessId}/branches`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 50,
      },
    })
    return response.data.data
  },

  async getBranchDetail(
    businessId: string,
    branchId: string,
  ): Promise<ManagedBranch> {
    const response = await apiClient.get<DataEnvelope<ManagedBranch>>(
      `/business/businesses/${businessId}/branches/${branchId}`,
    )
    return response.data.data
  },

  async createBranch(
    businessId: string,
    payload: CreateBranchPayload,
  ): Promise<ManagedBranch> {
    const response = await apiClient.post<DataEnvelope<ManagedBranch>>(
      `/business/businesses/${businessId}/branches`,
      payload,
    )
    return response.data.data
  },

  async updateBranch(
    businessId: string,
    branchId: string,
    payload: UpdateBranchPayload,
  ): Promise<ManagedBranch> {
    const response = await apiClient.patch<DataEnvelope<ManagedBranch>>(
      `/business/businesses/${businessId}/branches/${branchId}`,
      payload,
    )
    return response.data.data
  },

  async updateBranchStatus(
    businessId: string,
    branchId: string,
    payload: UpdateBranchStatusPayload,
  ): Promise<ManagedBranch> {
    const response = await apiClient.patch<DataEnvelope<ManagedBranch>>(
      `/business/businesses/${businessId}/branches/${branchId}/status`,
      payload,
    )
    return response.data.data
  },

  async listCatalogServices(
    businessId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<BusinessCatalogService>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<BusinessCatalogService>>
    >(`/business/businesses/${businessId}/services`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 50,
      },
    })
    return response.data.data
  },

  async createCatalogService(
    businessId: string,
    payload: CreateServicePayload,
  ): Promise<BusinessCatalogService> {
    const response = await apiClient.post<DataEnvelope<BusinessCatalogService>>(
      `/business/businesses/${businessId}/services`,
      payload,
    )
    return response.data.data
  },

  async updateCatalogService(
    businessId: string,
    serviceId: string,
    payload: UpdateServicePayload,
  ): Promise<BusinessCatalogService> {
    const response = await apiClient.patch<DataEnvelope<BusinessCatalogService>>(
      `/business/businesses/${businessId}/services/${serviceId}`,
      payload,
    )
    return response.data.data
  },

  async listBranchServices(
    businessId: string,
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<ManagedBranchService>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<ManagedBranchService>>
    >(`/business/businesses/${businessId}/branches/${branchId}/services`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 50,
      },
    })
    return response.data.data
  },

  async assignBranchService(
    businessId: string,
    branchId: string,
    payload: AssignBranchServicePayload,
  ): Promise<ManagedBranchService> {
    const response = await apiClient.post<DataEnvelope<ManagedBranchService>>(
      `/business/businesses/${businessId}/branches/${branchId}/services`,
      payload,
    )
    return response.data.data
  },

  async updateBranchService(
    businessId: string,
    branchId: string,
    branchServiceId: string,
    payload: UpdateBranchServicePayload,
  ): Promise<ManagedBranchService> {
    const response = await apiClient.patch<DataEnvelope<ManagedBranchService>>(
      `/business/businesses/${businessId}/branches/${branchId}/services/${branchServiceId}`,
      payload,
    )
    return response.data.data
  },
}
