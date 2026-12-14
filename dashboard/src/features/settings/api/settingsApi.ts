import { apiClient } from '@/lib/api/client'
import type { PaginatedResponse } from '@/types/business'
import type {
  AssignStaffServicePayload,
  BranchAppointmentConfigurationResponse,
  BranchClosureItem,
  BranchOperatingHoursItem,
  BranchOperatingHoursResponse,
  BranchStaffAvailabilitySummary,
  CreateBranchClosurePayload,
  ReplaceStaffWeekdaySchedulesPayload,
  ReplaceWeekdayOperatingHoursPayload,
  StaffQualifiedServiceItem,
  StaffScheduleItem,
  UpdateBranchClosurePayload,
  UpdateStaffAvailabilityStatusPayload,
  UpsertBranchAppointmentConfigPayload,
} from '@/types/settings'

interface DataEnvelope<T> {
  data: T
}

export const settingsApi = {
  async getAppointmentConfiguration(
    branchId: string,
  ): Promise<BranchAppointmentConfigurationResponse> {
    const response = await apiClient.get<
      DataEnvelope<BranchAppointmentConfigurationResponse>
    >(`/staff/branches/${branchId}/appointments/configuration`)
    return response.data.data
  },

  async upsertAppointmentConfiguration(
    branchId: string,
    payload: UpsertBranchAppointmentConfigPayload,
  ): Promise<BranchAppointmentConfigurationResponse> {
    const body: UpsertBranchAppointmentConfigPayload = { ...payload }
    if (body.reason !== undefined) {
      const trimmed = body.reason.trim()
      if (trimmed) {
        body.reason = trimmed
      } else {
        delete body.reason
      }
    }
    const response = await apiClient.put<
      DataEnvelope<BranchAppointmentConfigurationResponse>
    >(`/staff/branches/${branchId}/appointments/configuration`, body)
    return response.data.data
  },

  async listOperatingHours(
    branchId: string,
  ): Promise<BranchOperatingHoursResponse> {
    const response = await apiClient.get<
      DataEnvelope<BranchOperatingHoursResponse>
    >(`/staff/branches/${branchId}/appointments/operating-hours`)
    return response.data.data
  },

  async replaceWeekdayOperatingHours(
    branchId: string,
    dayOfWeek: number,
    payload: ReplaceWeekdayOperatingHoursPayload,
  ): Promise<{
    branchId: string
    dayOfWeek: number
    items: BranchOperatingHoursItem[]
  }> {
    const body: ReplaceWeekdayOperatingHoursPayload = {
      isClosed: payload.isClosed,
      ...(payload.isClosed ? {} : { ranges: payload.ranges ?? [] }),
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    }
    const response = await apiClient.put<
      DataEnvelope<{
        branchId: string
        dayOfWeek: number
        items: BranchOperatingHoursItem[]
      }>
    >(
      `/staff/branches/${branchId}/appointments/operating-hours/weekdays/${dayOfWeek}`,
      body,
    )
    return response.data.data
  },

  async listClosures(
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<BranchClosureItem>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<BranchClosureItem>>
    >(`/staff/branches/${branchId}/appointments/closures`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async createClosure(
    branchId: string,
    payload: CreateBranchClosurePayload,
  ): Promise<BranchClosureItem> {
    const body: CreateBranchClosurePayload = {
      ...(payload.closureDate ? { closureDate: payload.closureDate } : {}),
      ...(payload.startsAt ? { startsAt: payload.startsAt } : {}),
      ...(payload.endsAt ? { endsAt: payload.endsAt } : {}),
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    }
    const response = await apiClient.post<DataEnvelope<BranchClosureItem>>(
      `/staff/branches/${branchId}/appointments/closures`,
      body,
    )
    return response.data.data
  },

  async updateClosure(
    branchId: string,
    closureId: string,
    payload: UpdateBranchClosurePayload,
  ): Promise<BranchClosureItem> {
    const body: UpdateBranchClosurePayload = {
      ...(payload.closureDate ? { closureDate: payload.closureDate } : {}),
      ...(payload.startsAt ? { startsAt: payload.startsAt } : {}),
      ...(payload.endsAt ? { endsAt: payload.endsAt } : {}),
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    }
    const response = await apiClient.patch<DataEnvelope<BranchClosureItem>>(
      `/staff/branches/${branchId}/appointments/closures/${closureId}`,
      body,
    )
    return response.data.data
  },

  async deleteClosure(
    branchId: string,
    closureId: string,
    reason?: string,
  ): Promise<{ deletedId: string }> {
    const response = await apiClient.delete<DataEnvelope<{ deletedId: string }>>(
      `/staff/branches/${branchId}/appointments/closures/${closureId}`,
      reason?.trim() ? { data: { reason: reason.trim() } } : undefined,
    )
    return response.data.data
  },

  async listStaffAvailability(
    branchId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResponse<BranchStaffAvailabilitySummary>> {
    const response = await apiClient.get<
      DataEnvelope<PaginatedResponse<BranchStaffAvailabilitySummary>>
    >(`/staff/branches/${branchId}/staff`, {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
      },
    })
    return response.data.data
  },

  async getStaffAvailability(
    branchId: string,
    staffId: string,
  ): Promise<BranchStaffAvailabilitySummary> {
    const response = await apiClient.get<
      DataEnvelope<BranchStaffAvailabilitySummary>
    >(`/staff/branches/${branchId}/staff/${staffId}/availability`)
    return response.data.data
  },

  async replaceStaffWeekdaySchedules(
    branchId: string,
    staffId: string,
    dayOfWeek: number,
    payload: ReplaceStaffWeekdaySchedulesPayload,
  ): Promise<{
    branchStaffId: string
    dayOfWeek: number
    items: StaffScheduleItem[]
  }> {
    const body: ReplaceStaffWeekdaySchedulesPayload = {
      ranges: payload.ranges,
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    }
    const response = await apiClient.put<
      DataEnvelope<{
        branchStaffId: string
        dayOfWeek: number
        items: StaffScheduleItem[]
      }>
    >(
      `/staff/branches/${branchId}/staff/${staffId}/schedules/weekdays/${dayOfWeek}`,
      body,
    )
    return response.data.data
  },

  async assignStaffServiceQualification(
    branchId: string,
    staffId: string,
    payload: AssignStaffServicePayload,
  ): Promise<{
    branchStaffId: string
    service: StaffQualifiedServiceItem
  }> {
    const body: AssignStaffServicePayload = {
      branchServiceId: payload.branchServiceId,
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    }
    const response = await apiClient.post<
      DataEnvelope<{
        branchStaffId: string
        service: StaffQualifiedServiceItem
      }>
    >(`/staff/branches/${branchId}/staff/${staffId}/services`, body)
    return response.data.data
  },

  async removeStaffServiceQualification(
    branchId: string,
    staffId: string,
    branchServiceId: string,
    reason?: string,
  ): Promise<{
    branchStaffId: string
    removedBranchServiceId: string
  }> {
    const response = await apiClient.delete<
      DataEnvelope<{
        branchStaffId: string
        removedBranchServiceId: string
      }>
    >(
      `/staff/branches/${branchId}/staff/${staffId}/services/${branchServiceId}`,
      reason?.trim() ? { data: { reason: reason.trim() } } : undefined,
    )
    return response.data.data
  },

  async updateStaffAvailabilityStatus(
    branchId: string,
    staffId: string,
    payload: UpdateStaffAvailabilityStatusPayload,
  ): Promise<{ id: string; branchId: string; status: string }> {
    const body: UpdateStaffAvailabilityStatusPayload = {
      status: payload.status,
      ...(payload.reason?.trim() ? { reason: payload.reason.trim() } : {}),
    }
    const response = await apiClient.patch<
      DataEnvelope<{ id: string; branchId: string; status: string }>
    >(`/staff/branches/${branchId}/staff/${staffId}/status`, body)
    return response.data.data
  },
}
