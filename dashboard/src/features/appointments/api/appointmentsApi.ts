import { apiClient } from '@/lib/api/client'
import type { PaginatedResponse } from '@/types/business'
import type {
  AppointmentFilterStaffItem,
  BranchAppointmentDetail,
  BranchAppointmentFilterParams,
  BranchAppointmentListResponse,
  CancelAppointmentPayload,
  TransitionAppointmentPayload,
} from '@/types/appointments'

interface DataEnvelope<T> {
  data: T
}

export const appointmentsApi = {
  async listBranchAppointments(
    branchId: string,
    params: BranchAppointmentFilterParams = {},
  ): Promise<BranchAppointmentListResponse> {
    const hasSingleDate = Boolean(params.date)
    const response = await apiClient.get<
      DataEnvelope<BranchAppointmentListResponse>
    >(`/staff/branches/${branchId}/appointments`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        ...(hasSingleDate ? { date: params.date } : {}),
        ...(!hasSingleDate && params.fromDate
          ? { fromDate: params.fromDate }
          : {}),
        ...(!hasSingleDate && params.toDate ? { toDate: params.toDate } : {}),
        ...(params.status ? { status: params.status } : {}),
        ...(params.staffId ? { staffId: params.staffId } : {}),
        ...(params.branchServiceId
          ? { branchServiceId: params.branchServiceId }
          : {}),
        ...(params.serviceId ? { serviceId: params.serviceId } : {}),
      },
    })
    return response.data.data
  },

  async getBranchAppointmentDetail(
    branchId: string,
    appointmentId: string,
  ): Promise<BranchAppointmentDetail> {
    const response = await apiClient.get<DataEnvelope<BranchAppointmentDetail>>(
      `/staff/branches/${branchId}/appointments/${appointmentId}`,
    )
    return response.data.data
  },

  async cancelAppointment(
    branchId: string,
    appointmentId: string,
    payload: CancelAppointmentPayload,
  ): Promise<BranchAppointmentDetail> {
    const response = await apiClient.post<
      DataEnvelope<BranchAppointmentDetail>
    >(`/staff/branches/${branchId}/appointments/${appointmentId}/cancel`, {
      reason: payload.reason.trim(),
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
    })
    return response.data.data
  },

  async completeAppointment(
    branchId: string,
    appointmentId: string,
    payload: TransitionAppointmentPayload = {},
  ): Promise<BranchAppointmentDetail> {
    const body: TransitionAppointmentPayload = {}
    if (payload.reason?.trim()) {
      body.reason = payload.reason.trim()
    }
    if (payload.notes?.trim()) {
      body.notes = payload.notes.trim()
    }
    const response = await apiClient.post<
      DataEnvelope<BranchAppointmentDetail>
    >(
      `/staff/branches/${branchId}/appointments/${appointmentId}/complete`,
      body,
    )
    return response.data.data
  },

  async markNoShowAppointment(
    branchId: string,
    appointmentId: string,
    payload: TransitionAppointmentPayload = {},
  ): Promise<BranchAppointmentDetail> {
    const body: TransitionAppointmentPayload = {}
    if (payload.reason?.trim()) {
      body.reason = payload.reason.trim()
    }
    if (payload.notes?.trim()) {
      body.notes = payload.notes.trim()
    }
    const response = await apiClient.post<
      DataEnvelope<BranchAppointmentDetail>
    >(
      `/staff/branches/${branchId}/appointments/${appointmentId}/no-show`,
      body,
    )
    return response.data.data
  },

  async listAppointmentFilterStaff(
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<AppointmentFilterStaffItem>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<AppointmentFilterStaffItem>>
    >(`/staff/branches/${branchId}/staff`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 50,
      },
    })
    return response.data.data
  },
}
