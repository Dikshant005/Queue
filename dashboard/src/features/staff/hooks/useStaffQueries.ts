import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { staffApi } from '@/features/staff/api/staffApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import type {
  AddBranchStaffPayload,
  CreateStaffInvitationPayload,
  UpdateBranchStaffPayload,
} from '@/types/staff'

export function useBranchStaffQuery(
  businessId: string | null,
  branchId: string | null,
  page = 1,
) {
  return useQuery({
    queryKey: workspaceKeys.branchStaff(
      businessId ?? 'none',
      branchId ?? 'none',
      page,
    ),
    queryFn: () =>
      staffApi.listBranchStaff(businessId!, branchId!, { page, limit: 20 }),
    enabled: Boolean(businessId && branchId),
  })
}

export function useBranchInvitationsQuery(
  businessId: string | null,
  branchId: string | null,
  page = 1,
) {
  return useQuery({
    queryKey: workspaceKeys.branchInvitations(
      businessId ?? 'none',
      branchId ?? 'none',
      page,
    ),
    queryFn: () =>
      staffApi.listInvitations(businessId!, branchId!, { page, limit: 20 }),
    enabled: Boolean(businessId && branchId),
  })
}

export function useAddBranchStaffMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: AddBranchStaffPayload) =>
      staffApi.addBranchStaff(businessId, branchId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffPrefix(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAppointmentStaff(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branchId),
        }),
      ])
    },
  })
}

export function useUpdateBranchStaffMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: ({
      staffId,
      payload,
    }: {
      staffId: string
      payload: UpdateBranchStaffPayload
    }) => staffApi.updateBranchStaff(businessId, branchId, staffId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffPrefix(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAppointmentStaff(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branchId),
        }),
      ])
    },
  })
}

export function useRemoveBranchStaffMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: ({
      staffId,
      reason,
    }: {
      staffId: string
      reason?: string | null
    }) => staffApi.removeBranchStaff(businessId, branchId, staffId, reason),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffPrefix(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAppointmentStaff(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branchId),
        }),
      ])
    },
  })
}

export function useCreateInvitationMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: CreateStaffInvitationPayload) =>
      staffApi.createInvitation(businessId, branchId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchInvitationsPrefix(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
      ])
    },
  })
}

export function useRevokeInvitationMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (invitationId: string) =>
      staffApi.revokeInvitation(businessId, branchId, invitationId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchInvitationsPrefix(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
      ])
    },
  })
}
