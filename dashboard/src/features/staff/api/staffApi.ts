import { apiClient } from '@/lib/api/client'
import type { PaginatedResponse } from '@/types/business'
import type {
  AddBranchStaffPayload,
  BranchStaffInvitation,
  CreateStaffInvitationPayload,
  CreateStaffInvitationResult,
  ManagedBranchStaff,
  RemoveBranchStaffResult,
  UpdateBranchStaffPayload,
} from '@/types/staff'

interface DataEnvelope<T> {
  data: T
}

interface RawCreateInvitationEnvelope {
  data: {
    invitation: BranchStaffInvitation
    invitationToken?: string
    deliveryStatus: 'NOT_SENT'
  }
}

export const staffApi = {
  async listBranchStaff(
    businessId: string,
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<ManagedBranchStaff>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<ManagedBranchStaff>>
    >(`/business/businesses/${businessId}/branches/${branchId}/staff`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async addBranchStaff(
    businessId: string,
    branchId: string,
    payload: AddBranchStaffPayload,
  ): Promise<ManagedBranchStaff> {
    const response = await apiClient.post<DataEnvelope<ManagedBranchStaff>>(
      `/business/businesses/${businessId}/branches/${branchId}/staff`,
      payload,
    )
    return response.data.data
  },

  async updateBranchStaff(
    businessId: string,
    branchId: string,
    staffId: string,
    payload: UpdateBranchStaffPayload,
  ): Promise<ManagedBranchStaff> {
    const response = await apiClient.patch<DataEnvelope<ManagedBranchStaff>>(
      `/business/businesses/${businessId}/branches/${branchId}/staff/${staffId}`,
      payload,
    )
    return response.data.data
  },

  async removeBranchStaff(
    businessId: string,
    branchId: string,
    staffId: string,
    reason?: string | null,
  ): Promise<RemoveBranchStaffResult> {
    const response = await apiClient.delete<
      DataEnvelope<RemoveBranchStaffResult>
    >(
      `/business/businesses/${businessId}/branches/${branchId}/staff/${staffId}`,
      reason?.trim() ? { data: { reason: reason.trim() } } : undefined,
    )
    return response.data.data
  },

  async listInvitations(
    businessId: string,
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<BranchStaffInvitation>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<BranchStaffInvitation>>
    >(`/business/businesses/${businessId}/branches/${branchId}/invitations`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async createInvitation(
    businessId: string,
    branchId: string,
    payload: CreateStaffInvitationPayload,
  ): Promise<CreateStaffInvitationResult> {
    const response = await apiClient.post<RawCreateInvitationEnvelope>(
      `/business/businesses/${businessId}/branches/${branchId}/invitations`,
      payload,
    )
    // Intentionally discard `invitationToken` so raw tokens are never stored, displayed, or logged.
    return {
      invitation: response.data.data.invitation,
      deliveryStatus: response.data.data.deliveryStatus,
    }
  },

  async revokeInvitation(
    businessId: string,
    branchId: string,
    invitationId: string,
  ): Promise<BranchStaffInvitation> {
    const response = await apiClient.delete<DataEnvelope<BranchStaffInvitation>>(
      `/business/businesses/${businessId}/branches/${branchId}/invitations/${invitationId}`,
    )
    return response.data.data
  },
}
