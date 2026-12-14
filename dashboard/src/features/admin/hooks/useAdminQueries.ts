import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { adminApi } from '@/features/admin/api/adminApi'
import { adminKeys, workspaceKeys } from '@/features/workspace/api/queryKeys'
import type {
  AdminAuditEventsParams,
  AdminVerificationQueueParams,
  ApproveVerificationPayload,
  ReinstateBusinessPayload,
  RejectVerificationPayload,
  SuspendBusinessPayload,
} from '@/types/admin'

export function useAdminVerificationQueueQuery(
  params: AdminVerificationQueueParams,
  options: { enabled?: boolean } = {},
) {
  const normalized = {
    status: params.status ?? 'PENDING_REVIEW',
    ...(params.categoryId ? { categoryId: params.categoryId } : {}),
    ...(params.submittedFrom ? { submittedFrom: params.submittedFrom } : {}),
    ...(params.submittedTo ? { submittedTo: params.submittedTo } : {}),
    page: params.page ?? 1,
    limit: params.limit ?? 20,
  }

  return useQuery({
    queryKey: adminKeys.verificationQueue(normalized),
    queryFn: () => adminApi.listVerificationQueue(normalized),
    enabled: options.enabled ?? true,
  })
}

export function useAdminBusinessDetailQuery(
  businessId: string | null | undefined,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: businessId
      ? adminKeys.businessDetail(businessId)
      : [...adminKeys.all, 'business-detail', 'none'],
    queryFn: () => adminApi.getBusinessVerificationDetail(businessId!),
    enabled: Boolean(businessId) && (options.enabled ?? true),
  })
}

export function useAdminAuditEventsQuery(
  params: AdminAuditEventsParams,
  options: { enabled?: boolean } = {},
) {
  const normalized = {
    ...(params.businessId ? { businessId: params.businessId } : {}),
    ...(params.actorAdminId ? { actorAdminId: params.actorAdminId } : {}),
    ...(params.action ? { action: params.action } : {}),
    page: params.page ?? 1,
    limit: params.limit ?? 20,
  }

  return useQuery({
    queryKey: adminKeys.auditEvents(normalized),
    queryFn: () => adminApi.listAuditEvents(normalized),
    enabled: options.enabled ?? true,
  })
}

function useInvalidateAdminBusinessQueries() {
  const queryClient = useQueryClient()

  return async (businessId: string) => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: adminKeys.verificationQueueAll,
      }),
      queryClient.invalidateQueries({
        queryKey: adminKeys.businessDetail(businessId),
      }),
      queryClient.invalidateQueries({
        queryKey: adminKeys.auditEventsAll,
      }),
      queryClient.invalidateQueries({
        queryKey: ['workspace', 'access-context'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['workspace', 'owned-businesses'],
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.businessDetail(businessId),
      }),
      queryClient.invalidateQueries({
        queryKey: workspaceKeys.businessVerification(businessId),
      }),
    ])
  }
}

export function useApproveBusinessVerificationMutation(businessId: string) {
  const invalidateAdmin = useInvalidateAdminBusinessQueries()

  return useMutation({
    mutationFn: (payload: ApproveVerificationPayload) =>
      adminApi.approveBusinessVerification(businessId, payload),
    onSuccess: async () => {
      await invalidateAdmin(businessId)
    },
  })
}

export function useRejectBusinessVerificationMutation(businessId: string) {
  const invalidateAdmin = useInvalidateAdminBusinessQueries()

  return useMutation({
    mutationFn: (payload: RejectVerificationPayload) =>
      adminApi.rejectBusinessVerification(businessId, payload),
    onSuccess: async () => {
      await invalidateAdmin(businessId)
    },
  })
}

export function useSuspendBusinessMutation(businessId: string) {
  const invalidateAdmin = useInvalidateAdminBusinessQueries()

  return useMutation({
    mutationFn: (payload: SuspendBusinessPayload) =>
      adminApi.suspendBusiness(businessId, payload),
    onSuccess: async () => {
      await invalidateAdmin(businessId)
    },
  })
}

export function useReinstateBusinessMutation(businessId: string) {
  const invalidateAdmin = useInvalidateAdminBusinessQueries()

  return useMutation({
    mutationFn: (payload: ReinstateBusinessPayload) =>
      adminApi.reinstateBusiness(businessId, payload),
    onSuccess: async () => {
      await invalidateAdmin(businessId)
    },
  })
}
