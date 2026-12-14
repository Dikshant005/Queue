import { apiClient } from '@/lib/api/client'
import type {
  AdminAuditEventsParams,
  AdminAuditEventsResponse,
  AdminBusinessDetail,
  AdminBusinessSummary,
  AdminVerificationQueueParams,
  AdminVerificationQueueResponse,
  ApproveVerificationPayload,
  ReinstateBusinessPayload,
  RejectVerificationPayload,
  SuspendBusinessPayload,
} from '@/types/admin'

interface DataEnvelope<T> {
  data: T
}

export const adminApi = {
  async listVerificationQueue(
    params: AdminVerificationQueueParams = {},
  ): Promise<AdminVerificationQueueResponse> {
    const response = await apiClient.get<
      DataEnvelope<AdminVerificationQueueResponse>
    >('/admin/businesses/verifications', {
      params: {
        status: params.status ?? 'PENDING_REVIEW',
        ...(params.categoryId ? { categoryId: params.categoryId } : {}),
        ...(params.submittedFrom
          ? { submittedFrom: params.submittedFrom }
          : {}),
        ...(params.submittedTo ? { submittedTo: params.submittedTo } : {}),
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async getBusinessVerificationDetail(
    businessId: string,
  ): Promise<AdminBusinessDetail> {
    const response = await apiClient.get<DataEnvelope<AdminBusinessDetail>>(
      `/admin/businesses/${businessId}/verification`,
    )
    return response.data.data
  },

  async approveBusinessVerification(
    businessId: string,
    payload: ApproveVerificationPayload = {},
  ): Promise<AdminBusinessSummary> {
    const trimmedNote = payload.note?.trim()
    const body: ApproveVerificationPayload = {
      activateBusiness: Boolean(payload.activateBusiness),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    }
    const response = await apiClient.post<DataEnvelope<AdminBusinessSummary>>(
      `/admin/businesses/${businessId}/verification/approve`,
      body,
    )
    return response.data.data
  },

  async rejectBusinessVerification(
    businessId: string,
    payload: RejectVerificationPayload,
  ): Promise<AdminBusinessSummary> {
    const response = await apiClient.post<DataEnvelope<AdminBusinessSummary>>(
      `/admin/businesses/${businessId}/verification/reject`,
      { reason: payload.reason.trim() },
    )
    return response.data.data
  },

  async suspendBusiness(
    businessId: string,
    payload: SuspendBusinessPayload,
  ): Promise<AdminBusinessSummary> {
    const response = await apiClient.post<DataEnvelope<AdminBusinessSummary>>(
      `/admin/businesses/${businessId}/suspend`,
      { reason: payload.reason.trim() },
    )
    return response.data.data
  },

  async reinstateBusiness(
    businessId: string,
    payload: ReinstateBusinessPayload = {},
  ): Promise<AdminBusinessSummary> {
    const trimmedNote = payload.note?.trim()
    const body: ReinstateBusinessPayload = trimmedNote
      ? { note: trimmedNote }
      : {}
    const response = await apiClient.post<DataEnvelope<AdminBusinessSummary>>(
      `/admin/businesses/${businessId}/reinstate`,
      body,
    )
    return response.data.data
  },

  async listAuditEvents(
    params: AdminAuditEventsParams = {},
  ): Promise<AdminAuditEventsResponse> {
    const response = await apiClient.get<DataEnvelope<AdminAuditEventsResponse>>(
      '/admin/audit-events',
      {
        params: {
          ...(params.businessId ? { businessId: params.businessId } : {}),
          ...(params.actorAdminId ? { actorAdminId: params.actorAdminId } : {}),
          ...(params.action ? { action: params.action } : {}),
          page: params.page ?? 1,
          limit: params.limit ?? 20,
        },
      },
    )
    return response.data.data
  },
}
