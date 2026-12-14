import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queueApi } from '@/features/queue/api/queueApi'
import { QUEUE_POLL_INTERVAL_MS } from '@/features/queue/utils/queuePermissions'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import { ApiError } from '@/lib/api/errors'
import type {
  OperationalQueueEntryFilterParams,
  UpdateBranchQueueConfigurationPayload,
  UpdateBranchServiceQueueStatusPayload,
  UpdateQueueLaneCapacityPayload,
} from '@/types/queue'

export function useBranchQueueConfigurationQuery(
  branchId: string | null,
  options: { enabled?: boolean; autoRefresh?: boolean } = {},
) {
  const { enabled = true, autoRefresh = true } = options
  return useQuery({
    queryKey: workspaceKeys.queueConfiguration(branchId ?? 'none'),
    queryFn: () => queueApi.getBranchQueueConfiguration(branchId!),
    enabled: Boolean(branchId) && enabled,
    refetchInterval: autoRefresh ? QUEUE_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  })
}

export function usePublicBranchQueueQuery(
  branchId: string | null,
  options: { enabled?: boolean; autoRefresh?: boolean } = {},
) {
  const { enabled = true, autoRefresh = true } = options
  return useQuery({
    queryKey: workspaceKeys.queuePublicInfo(branchId ?? 'none'),
    queryFn: () => queueApi.getPublicBranchQueue(branchId!),
    enabled: Boolean(branchId) && enabled,
    refetchInterval: autoRefresh ? QUEUE_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    retry: (_failureCount, error) => {
      if (error instanceof ApiError && error.statusCode === 404) {
        return false
      }
      return false
    },
  })
}

export function usePendingQueueEntriesQuery(
  branchId: string | null,
  page = 1,
  options: { enabled?: boolean; autoRefresh?: boolean } = {},
) {
  const { enabled = true, autoRefresh = true } = options
  return useQuery({
    queryKey: workspaceKeys.queuePendingEntries(branchId ?? 'none', page),
    queryFn: () => queueApi.listPendingEntries(branchId!, { page, limit: 20 }),
    enabled: Boolean(branchId) && enabled,
    refetchInterval: autoRefresh ? QUEUE_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  })
}

export function useOperationalQueueEntriesQuery(
  branchId: string | null,
  params: OperationalQueueEntryFilterParams = {},
  options: { enabled?: boolean; autoRefresh?: boolean } = {},
) {
  const { enabled = true, autoRefresh = true } = options
  const page = params.page ?? 1
  const limit = params.limit ?? 20
  const statusKey =
    params.status && params.status.length > 0
      ? [...params.status].sort().join(',')
      : 'default-active'

  return useQuery({
    queryKey: workspaceKeys.queueOperationalEntries(branchId ?? 'none', {
      statusKey,
      laneId: params.laneId,
      page,
      limit,
    }),
    queryFn: () =>
      queueApi.listOperationalEntries(branchId!, {
        status: params.status,
        laneId: params.laneId,
        page,
        limit,
      }),
    enabled: Boolean(branchId) && enabled,
    refetchInterval: autoRefresh ? QUEUE_POLL_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  })
}

export function useConfirmedAppointmentsQuery(
  branchId: string | null,
  page = 1,
  options: { enabled?: boolean; autoRefresh?: boolean; date?: string } = {},
) {
  const { enabled = true, autoRefresh = false, date } = options
  return useQuery({
    queryKey: [...workspaceKeys.branchAppointments(branchId ?? 'none', page), date ?? 'all'],
    queryFn: () =>
      queueApi.listConfirmedAppointments(branchId!, { page, limit: 20, date }),
    enabled: Boolean(branchId) && enabled,
    refetchInterval: autoRefresh ? QUEUE_POLL_INTERVAL_MS * 2 : false,
    refetchIntervalInBackground: false,
  })
}

function useInvalidateBranchQueue() {
  const queryClient = useQueryClient()
  return async (branchId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.queueConfiguration(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.queuePublicInfo(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.queuePendingEntriesPrefix(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.queueOperationalEntriesPrefix(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchAppointmentsPrefix(branchId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchAppointmentDetailPrefix(branchId),
      }),
    ])
  }
}

export function useUpdateQueueConfigurationMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (payload: UpdateBranchQueueConfigurationPayload) =>
      queueApi.updateBranchQueueConfiguration(branchId, payload),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useUpdateQueueLaneCapacityMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({
      laneId,
      payload,
    }: {
      laneId: string
      payload: UpdateQueueLaneCapacityPayload
    }) => queueApi.updateQueueLaneCapacity(branchId, laneId, payload),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useUpdateBranchServiceQueueStatusMutation(
  branchId: string,
  businessId?: string | null,
) {
  const queryClient = useQueryClient()
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({
      branchServiceId,
      payload,
    }: {
      branchServiceId: string
      payload: UpdateBranchServiceQueueStatusPayload
    }) => queueApi.updateBranchServiceQueueStatus(branchId, branchServiceId, payload),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
      if (businessId) {
        await queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchServices(businessId, branchId),
        })
      }
    },
  })
}

export function useSessionLifecycleMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({
      action,
      reason,
    }: {
      action: 'open' | 'stop-incoming' | 'resume-incoming' | 'close'
      reason?: string
    }) => {
      switch (action) {
        case 'open':
          return queueApi.openSession(branchId, reason)
        case 'stop-incoming':
          return queueApi.stopIncomingRequests(branchId, reason)
        case 'resume-incoming':
          return queueApi.resumeIncomingRequests(branchId, reason)
        case 'close':
          return queueApi.closeSession(branchId, reason)
      }
    },
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useLanePauseMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({
      laneId,
      action,
      reason,
    }: {
      laneId: string
      action: 'pause' | 'resume'
      reason?: string
    }) =>
      action === 'pause'
        ? queueApi.pauseLane(branchId, laneId, reason)
        : queueApi.resumeLane(branchId, laneId, reason),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useApproveQueueEntryMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (entryId: string) => queueApi.approveEntry(branchId, entryId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useDeclineQueueEntryMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({ entryId, reason }: { entryId: string; reason?: string }) =>
      queueApi.declineEntry(branchId, entryId, reason),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useCallNextQueueEntryMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (laneId: string) => queueApi.callNextEntry(branchId, laneId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useIssueTokenMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (entryId: string) => queueApi.issueToken(branchId, entryId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useSkipQueueEntryMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({ entryId, reason }: { entryId: string; reason?: string }) =>
      queueApi.skipEntry(branchId, entryId, reason),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useConfirmPresenceMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (entryId: string) => queueApi.confirmPresence(branchId, entryId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useAssignQueueStaffMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({ entryId, staffId }: { entryId: string; staffId: string }) =>
      queueApi.assignStaff(branchId, entryId, staffId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useReassignQueueStaffMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({
      entryId,
      staffId,
      reason,
    }: {
      entryId: string
      staffId: string
      reason?: string
    }) => queueApi.reassignStaff(branchId, entryId, staffId, reason),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useStartQueueServiceMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (entryId: string) => queueApi.startService(branchId, entryId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useCompleteQueueServiceMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: (entryId: string) => queueApi.completeService(branchId, entryId),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function useCancelQueueEntryMutation(branchId: string) {
  const invalidateBranchQueue = useInvalidateBranchQueue()
  return useMutation({
    mutationFn: ({ entryId, reason }: { entryId: string; reason?: string }) =>
      queueApi.cancelEntry(branchId, entryId, reason),
    onSuccess: async () => {
      await invalidateBranchQueue(branchId)
    },
  })
}

export function isAlreadyCheckedInError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'ALREADY_CHECKED_IN'
}

export function getCheckInErrorToast(
  error: unknown,
  fallbackErrorTitle: string,
): { title: string; description: string; tone: 'info' | 'danger' } {
  if (isAlreadyCheckedInError(error)) {
    return {
      title: 'Service already checked in',
      description:
        'This appointment service was already checked in. Refreshing appointment and queue data.',
      tone: 'info',
    }
  }
  const description =
    error instanceof ApiError || error instanceof Error
      ? error.message
      : 'Check-in request failed.'
  return {
    title: fallbackErrorTitle,
    description,
    tone: 'danger',
  }
}

export function useAppointmentCheckInMutation(branchId: string) {
  const queryClient = useQueryClient()
  const invalidateBranchQueue = useInvalidateBranchQueue()
  const invalidateForCheckIn = async (appointmentId: string) => {
    await Promise.all([
      invalidateBranchQueue(branchId),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.branchAppointmentDetail(branchId, appointmentId),
      }),
    ])
  }
  return useMutation({
    retry: false,
    mutationFn: ({
      appointmentId,
      appointmentServiceId,
    }: {
      appointmentId: string
      appointmentServiceId: string
    }) =>
      queueApi.checkInAppointmentService(
        branchId,
        appointmentId,
        appointmentServiceId,
      ),
    onSuccess: async (_data, variables) => {
      await invalidateForCheckIn(variables.appointmentId)
    },
    onError: async (error, variables) => {
      if (isAlreadyCheckedInError(error)) {
        await invalidateForCheckIn(variables.appointmentId)
      }
    },
  })
}
