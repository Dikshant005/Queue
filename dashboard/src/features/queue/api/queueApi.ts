import { apiClient } from '@/lib/api/client'
import type { PaginatedResponse } from '@/types/business'
import type {
  AppointmentCheckInResult,
  ApproveQueueEntryResult,
  AssignStaffResult,
  BranchQueueConfigurationResponse,
  BranchQueueInformation,
  CallNextQueueEntryResult,
  CancelQueueEntryResult,
  CompleteServiceResult,
  ConfirmPresenceResult,
  DeclineQueueEntryResult,
  IssueQueueTokenResult,
  LaneManagementResult,
  OperationalQueueEntryFilterParams,
  OperationalQueueEntryListResponse,
  PendingQueueEntry,
  QueueSessionSummary,
  ReassignStaffResult,
  SkipQueueEntryResult,
  StaffAppointmentSummary,
  StartServiceResult,
  UpdateBranchQueueConfigurationPayload,
  UpdateBranchServiceQueueStatusPayload,
  UpdateBranchServiceQueueStatusResult,
  UpdateQueueLaneCapacityPayload,
  UpdateQueueLaneCapacityResult,
} from '@/types/queue'

interface DataEnvelope<T> {
  data: T
}

interface SessionEnvelope {
  data: {
    session: QueueSessionSummary
  }
}

export const queueApi = {
  async getPublicBranchQueue(branchId: string): Promise<BranchQueueInformation> {
    const response = await apiClient.get<DataEnvelope<BranchQueueInformation>>(
      `/branches/${branchId}/queue`,
    )
    return response.data.data
  },

  async getBranchQueueConfiguration(
    branchId: string,
  ): Promise<BranchQueueConfigurationResponse> {
    const response = await apiClient.get<
      DataEnvelope<BranchQueueConfigurationResponse>
    >(`/staff/branches/${branchId}/queue/configuration`)
    return response.data.data
  },

  async updateBranchQueueConfiguration(
    branchId: string,
    payload: UpdateBranchQueueConfigurationPayload,
  ): Promise<BranchQueueConfigurationResponse> {
    const response = await apiClient.put<
      DataEnvelope<Omit<BranchQueueConfigurationResponse, 'activeSession'>>
    >(`/staff/branches/${branchId}/queue/configuration`, payload)
    return {
      ...response.data.data,
      activeSession: null,
    }
  },

  async updateQueueLaneCapacity(
    branchId: string,
    laneId: string,
    payload: UpdateQueueLaneCapacityPayload,
  ): Promise<UpdateQueueLaneCapacityResult> {
    const response = await apiClient.patch<
      DataEnvelope<UpdateQueueLaneCapacityResult>
    >(`/staff/branches/${branchId}/queue/lanes/${laneId}/capacity`, payload)
    return response.data.data
  },

  async updateBranchServiceQueueStatus(
    branchId: string,
    branchServiceId: string,
    payload: UpdateBranchServiceQueueStatusPayload,
  ): Promise<UpdateBranchServiceQueueStatusResult> {
    const response = await apiClient.patch<
      DataEnvelope<UpdateBranchServiceQueueStatusResult>
    >(`/staff/branches/${branchId}/queue/services/${branchServiceId}`, payload)
    return response.data.data
  },

  async openSession(
    branchId: string,
    reason?: string,
  ): Promise<QueueSessionSummary> {
    const response = await apiClient.post<SessionEnvelope>(
      `/staff/branches/${branchId}/queue/sessions/open`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data.session
  },

  async stopIncomingRequests(
    branchId: string,
    reason?: string,
  ): Promise<QueueSessionSummary> {
    const response = await apiClient.post<SessionEnvelope>(
      `/staff/branches/${branchId}/queue/sessions/stop-incoming`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data.session
  },

  async resumeIncomingRequests(
    branchId: string,
    reason?: string,
  ): Promise<QueueSessionSummary> {
    const response = await apiClient.post<SessionEnvelope>(
      `/staff/branches/${branchId}/queue/sessions/resume-incoming`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data.session
  },

  async closeSession(
    branchId: string,
    reason?: string,
  ): Promise<QueueSessionSummary> {
    const response = await apiClient.post<SessionEnvelope>(
      `/staff/branches/${branchId}/queue/sessions/close`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data.session
  },

  async pauseLane(
    branchId: string,
    laneId: string,
    reason?: string,
  ): Promise<LaneManagementResult> {
    const response = await apiClient.post<DataEnvelope<LaneManagementResult>>(
      `/staff/branches/${branchId}/queue/lanes/${laneId}/pause`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data
  },

  async resumeLane(
    branchId: string,
    laneId: string,
    reason?: string,
  ): Promise<LaneManagementResult> {
    const response = await apiClient.post<DataEnvelope<LaneManagementResult>>(
      `/staff/branches/${branchId}/queue/lanes/${laneId}/resume`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data
  },

  async listPendingEntries(
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<PendingQueueEntry>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<PendingQueueEntry>>
    >(`/staff/branches/${branchId}/queue/entries`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async listOperationalEntries(
    branchId: string,
    params: OperationalQueueEntryFilterParams = {},
  ): Promise<OperationalQueueEntryListResponse> {
    const response = await apiClient.get<
      DataEnvelope<OperationalQueueEntryListResponse>
    >(`/staff/branches/${branchId}/queue/operational-entries`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        ...(params.status && params.status.length > 0
          ? { status: params.status.join(',') }
          : {}),
        ...(params.laneId ? { laneId: params.laneId } : {}),
      },
    })
    return response.data.data
  },

  async approveEntry(
    branchId: string,
    entryId: string,
  ): Promise<ApproveQueueEntryResult> {
    const response = await apiClient.post<DataEnvelope<ApproveQueueEntryResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/approve`,
    )
    return response.data.data
  },

  async declineEntry(
    branchId: string,
    entryId: string,
    reason?: string,
  ): Promise<DeclineQueueEntryResult> {
    const response = await apiClient.post<DataEnvelope<DeclineQueueEntryResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/decline`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data
  },

  async issueToken(
    branchId: string,
    entryId: string,
  ): Promise<IssueQueueTokenResult> {
    const response = await apiClient.post<DataEnvelope<IssueQueueTokenResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/issue-token`,
    )
    return response.data.data
  },

  async callNextEntry(
    branchId: string,
    laneId: string,
  ): Promise<CallNextQueueEntryResult> {
    const response = await apiClient.post<DataEnvelope<CallNextQueueEntryResult>>(
      `/staff/branches/${branchId}/queue/lanes/${laneId}/call-next`,
    )
    return response.data.data
  },

  async skipEntry(
    branchId: string,
    entryId: string,
    reason?: string,
  ): Promise<SkipQueueEntryResult> {
    const response = await apiClient.post<DataEnvelope<SkipQueueEntryResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/skip`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data
  },

  async confirmPresence(
    branchId: string,
    entryId: string,
  ): Promise<ConfirmPresenceResult> {
    const response = await apiClient.post<DataEnvelope<ConfirmPresenceResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/confirm-presence`,
    )
    return response.data.data
  },

  async assignStaff(
    branchId: string,
    entryId: string,
    staffId: string,
  ): Promise<AssignStaffResult> {
    const response = await apiClient.post<DataEnvelope<AssignStaffResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/assign`,
      { staffId },
    )
    return response.data.data
  },

  async reassignStaff(
    branchId: string,
    entryId: string,
    staffId: string,
    reason?: string,
  ): Promise<ReassignStaffResult> {
    const response = await apiClient.post<DataEnvelope<ReassignStaffResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/reassign`,
      reason?.trim() ? { staffId, reason: reason.trim() } : { staffId },
    )
    return response.data.data
  },

  async startService(
    branchId: string,
    entryId: string,
  ): Promise<StartServiceResult> {
    const response = await apiClient.post<DataEnvelope<StartServiceResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/start-service`,
    )
    return response.data.data
  },

  async completeService(
    branchId: string,
    entryId: string,
  ): Promise<CompleteServiceResult> {
    const response = await apiClient.post<DataEnvelope<CompleteServiceResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/complete`,
    )
    return response.data.data
  },

  async cancelEntry(
    branchId: string,
    entryId: string,
    reason?: string,
  ): Promise<CancelQueueEntryResult> {
    const response = await apiClient.post<DataEnvelope<CancelQueueEntryResult>>(
      `/staff/branches/${branchId}/queue/entries/${entryId}/cancel`,
      reason?.trim() ? { reason: reason.trim() } : {},
    )
    return response.data.data
  },

  async listConfirmedAppointments(
    branchId: string,
    params: { page?: number; limit?: number; date?: string } = {},
  ): Promise<PaginatedResponse<StaffAppointmentSummary>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<StaffAppointmentSummary>>
    >(`/staff/branches/${branchId}/appointments`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        status: 'confirmed',
        ...(params.date ? { date: params.date } : {}),
      },
    })
    return response.data.data
  },

  async checkInAppointmentService(
    branchId: string,
    appointmentId: string,
    appointmentServiceId: string,
  ): Promise<AppointmentCheckInResult> {
    const response = await apiClient.post<
      DataEnvelope<AppointmentCheckInResult>
    >(
      `/staff/branches/${branchId}/appointments/${appointmentId}/services/${appointmentServiceId}/check-in`,
    )
    return response.data.data
  },
}
