import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { settingsApi } from '@/features/settings/api/settingsApi'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import type { ManagedBranchService } from '@/types/business'
import type {
  AssignStaffServicePayload,
  CreateBranchClosurePayload,
  ReplaceStaffWeekdaySchedulesPayload,
  ReplaceWeekdayOperatingHoursPayload,
  UpdateBranchClosurePayload,
  UpdateStaffAvailabilityStatusPayload,
  UpsertBranchAppointmentConfigPayload,
} from '@/types/settings'

export function useBranchAppointmentConfigQuery(
  branchId: string | null,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchAppointmentConfiguration(branchId ?? 'none'),
    queryFn: () => settingsApi.getAppointmentConfiguration(branchId!),
    enabled: Boolean(branchId) && enabled,
  })
}

export function useUpsertAppointmentConfigMutation(branchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: UpsertBranchAppointmentConfigPayload) =>
      settingsApi.upsertAppointmentConfiguration(branchId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAppointmentConfiguration(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAppointmentsPrefix(branchId),
        }),
      ])
    },
  })
}

export function useBranchOperatingHoursQuery(
  branchId: string | null,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchOperatingHours(branchId ?? 'none'),
    queryFn: () => settingsApi.listOperatingHours(branchId!),
    enabled: Boolean(branchId) && enabled,
  })
}

export function useReplaceWeekdayOperatingHoursMutation(branchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      dayOfWeek,
      payload,
    }: {
      dayOfWeek: number
      payload: ReplaceWeekdayOperatingHoursPayload
    }) => settingsApi.replaceWeekdayOperatingHours(branchId, dayOfWeek, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchOperatingHours(branchId),
      })
    },
  })
}

export function useBranchClosuresQuery(
  branchId: string | null,
  page = 1,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchClosures(branchId ?? 'none', page),
    queryFn: () => settingsApi.listClosures(branchId!, { page, limit: 20 }),
    enabled: Boolean(branchId) && enabled,
  })
}

export function useCreateClosureMutation(branchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: CreateBranchClosurePayload) =>
      settingsApi.createClosure(branchId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchClosuresPrefix(branchId),
      })
    },
  })
}

export function useUpdateClosureMutation(branchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      closureId,
      payload,
    }: {
      closureId: string
      payload: UpdateBranchClosurePayload
    }) => settingsApi.updateClosure(branchId, closureId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchClosuresPrefix(branchId),
      })
    },
  })
}

export function useDeleteClosureMutation(branchId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      closureId,
      reason,
    }: {
      closureId: string
      reason?: string
    }) => settingsApi.deleteClosure(branchId, closureId, reason),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchClosuresPrefix(branchId),
      })
    },
  })
}

export function useStaffAvailabilityListQuery(
  branchId: string | null,
  page = 1,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchStaffAvailabilityList(branchId ?? 'none', page),
    queryFn: () =>
      settingsApi.listStaffAvailability(branchId!, { page, limit: 20 }),
    enabled: Boolean(branchId) && enabled,
  })
}

export function useStaffAvailabilityDetailQuery(
  branchId: string | null,
  staffId: string | null,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchStaffAvailabilityDetail(
      branchId ?? 'none',
      staffId ?? 'none',
    ),
    queryFn: () => settingsApi.getStaffAvailability(branchId!, staffId!),
    enabled: Boolean(branchId) && Boolean(staffId) && enabled,
  })
}

export function useAssignableBranchServicesQuery(
  businessId: string | null,
  branchId: string | null,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchAssignableServices(
      businessId ?? 'none',
      branchId ?? 'none',
    ),
    queryFn: async () => {
      const collected: ManagedBranchService[] = []
      let page = 1
      const maxPages = 20
      while (page <= maxPages) {
        const res = await businessApi.listBranchServices(
          businessId!,
          branchId!,
          { page, limit: 50 },
        )
        collected.push(...res.items)
        if (!res.pagination.hasNext || page >= res.pagination.totalPages) {
          break
        }
        page += 1
      }
      return collected
    },
    enabled: Boolean(businessId && branchId) && enabled,
  })
}

function useInvalidateStaffAvailability() {
  const queryClient = useQueryClient()
  return async (
    branchId: string,
    staffId: string,
    businessId?: string | null,
  ) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchStaffAvailabilityDetail(branchId, staffId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchAppointmentStaff(branchId),
      }),
      ...(businessId
        ? [
            queryClient.invalidateQueries({
              queryKey: workspaceKeys.branchStaffPrefix(businessId, branchId),
            }),
          ]
        : []),
    ])
  }
}

export function useReplaceStaffWeekdaySchedulesMutation(
  branchId: string,
  businessId?: string | null,
) {
  const invalidate = useInvalidateStaffAvailability()
  return useMutation({
    mutationFn: ({
      staffId,
      dayOfWeek,
      payload,
    }: {
      staffId: string
      dayOfWeek: number
      payload: ReplaceStaffWeekdaySchedulesPayload
    }) =>
      settingsApi.replaceStaffWeekdaySchedules(
        branchId,
        staffId,
        dayOfWeek,
        payload,
      ),
    onSuccess: async (_data, variables) => {
      await invalidate(branchId, variables.staffId, businessId)
    },
  })
}

export function useAssignStaffServiceMutation(
  branchId: string,
  businessId?: string | null,
) {
  const invalidate = useInvalidateStaffAvailability()
  return useMutation({
    mutationFn: ({
      staffId,
      payload,
    }: {
      staffId: string
      payload: AssignStaffServicePayload
    }) =>
      settingsApi.assignStaffServiceQualification(branchId, staffId, payload),
    onSuccess: async (_data, variables) => {
      await invalidate(branchId, variables.staffId, businessId)
    },
  })
}

export function useRemoveStaffServiceMutation(
  branchId: string,
  businessId?: string | null,
) {
  const invalidate = useInvalidateStaffAvailability()
  return useMutation({
    mutationFn: ({
      staffId,
      branchServiceId,
      reason,
    }: {
      staffId: string
      branchServiceId: string
      reason?: string
    }) =>
      settingsApi.removeStaffServiceQualification(
        branchId,
        staffId,
        branchServiceId,
        reason,
      ),
    onSuccess: async (_data, variables) => {
      await invalidate(branchId, variables.staffId, businessId)
    },
  })
}

export function useUpdateStaffAvailabilityStatusMutation(
  branchId: string,
  businessId?: string | null,
) {
  const invalidate = useInvalidateStaffAvailability()
  return useMutation({
    mutationFn: ({
      staffId,
      payload,
    }: {
      staffId: string
      payload: UpdateStaffAvailabilityStatusPayload
    }) => settingsApi.updateStaffAvailabilityStatus(branchId, staffId, payload),
    onSuccess: async (_data, variables) => {
      await invalidate(branchId, variables.staffId, businessId)
    },
  })
}
