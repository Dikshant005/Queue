import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { appointmentsApi } from '@/features/appointments/api/appointmentsApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import type {
  BranchAppointmentFilterParams,
  CancelAppointmentPayload,
  TransitionAppointmentPayload,
} from '@/types/appointments'

export { useAppointmentCheckInMutation } from '@/features/queue/hooks/useQueueQueries'

export function useBranchAppointmentsQuery(
  branchId: string | null,
  filters: BranchAppointmentFilterParams = {},
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  const page = filters.page ?? 1
  const limit = filters.limit ?? 20

  return useQuery({
    queryKey: workspaceKeys.branchAppointmentsList(branchId ?? 'none', {
      date: filters.date,
      fromDate: filters.fromDate,
      toDate: filters.toDate,
      status: filters.status,
      staffId: filters.staffId,
      page,
      limit,
    }),
    queryFn: () =>
      appointmentsApi.listBranchAppointments(branchId!, {
        date: filters.date,
        fromDate: filters.fromDate,
        toDate: filters.toDate,
        status: filters.status,
        staffId: filters.staffId,
        page,
        limit,
      }),
    enabled: Boolean(branchId) && enabled,
  })
}

export function useBranchAppointmentDetailQuery(
  branchId: string | null,
  appointmentId: string | null,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchAppointmentDetail(
      branchId ?? 'none',
      appointmentId ?? 'none',
    ),
    queryFn: () =>
      appointmentsApi.getBranchAppointmentDetail(branchId!, appointmentId!),
    enabled: Boolean(branchId) && Boolean(appointmentId) && enabled,
  })
}

export function useAppointmentFilterStaffQuery(
  branchId: string | null,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options
  return useQuery({
    queryKey: workspaceKeys.branchAppointmentStaff(branchId ?? 'none'),
    queryFn: () =>
      appointmentsApi.listAppointmentFilterStaff(branchId!, {
        page: 1,
        limit: 50,
      }),
    enabled: Boolean(branchId) && enabled,
  })
}

function useInvalidateAppointmentQueries() {
  const queryClient = useQueryClient()
  return async (branchId: string, appointmentId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchAppointmentsPrefix(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchAppointmentDetail(branchId, appointmentId),
      }),
    ])
  }
}

export function useCancelAppointmentMutation(branchId: string) {
  const invalidateAppointments = useInvalidateAppointmentQueries()
  return useMutation({
    mutationFn: ({
      appointmentId,
      payload,
    }: {
      appointmentId: string
      payload: CancelAppointmentPayload
    }) => appointmentsApi.cancelAppointment(branchId, appointmentId, payload),
    onSuccess: async (_data, variables) => {
      await invalidateAppointments(branchId, variables.appointmentId)
    },
  })
}

export function useCompleteAppointmentMutation(branchId: string) {
  const invalidateAppointments = useInvalidateAppointmentQueries()
  return useMutation({
    mutationFn: ({
      appointmentId,
      payload,
    }: {
      appointmentId: string
      payload?: TransitionAppointmentPayload
    }) => appointmentsApi.completeAppointment(branchId, appointmentId, payload),
    onSuccess: async (_data, variables) => {
      await invalidateAppointments(branchId, variables.appointmentId)
    },
  })
}

export function useMarkAppointmentNoShowMutation(branchId: string) {
  const invalidateAppointments = useInvalidateAppointmentQueries()
  return useMutation({
    mutationFn: ({
      appointmentId,
      payload,
    }: {
      appointmentId: string
      payload?: TransitionAppointmentPayload
    }) => appointmentsApi.markNoShowAppointment(branchId, appointmentId, payload),
    onSuccess: async (_data, variables) => {
      await invalidateAppointments(branchId, variables.appointmentId)
    },
  })
}
