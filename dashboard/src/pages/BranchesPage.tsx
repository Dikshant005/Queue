import { useState, type FormEvent } from 'react'
import { AlertCircle, GitBranch, MapPin, Plus } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import {
  useBranchDetailQuery,
  useBranchesQuery,
  useCreateBranchMutation,
  useUpdateBranchMutation,
  useUpdateBranchStatusMutation,
} from '@/features/business/hooks/useBusinessSetupQueries'
import { validateBranchForm } from '@/features/business/utils/validation'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'
import type { ManagedBranch } from '@/types/business'

interface BranchFormValues {
  name: string
  address: string
  city: string
  latitude: string
  longitude: string
  phone: string
}

const EMPTY_BRANCH_FORM: BranchFormValues = {
  name: '',
  address: '',
  city: '',
  latitude: '',
  longitude: '',
  phone: '',
}

function BranchDetailForm({
  businessId,
  branch,
  isSuspended,
}: {
  businessId: string
  branch: ManagedBranch
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const updateMutation = useUpdateBranchMutation(businessId)
  const statusMutation = useUpdateBranchStatusMutation(businessId)

  const [values, setValues] = useState<BranchFormValues>(() => ({
    name: branch.name,
    address: branch.address,
    city: branch.city ?? '',
    latitude: String(branch.latitude),
    longitude: String(branch.longitude),
    phone: branch.phone ?? '',
  }))
  const [statusReason, setStatusReason] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (updateMutation.isPending || isSuspended) {
      return
    }
    const validationErrors = validateBranchForm(values)
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors)
      return
    }

    setErrors({})
    setApiError(null)
    try {
      await updateMutation.mutateAsync({
        branchId: branch.id,
        payload: {
          name: values.name.trim(),
          address: values.address.trim(),
          city: values.city.trim() ? values.city.trim() : null,
          latitude: Number(values.latitude),
          longitude: Number(values.longitude),
          phone: values.phone.trim() ? values.phone.trim() : null,
        },
      })
      showToast({
        title: 'Branch updated',
        description: `${values.name.trim()} details saved.`,
        tone: 'success',
      })
    } catch (error) {
      setApiError(normalizeApiError(error).message)
    }
  }

  const handleToggleStatus = async () => {
    if (statusMutation.isPending || isSuspended) {
      return
    }
    setStatusError(null)
    const nextActive = !branch.isActive
    try {
      await statusMutation.mutateAsync({
        branchId: branch.id,
        payload: {
          isActive: nextActive,
          reason: statusReason.trim() ? statusReason.trim() : null,
        },
      })
      setStatusReason('')
      showToast({
        title: nextActive ? 'Branch activated' : 'Branch deactivated',
        tone: 'success',
      })
    } catch (error) {
      setStatusError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">{branch.name}</h3>
            <Badge tone={branch.isActive ? 'success' : 'neutral'}>
              {branch.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-[#6B7280]">
            Branch ID: {branch.id}
          </p>
        </div>

        <div className="text-right text-[11px] text-[#6B7280]">
          <p>
            Queue config:{' '}
            <span className="font-medium text-[#0A0A0B]">
              {branch.queueConfiguration
                ? branch.queueConfiguration.operatingModel
                : 'Not configured'}
            </span>
          </p>
          <p>
            Appointments:{' '}
            <span className="font-medium text-[#0A0A0B]">
              {branch.appointmentConfiguration?.acceptsAppointments
                ? 'Enabled'
                : 'Disabled / unconfigured'}
            </span>
          </p>
        </div>
      </div>

      <form onSubmit={handleSave} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Branch name"
            required
            maxLength={120}
            value={values.name}
            disabled={isSuspended || updateMutation.isPending}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, name: event.target.value }))
              setErrors((prev) => ({ ...prev, name: '' }))
            }}
            error={errors.name || null}
          />
          <Input
            label="Phone (optional)"
            maxLength={25}
            value={values.phone}
            disabled={isSuspended || updateMutation.isPending}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, phone: event.target.value }))
              setErrors((prev) => ({ ...prev, phone: '' }))
            }}
            error={errors.phone || null}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Address"
              required
              maxLength={300}
              value={values.address}
              disabled={isSuspended || updateMutation.isPending}
              onChange={(event) => {
                setValues((prev) => ({ ...prev, address: event.target.value }))
                setErrors((prev) => ({ ...prev, address: '' }))
              }}
              error={errors.address || null}
            />
          </div>
          <Input
            label="City (optional)"
            maxLength={120}
            value={values.city}
            disabled={isSuspended || updateMutation.isPending}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, city: event.target.value }))
              setErrors((prev) => ({ ...prev, city: '' }))
            }}
            error={errors.city || null}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Latitude"
            required
            inputMode="decimal"
            value={values.latitude}
            disabled={isSuspended || updateMutation.isPending}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, latitude: event.target.value }))
              setErrors((prev) => ({ ...prev, latitude: '' }))
            }}
            error={errors.latitude || null}
          />
          <Input
            label="Longitude"
            required
            inputMode="decimal"
            value={values.longitude}
            disabled={isSuspended || updateMutation.isPending}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, longitude: event.target.value }))
              setErrors((prev) => ({ ...prev, longitude: '' }))
            }}
            error={errors.longitude || null}
          />
        </div>

        {apiError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{apiError}</span>
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={isSuspended}
            isLoading={updateMutation.isPending}
          >
            Save branch changes
          </Button>
        </div>
      </form>

      <div className="border-t border-[#E5E7EB] pt-4 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[200px]">
            <Input
              label="Branch status change reason (optional)"
              maxLength={300}
              value={statusReason}
              disabled={isSuspended || statusMutation.isPending}
              onChange={(event) => setStatusReason(event.target.value)}
              placeholder="Optional note for audit log"
            />
          </div>
          <Button
            type="button"
            variant={branch.isActive ? 'secondary' : 'primary'}
            disabled={isSuspended}
            isLoading={statusMutation.isPending}
            onClick={handleToggleStatus}
          >
            {branch.isActive ? 'Deactivate branch' : 'Activate branch'}
          </Button>
        </div>

        {statusError && (
          <p role="alert" className="text-xs text-[#B91C1C]">
            {statusError}
          </p>
        )}
      </div>
    </div>
  )
}

function BranchDetailEditor({
  businessId,
  branchId,
  isSuspended,
}: {
  businessId: string
  branchId: string
  isSuspended: boolean
}) {
  const detailQuery = useBranchDetailQuery(businessId, branchId)

  if (detailQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading branch detail"
        className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3"
      >
        <div className="h-4 w-40 animate-pulse rounded bg-[#F1F3F5]" />
        <div className="h-24 w-full animate-pulse rounded bg-[#F7F8FA]" />
      </div>
    )
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs text-[#B91C1C]"
      >
        {detailQuery.error instanceof Error
          ? detailQuery.error.message
          : 'Unable to load branch details.'}
      </div>
    )
  }

  return (
    <BranchDetailForm
      key={`${detailQuery.data.id}-${detailQuery.data.updatedAt}`}
      businessId={businessId}
      branch={detailQuery.data}
      isSuspended={isSuspended}
    />
  )
}

function BranchesWorkspaceView({
  businessId,
  businessName,
  isOwnerWorkspace,
  scopedBranchId,
  isSuspended,
}: {
  businessId: string
  businessName: string
  isOwnerWorkspace: boolean
  scopedBranchId: string | null
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const { activeBranchId, selectBranch } = useWorkspace()
  const branchesQuery = useBranchesQuery(businessId)
  const createBranchMutation = useCreateBranchMutation(businessId)

  const [isCreating, setIsCreating] = useState(false)
  const [newBranch, setNewBranch] = useState<BranchFormValues>(EMPTY_BRANCH_FORM)
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({})
  const [createApiError, setCreateApiError] = useState<string | null>(null)
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(
    scopedBranchId ?? activeBranchId,
  )

  const branches = branchesQuery.data?.items ?? []

  const effectiveSelectedBranchId = (() => {
    if (scopedBranchId) {
      return scopedBranchId
    }
    if (
      selectedBranchId &&
      branches.some((branch) => branch.id === selectedBranchId)
    ) {
      return selectedBranchId
    }
    return branches[0]?.id ?? null
  })()

  const handleCreateBranch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isOwnerWorkspace || createBranchMutation.isPending || isSuspended) {
      return
    }
    const validationErrors = validateBranchForm(newBranch)
    if (Object.keys(validationErrors).length > 0) {
      setCreateErrors(validationErrors)
      return
    }

    setCreateErrors({})
    setCreateApiError(null)
    try {
      const created = await createBranchMutation.mutateAsync({
        name: newBranch.name.trim(),
        address: newBranch.address.trim(),
        city: newBranch.city.trim() ? newBranch.city.trim() : null,
        latitude: Number(newBranch.latitude),
        longitude: Number(newBranch.longitude),
        phone: newBranch.phone.trim() ? newBranch.phone.trim() : null,
      })
      setNewBranch(EMPTY_BRANCH_FORM)
      setIsCreating(false)
      setSelectedBranchId(created.id)
      selectBranch(created.id)
      showToast({
        title: 'Branch created',
        description: `${created.name} added to ${businessName}.`,
        tone: 'success',
      })
    } catch (error) {
      setCreateApiError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Branches
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            {isOwnerWorkspace
              ? `Create and manage branches for ${businessName}.`
              : `Manage your assigned branch in ${businessName}. Branch creation requires business ownership.`}
          </p>
        </div>

        {isOwnerWorkspace && (
          <Button
            type="button"
            disabled={isSuspended}
            onClick={() => setIsCreating((prev) => !prev)}
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {isCreating ? 'Close form' : 'New branch'}
          </Button>
        )}
      </div>

      {isOwnerWorkspace && isCreating && (
        <form
          onSubmit={handleCreateBranch}
          noValidate
          className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Create branch in {businessName}
          </h3>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Branch name"
              required
              maxLength={120}
              placeholder="e.g. Indiranagar Flagship"
              value={newBranch.name}
              disabled={createBranchMutation.isPending}
              onChange={(event) => {
                setNewBranch((prev) => ({ ...prev, name: event.target.value }))
                setCreateErrors((prev) => ({ ...prev, name: '' }))
              }}
              error={createErrors.name || null}
            />
            <Input
              label="Phone (optional)"
              maxLength={25}
              placeholder="+91 9876543210"
              value={newBranch.phone}
              disabled={createBranchMutation.isPending}
              onChange={(event) => {
                setNewBranch((prev) => ({ ...prev, phone: event.target.value }))
                setCreateErrors((prev) => ({ ...prev, phone: '' }))
              }}
              error={createErrors.phone || null}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                label="Address"
                required
                maxLength={300}
                placeholder="100 Feet Road, Indiranagar"
                value={newBranch.address}
                disabled={createBranchMutation.isPending}
                onChange={(event) => {
                  setNewBranch((prev) => ({
                    ...prev,
                    address: event.target.value,
                  }))
                  setCreateErrors((prev) => ({ ...prev, address: '' }))
                }}
                error={createErrors.address || null}
              />
            </div>
            <Input
              label="City (optional)"
              maxLength={120}
              placeholder="Bengaluru"
              value={newBranch.city}
              disabled={createBranchMutation.isPending}
              onChange={(event) => {
                setNewBranch((prev) => ({ ...prev, city: event.target.value }))
                setCreateErrors((prev) => ({ ...prev, city: '' }))
              }}
              error={createErrors.city || null}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Latitude"
              required
              inputMode="decimal"
              placeholder="12.9784"
              value={newBranch.latitude}
              disabled={createBranchMutation.isPending}
              onChange={(event) => {
                setNewBranch((prev) => ({
                  ...prev,
                  latitude: event.target.value,
                }))
                setCreateErrors((prev) => ({ ...prev, latitude: '' }))
              }}
              error={createErrors.latitude || null}
            />
            <Input
              label="Longitude"
              required
              inputMode="decimal"
              placeholder="77.6408"
              value={newBranch.longitude}
              disabled={createBranchMutation.isPending}
              onChange={(event) => {
                setNewBranch((prev) => ({
                  ...prev,
                  longitude: event.target.value,
                }))
                setCreateErrors((prev) => ({ ...prev, longitude: '' }))
              }}
              error={createErrors.longitude || null}
            />
          </div>

          {createApiError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{createApiError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsCreating(false)}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createBranchMutation.isPending}>
              Create branch
            </Button>
          </div>
        </form>
      )}

      {branchesQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading branches"
          className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3"
        >
          <div className="h-4 w-40 animate-pulse rounded bg-[#F1F3F5]" />
          <div className="h-20 w-full animate-pulse rounded bg-[#F7F8FA]" />
        </div>
      ) : branchesQuery.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <span>
            {branchesQuery.error instanceof Error
              ? branchesQuery.error.message
              : 'Unable to load branches.'}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void branchesQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : branches.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No branches configured"
          description="At least one active branch is required to assign services and submit this business for verification."
          action={
            isOwnerWorkspace ? (
              <Button
                type="button"
                size="sm"
                disabled={isSuspended}
                onClick={() => setIsCreating(true)}
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Add first branch
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white lg:col-span-2">
            <div className="border-b border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
              Branches ({branches.length})
            </div>
            <ul className="divide-y divide-[#E5E7EB]">
              {branches.map((branch) => {
                const isSelected = effectiveSelectedBranchId === branch.id
                return (
                  <li key={branch.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBranchId(branch.id)
                        if (isOwnerWorkspace) {
                          selectBranch(branch.id)
                        }
                      }}
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        isSelected ? 'bg-[#EFF6FF]/60' : 'hover:bg-[#FAFAFB]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#0A0A0B]">
                          {branch.name}
                        </span>
                        <Badge tone={branch.isActive ? 'success' : 'neutral'}>
                          {branch.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </div>
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-[#6B7280]">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {branch.address}
                          {branch.city ? `, ${branch.city}` : ''}
                        </span>
                      </p>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="lg:col-span-3">
            {effectiveSelectedBranchId && (
              <BranchDetailEditor
                key={effectiveSelectedBranchId}
                businessId={businessId}
                branchId={effectiveSelectedBranchId}
                isSuspended={isSuspended}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function BranchesPage() {
  const { activeWorkspace } = useWorkspace()

  if (!activeWorkspace) {
    return null
  }

  return (
    <BranchesWorkspaceView
      key={activeWorkspace.key}
      businessId={activeWorkspace.businessId}
      businessName={activeWorkspace.businessName}
      isOwnerWorkspace={activeWorkspace.kind === 'OWNER'}
      scopedBranchId={
        activeWorkspace.kind === 'STAFF' ? activeWorkspace.branchId : null
      }
      isSuspended={activeWorkspace.verificationStatus === 'SUSPENDED'}
    />
  )
}
