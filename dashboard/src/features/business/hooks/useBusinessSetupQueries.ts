import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { businessApi } from '@/features/workspace/api/businessApi'
import { workspaceKeys } from '@/features/workspace/api/queryKeys'
import type {
  AssignBranchServicePayload,
  CreateBranchPayload,
  CreateServicePayload,
  RegisterBusinessPayload,
  UpdateBranchPayload,
  UpdateBranchServicePayload,
  UpdateBranchStatusPayload,
  UpdateBusinessCategoriesPayload,
  UpdateBusinessProfilePayload,
  UpdateBusinessStatusPayload,
  UpdateServicePayload,
} from '@/types/business'

export function useActiveCategoriesQuery(enabled = true) {
  return useQuery({
    queryKey: workspaceKeys.categories,
    queryFn: () => businessApi.listActiveCategories(),
    enabled,
  })
}

export function useOwnedBusinessDetailQuery(businessId: string | null) {
  return useQuery({
    queryKey: workspaceKeys.businessDetail(businessId ?? 'none'),
    queryFn: () => businessApi.getOwnedBusinessDetail(businessId!),
    enabled: Boolean(businessId),
  })
}

export function useBusinessVerificationQuery(businessId: string | null) {
  return useQuery({
    queryKey: workspaceKeys.businessVerification(businessId ?? 'none'),
    queryFn: () => businessApi.getVerificationStatus(businessId!),
    enabled: Boolean(businessId),
  })
}

export function useBranchesQuery(businessId: string | null) {
  return useQuery({
    queryKey: workspaceKeys.branches(businessId ?? 'none'),
    queryFn: () => businessApi.listBranches(businessId!, { page: 1, limit: 50 }),
    enabled: Boolean(businessId),
  })
}

export function useBranchDetailQuery(
  businessId: string | null,
  branchId: string | null,
) {
  return useQuery({
    queryKey: workspaceKeys.branchDetail(
      businessId ?? 'none',
      branchId ?? 'none',
    ),
    queryFn: () => businessApi.getBranchDetail(businessId!, branchId!),
    enabled: Boolean(businessId && branchId),
  })
}

export function useCatalogServicesQuery(businessId: string | null) {
  return useQuery({
    queryKey: workspaceKeys.services(businessId ?? 'none'),
    queryFn: () =>
      businessApi.listCatalogServices(businessId!, { page: 1, limit: 50 }),
    enabled: Boolean(businessId),
  })
}

export function useBranchServicesQuery(
  businessId: string | null,
  branchId: string | null,
) {
  return useQuery({
    queryKey: workspaceKeys.branchServices(
      businessId ?? 'none',
      branchId ?? 'none',
    ),
    queryFn: () =>
      businessApi.listBranchServices(businessId!, branchId!, {
        page: 1,
        limit: 50,
      }),
    enabled: Boolean(businessId && branchId),
  })
}

export function useRegisterBusinessMutation() {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: RegisterBusinessPayload) =>
      businessApi.registerBusiness(payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
      ])
    },
  })
}

export function useUpdateBusinessProfileMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: UpdateBusinessProfilePayload) =>
      businessApi.updateOwnedBusinessProfile(businessId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
      ])
    },
  })
}

export function useUpdateBusinessCategoriesMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: UpdateBusinessCategoriesPayload) =>
      businessApi.updateOwnedBusinessCategories(businessId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
      ])
    },
  })
}

export function useUpdateBusinessStatusMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: UpdateBusinessStatusPayload) =>
      businessApi.updateOwnedBusinessStatus(businessId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
      ])
    },
  })
}

export function useSubmitVerificationMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: () => businessApi.submitForVerification(businessId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
      ])
    },
  })
}

export function useCreateBranchMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: CreateBranchPayload) =>
      businessApi.createBranch(businessId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branches(businessId),
        }),
      ])
    },
  })
}

export function useUpdateBranchMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: ({
      branchId,
      payload,
    }: {
      branchId: string
      payload: UpdateBranchPayload
    }) => businessApi.updateBranch(businessId, branchId, payload),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branches(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchDetail(businessId, variables.branchId),
        }),
      ])
    },
  })
}

export function useUpdateBranchStatusMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: ({
      branchId,
      payload,
    }: {
      branchId: string
      payload: UpdateBranchStatusPayload
    }) => businessApi.updateBranchStatus(businessId, branchId, payload),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.accessContext(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branches(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchDetail(businessId, variables.branchId),
        }),
      ])
    },
  })
}

export function useCreateServiceMutation(businessId: string) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: CreateServicePayload) =>
      businessApi.createCatalogService(businessId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.services(businessId),
        }),
      ])
    },
  })
}

export function useUpdateServiceMutation(businessId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      serviceId,
      payload,
    }: {
      serviceId: string
      payload: UpdateServicePayload
    }) => businessApi.updateCatalogService(businessId, serviceId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.services(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: ['workspace', 'branch-services', businessId],
        }),
      ])
    },
  })
}

export function useAssignBranchServiceMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()
  const { user } = useAuth()

  return useMutation({
    mutationFn: (payload: AssignBranchServicePayload) =>
      businessApi.assignBranchService(businessId, branchId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.ownedBusinesses(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessDetail(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.businessVerification(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.services(businessId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchServices(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAssignableServices(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.queueConfiguration(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.queuePublicInfo(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branchId),
        }),
      ])
    },
  })
}

export function useUpdateBranchServiceMutation(
  businessId: string,
  branchId: string,
) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      branchServiceId,
      payload,
    }: {
      branchServiceId: string
      payload: UpdateBranchServicePayload
    }) =>
      businessApi.updateBranchService(
        businessId,
        branchId,
        branchServiceId,
        payload,
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchServices(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchAssignableServices(businessId, branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.queueConfiguration(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.queuePublicInfo(branchId),
        }),
        queryClient.invalidateQueries({
          queryKey: workspaceKeys.branchStaffAvailabilityPrefix(branchId),
        }),
      ])
    },
  })
}
