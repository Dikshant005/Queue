import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, GitBranch, Layers, Pencil, Plus } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import {
  useAssignBranchServiceMutation,
  useBranchesQuery,
  useBranchServicesQuery,
  useCatalogServicesQuery,
  useCreateServiceMutation,
  useUpdateBranchServiceMutation,
  useUpdateServiceMutation,
} from '@/features/business/hooks/useBusinessSetupQueries'
import {
  validateBranchServiceForm,
  validateCatalogServiceForm,
} from '@/features/business/utils/validation'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'
import type { BusinessCatalogService, ManagedBranchService } from '@/types/business'

function CatalogServiceSection({
  businessId,
  isOwnerWorkspace,
  isSuspended,
  services,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: {
  businessId: string
  isOwnerWorkspace: boolean
  isSuspended: boolean
  services: BusinessCatalogService[]
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  onRetry: () => void
}) {
  const { showToast } = useToast()
  const createMutation = useCreateServiceMutation(businessId)
  const updateMutation = useUpdateServiceMutation(businessId)

  const [showCreateForm, setShowCreateForm] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDescription, setCreateDescription] = useState('')
  const [createErrors, setCreateErrors] = useState<Record<string, string>>({})
  const [createApiError, setCreateApiError] = useState<string | null>(null)

  const [editingService, setEditingService] =
    useState<BusinessCatalogService | null>(null)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editErrors, setEditErrors] = useState<Record<string, string>>({})
  const [editApiError, setEditApiError] = useState<string | null>(null)

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isOwnerWorkspace || createMutation.isPending || isSuspended) {
      return
    }
    const validationErrors = validateCatalogServiceForm({
      name: createName,
      description: createDescription,
    })
    if (Object.keys(validationErrors).length > 0) {
      setCreateErrors(validationErrors)
      return
    }
    setCreateErrors({})
    setCreateApiError(null)
    try {
      const created = await createMutation.mutateAsync({
        name: createName.trim(),
        description: createDescription.trim() ? createDescription.trim() : null,
      })
      setCreateName('')
      setCreateDescription('')
      setShowCreateForm(false)
      showToast({
        title: 'Catalog service added',
        description: created.name,
        tone: 'success',
      })
    } catch (error) {
      setCreateApiError(normalizeApiError(error).message)
    }
  }

  const startEdit = (service: BusinessCatalogService) => {
    setEditingService(service)
    setEditName(service.name)
    setEditDescription(service.description ?? '')
    setEditErrors({})
    setEditApiError(null)
  }

  const handleEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (
      !editingService ||
      !isOwnerWorkspace ||
      updateMutation.isPending ||
      isSuspended
    ) {
      return
    }
    const validationErrors = validateCatalogServiceForm({
      name: editName,
      description: editDescription,
    })
    if (Object.keys(validationErrors).length > 0) {
      setEditErrors(validationErrors)
      return
    }
    setEditErrors({})
    setEditApiError(null)
    try {
      await updateMutation.mutateAsync({
        serviceId: editingService.serviceId,
        payload: {
          name: editName.trim(),
          description: editDescription.trim() ? editDescription.trim() : null,
        },
      })
      setEditingService(null)
      showToast({
        title: 'Catalog service updated',
        tone: 'success',
      })
    } catch (error) {
      setEditApiError(normalizeApiError(error).message)
    }
  }

  return (
    <section className="rounded-lg border border-[#E5E7EB] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
        <div>
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Business Service Catalogue
          </h3>
          <p className="text-xs text-[#6B7280]">
            Canonical services shared across branches. Pricing and duration are configured per branch below.
          </p>
        </div>

        {isOwnerWorkspace && (
          <Button
            type="button"
            size="sm"
            disabled={isSuspended}
            onClick={() => setShowCreateForm((prev) => !prev)}
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            {showCreateForm ? 'Close form' : 'New service'}
          </Button>
        )}
      </div>

      {isOwnerWorkspace && showCreateForm && (
        <form
          onSubmit={handleCreate}
          noValidate
          className="border-b border-[#E5E7EB] bg-[#F7F8FA] px-5 py-4 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Service name"
              required
              maxLength={120}
              placeholder="e.g. Dental Consultation"
              value={createName}
              disabled={createMutation.isPending}
              onChange={(event) => {
                setCreateName(event.target.value)
                setCreateErrors((prev) => ({ ...prev, name: '' }))
              }}
              error={createErrors.name || null}
            />
            <Input
              label="Description (optional)"
              maxLength={1000}
              placeholder="Short summary for customers"
              value={createDescription}
              disabled={createMutation.isPending}
              onChange={(event) => {
                setCreateDescription(event.target.value)
                setCreateErrors((prev) => ({ ...prev, description: '' }))
              }}
              error={createErrors.description || null}
            />
          </div>

          {createApiError && (
            <p role="alert" className="text-xs text-[#B91C1C]">
              {createApiError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowCreateForm(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={createMutation.isPending}>
              Create service
            </Button>
          </div>
        </form>
      )}

      {isOwnerWorkspace && editingService && (
        <form
          onSubmit={handleEdit}
          noValidate
          className="border-b border-[#E5E7EB] bg-[#EFF6FF]/40 px-5 py-4 space-y-3"
        >
          <p className="text-xs font-semibold text-[#0A0A0B]">
            Editing service: {editingService.name}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Service name"
              required
              maxLength={120}
              value={editName}
              disabled={updateMutation.isPending}
              onChange={(event) => {
                setEditName(event.target.value)
                setEditErrors((prev) => ({ ...prev, name: '' }))
              }}
              error={editErrors.name || null}
            />
            <Input
              label="Description (optional)"
              maxLength={1000}
              value={editDescription}
              disabled={updateMutation.isPending}
              onChange={(event) => {
                setEditDescription(event.target.value)
                setEditErrors((prev) => ({ ...prev, description: '' }))
              }}
              error={editErrors.description || null}
            />
          </div>
          {editApiError && (
            <p role="alert" className="text-xs text-[#B91C1C]">
              {editApiError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditingService(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={updateMutation.isPending}>
              Save service
            </Button>
          </div>
        </form>
      )}

      <div className="p-5">
        {isLoading ? (
          <p className="text-xs text-[#6B7280]">Loading service catalogue…</p>
        ) : isError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            <span>{errorMessage ?? 'Unable to load catalog services.'}</span>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        ) : services.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No services in catalogue"
            description={
              isOwnerWorkspace
                ? 'Create canonical services first, then assign them to branches with price and duration.'
                : 'No canonical services have been created by the business owner yet.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                  <th className="pb-2 pr-4">Service</th>
                  <th className="pb-2 pr-4">Description</th>
                  <th className="pb-2 pr-4">Assigned branches</th>
                  {isOwnerWorkspace && <th className="pb-2 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {services.map((service) => (
                  <tr key={service.id}>
                    <td className="py-2.5 pr-4 font-medium text-[#0A0A0B]">
                      {service.name}
                    </td>
                    <td className="py-2.5 pr-4 text-[#6B7280]">
                      {service.description || '—'}
                    </td>
                    <td className="py-2.5 pr-4 tabular-nums text-[#4B5563]">
                      {service.assignedBranchCount ?? 0}
                    </td>
                    {isOwnerWorkspace && (
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={isSuspended}
                          onClick={() => startEdit(service)}
                          className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:text-[#1D4ED8] disabled:text-[#9CA3AF]"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function BranchServiceSection({
  businessId,
  branchId,
  branchName,
  isSuspended,
  catalogServices,
}: {
  businessId: string
  branchId: string
  branchName: string
  isSuspended: boolean
  catalogServices: BusinessCatalogService[]
}) {
  const { showToast } = useToast()
  const branchServicesQuery = useBranchServicesQuery(businessId, branchId)
  const assignMutation = useAssignBranchServiceMutation(businessId, branchId)
  const updateMutation = useUpdateBranchServiceMutation(businessId, branchId)

  const [assigningService, setAssigningService] =
    useState<BusinessCatalogService | null>(null)
  const [assignPrice, setAssignPrice] = useState('500')
  const [assignDuration, setAssignDuration] = useState('30')
  const [assignQueue, setAssignQueue] = useState(true)
  const [assignAppointment, setAssignAppointment] = useState(true)
  const [assignActive, setAssignActive] = useState(true)
  const [assignErrors, setAssignErrors] = useState<Record<string, string>>({})
  const [assignApiError, setAssignApiError] = useState<string | null>(null)

  const [editingItem, setEditingItem] = useState<ManagedBranchService | null>(
    null,
  )
  const [editPrice, setEditPrice] = useState('')
  const [editDuration, setEditDuration] = useState('')
  const [editQueue, setEditQueue] = useState(true)
  const [editAppointment, setEditAppointment] = useState(true)
  const [editActive, setEditActive] = useState(true)
  const [editReason, setEditReason] = useState('')
  const [editErrors, setEditErrors] = useState<Record<string, string>>({})
  const [editApiError, setEditApiError] = useState<string | null>(null)

  const assigned = branchServicesQuery.data?.items ?? []
  const assignedServiceIds = new Set(assigned.map((item) => item.serviceId))
  const unassigned = catalogServices.filter(
    (service) => !assignedServiceIds.has(service.serviceId),
  )

  const startAssign = (service: BusinessCatalogService) => {
    setAssigningService(service)
    setAssignPrice('500')
    setAssignDuration('30')
    setAssignQueue(true)
    setAssignAppointment(true)
    setAssignActive(true)
    setAssignErrors({})
    setAssignApiError(null)
  }

  const handleAssign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!assigningService || assignMutation.isPending || isSuspended) {
      return
    }
    const errors = validateBranchServiceForm({
      price: assignPrice,
      durationMinutes: assignDuration,
    })
    if (Object.keys(errors).length > 0) {
      setAssignErrors(errors)
      return
    }
    setAssignErrors({})
    setAssignApiError(null)
    try {
      await assignMutation.mutateAsync({
        serviceId: assigningService.serviceId,
        price: Number(assignPrice),
        durationMinutes: Number(assignDuration),
        queueEnabled: assignQueue,
        appointmentEnabled: assignAppointment,
        isActive: assignActive,
      })
      setAssigningService(null)
      showToast({
        title: 'Service assigned to branch',
        description: `${assigningService.name} enabled for ${branchName}.`,
        tone: 'success',
      })
    } catch (error) {
      setAssignApiError(normalizeApiError(error).message)
    }
  }

  const startEditAssigned = (item: ManagedBranchService) => {
    setEditingItem(item)
    setEditPrice(String(item.price))
    setEditDuration(String(item.durationMinutes))
    setEditQueue(item.queueEnabled)
    setEditAppointment(item.appointmentEnabled)
    setEditActive(item.isActive)
    setEditReason('')
    setEditErrors({})
    setEditApiError(null)
  }

  const handleUpdateAssigned = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingItem || updateMutation.isPending || isSuspended) {
      return
    }
    const errors = validateBranchServiceForm({
      price: editPrice,
      durationMinutes: editDuration,
    })
    if (Object.keys(errors).length > 0) {
      setEditErrors(errors)
      return
    }
    setEditErrors({})
    setEditApiError(null)
    try {
      await updateMutation.mutateAsync({
        branchServiceId: editingItem.branchServiceId,
        payload: {
          price: Number(editPrice),
          durationMinutes: Number(editDuration),
          queueEnabled: editQueue,
          appointmentEnabled: editAppointment,
          isActive: editActive,
          reason: editReason.trim() ? editReason.trim() : null,
        },
      })
      setEditingItem(null)
      showToast({
        title: 'Branch service updated',
        tone: 'success',
      })
    } catch (error) {
      setEditApiError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="space-y-4">
      {assigningService && (
        <form
          onSubmit={handleAssign}
          noValidate
          className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/40 p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-[#0A0A0B]">
            Assign “{assigningService.name}” to {branchName}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Price"
              required
              inputMode="decimal"
              value={assignPrice}
              disabled={assignMutation.isPending}
              onChange={(event) => {
                setAssignPrice(event.target.value)
                setAssignErrors((prev) => ({ ...prev, price: '' }))
              }}
              error={assignErrors.price || null}
            />
            <Input
              label="Duration (minutes)"
              required
              inputMode="numeric"
              value={assignDuration}
              disabled={assignMutation.isPending}
              onChange={(event) => {
                setAssignDuration(event.target.value)
                setAssignErrors((prev) => ({ ...prev, durationMinutes: '' }))
              }}
              error={assignErrors.durationMinutes || null}
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-[#0A0A0B]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={assignQueue}
                onChange={(event) => setAssignQueue(event.target.checked)}
              />
              <span>Queue enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={assignAppointment}
                onChange={(event) => setAssignAppointment(event.target.checked)}
              />
              <span>Appointment enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={assignActive}
                onChange={(event) => setAssignActive(event.target.checked)}
              />
              <span>Active</span>
            </label>
          </div>

          {assignApiError && (
            <p role="alert" className="text-xs text-[#B91C1C]">
              {assignApiError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAssigningService(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={assignMutation.isPending}>
              Confirm assignment
            </Button>
          </div>
        </form>
      )}

      {editingItem && (
        <form
          onSubmit={handleUpdateAssigned}
          noValidate
          className="rounded-lg border border-[#D1D5DB] bg-[#F7F8FA] p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-[#0A0A0B]">
            Configure “{editingItem.name}” on {branchName}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Price"
              required
              inputMode="decimal"
              value={editPrice}
              disabled={updateMutation.isPending}
              onChange={(event) => {
                setEditPrice(event.target.value)
                setEditErrors((prev) => ({ ...prev, price: '' }))
              }}
              error={editErrors.price || null}
            />
            <Input
              label="Duration (minutes)"
              required
              inputMode="numeric"
              value={editDuration}
              disabled={updateMutation.isPending}
              onChange={(event) => {
                setEditDuration(event.target.value)
                setEditErrors((prev) => ({ ...prev, durationMinutes: '' }))
              }}
              error={editErrors.durationMinutes || null}
            />
            <Input
              label="Reason (optional)"
              maxLength={300}
              value={editReason}
              disabled={updateMutation.isPending}
              onChange={(event) => setEditReason(event.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-[#0A0A0B]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editQueue}
                onChange={(event) => setEditQueue(event.target.checked)}
              />
              <span>Queue enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editAppointment}
                onChange={(event) => setEditAppointment(event.target.checked)}
              />
              <span>Appointment enabled</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(event) => setEditActive(event.target.checked)}
              />
              <span>Active</span>
            </label>
          </div>

          {editApiError && (
            <p role="alert" className="text-xs text-[#B91C1C]">
              {editApiError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setEditingItem(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={updateMutation.isPending}>
              Save branch service
            </Button>
          </div>
        </form>
      )}

      {branchServicesQuery.isLoading ? (
        <p className="text-xs text-[#6B7280]">Loading branch services…</p>
      ) : branchServicesQuery.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
        >
          <span>
            {branchServicesQuery.error instanceof Error
              ? branchServicesQuery.error.message
              : 'Unable to load branch services.'}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void branchServicesQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <h4 className="mb-2 text-xs font-semibold text-[#0A0A0B]">
              Assigned to {branchName} ({assigned.length})
            </h4>
            {assigned.length === 0 ? (
              <p className="rounded-md border border-dashed border-[#D1D5DB] px-4 py-6 text-center text-xs text-[#6B7280]">
                No services assigned to this branch yet. Select an unassigned catalogue service to configure pricing and duration.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-[#E5E7EB]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                      <th className="px-3 py-2">Service</th>
                      <th className="px-3 py-2">Price</th>
                      <th className="px-3 py-2">Duration</th>
                      <th className="px-3 py-2">Channels</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {assigned.map((item) => (
                      <tr key={item.branchServiceId}>
                        <td className="px-3 py-2.5 font-medium text-[#0A0A0B]">
                          {item.name}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[#4B5563]">
                          {item.price.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[#4B5563]">
                          {item.durationMinutes} min
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {item.queueEnabled && <Badge tone="info">Queue</Badge>}
                            {item.appointmentEnabled && (
                              <Badge tone="neutral">Appt</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge tone={item.isActive ? 'success' : 'neutral'}>
                            {item.isActive ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isSuspended}
                            onClick={() => startEditAssigned(item)}
                            className="font-medium text-[#2563EB] hover:text-[#1D4ED8] disabled:text-[#9CA3AF]"
                          >
                            Configure
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <h4 className="mb-2 text-xs font-semibold text-[#0A0A0B]">
              Available to assign ({unassigned.length})
            </h4>
            {unassigned.length === 0 ? (
              <p className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-4 text-xs text-[#6B7280]">
                {catalogServices.length === 0
                  ? 'Add services to the business catalogue first.'
                  : 'All catalogue services are already assigned to this branch.'}
              </p>
            ) : (
              <ul className="divide-y divide-[#E5E7EB] rounded-md border border-[#E5E7EB]">
                {unassigned.map((service) => (
                  <li
                    key={service.serviceId}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
                  >
                    <span className="truncate font-medium text-[#0A0A0B]">
                      {service.name}
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isSuspended}
                      onClick={() => startAssign(service)}
                    >
                      Assign
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function ServicesWorkspaceView({
  businessId,
  businessName,
  isOwnerWorkspace,
  scopedBranchId,
  scopedBranchName,
  isSuspended,
}: {
  businessId: string
  businessName: string
  isOwnerWorkspace: boolean
  scopedBranchId: string | null
  scopedBranchName: string | null
  isSuspended: boolean
}) {
  const { activeBranchId, selectBranch } = useWorkspace()
  const catalogQuery = useCatalogServicesQuery(businessId)
  const branchesQuery = useBranchesQuery(isOwnerWorkspace ? businessId : null)

  const [chosenBranchId, setChosenBranchId] = useState<string | null>(
    scopedBranchId ?? activeBranchId,
  )

  const branches = branchesQuery.data?.items ?? []
  const selectedBranch = isOwnerWorkspace
    ? branches.find((b) => b.id === chosenBranchId) ??
      branches.find((b) => b.id === activeBranchId) ??
      branches[0] ??
      null
    : null

  const targetBranchId = scopedBranchId ?? selectedBranch?.id ?? null
  const targetBranchName = scopedBranchName ?? selectedBranch?.name ?? ''

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
          Services &amp; Branch Configuration
        </h2>
        <p className="mt-0.5 text-xs text-[#6B7280]">
          {isOwnerWorkspace
            ? `Manage the canonical service catalogue for ${businessName} and assign services per branch.`
            : `View ${businessName} catalogue services and manage assignments for ${scopedBranchName}.`}
        </p>
      </div>

      <CatalogServiceSection
        businessId={businessId}
        isOwnerWorkspace={isOwnerWorkspace}
        isSuspended={isSuspended}
        services={catalogQuery.data?.items ?? []}
        isLoading={catalogQuery.isLoading}
        isError={catalogQuery.isError}
        errorMessage={
          catalogQuery.error instanceof Error ? catalogQuery.error.message : null
        }
        onRetry={() => void catalogQuery.refetch()}
      />

      <section className="rounded-lg border border-[#E5E7EB] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#4B5563]" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#0A0A0B]">
                Branch Service Assignments
              </h3>
              <p className="text-xs text-[#6B7280]">
                Price, duration, queue, and appointment availability per branch.
              </p>
            </div>
          </div>

          {isOwnerWorkspace && branches.length > 0 && targetBranchId && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="services-branch-select"
                className="text-xs font-medium text-[#4B5563]"
              >
                Branch:
              </label>
              <select
                id="services-branch-select"
                value={targetBranchId}
                onChange={(event) => {
                  setChosenBranchId(event.target.value)
                  selectBranch(event.target.value)
                }}
                className="h-8 rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                    {branch.isActive ? '' : ' (Inactive)'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="p-5">
          {isOwnerWorkspace && branchesQuery.isLoading ? (
            <p className="text-xs text-[#6B7280]">Loading branches…</p>
          ) : isOwnerWorkspace && branchesQuery.isError ? (
            <div
              role="alert"
              className="flex items-center gap-2 text-xs text-[#B91C1C]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {branchesQuery.error instanceof Error
                  ? branchesQuery.error.message
                  : 'Unable to load branches.'}
              </span>
            </div>
          ) : !targetBranchId ? (
            <EmptyState
              icon={GitBranch}
              title="Create a branch before assigning services"
              description="Branch-specific pricing and duration require at least one branch."
              action={
                <Link
                  to="/branches"
                  className="inline-flex h-8 items-center rounded-md bg-[#2563EB] px-3 text-xs font-medium text-white hover:bg-[#1D4ED8]"
                >
                  Go to Branches
                </Link>
              }
            />
          ) : (
            <BranchServiceSection
              key={targetBranchId}
              businessId={businessId}
              branchId={targetBranchId}
              branchName={targetBranchName}
              isSuspended={isSuspended}
              catalogServices={catalogQuery.data?.items ?? []}
            />
          )}
        </div>
      </section>
    </div>
  )
}

export function ServicesPage() {
  const { activeWorkspace } = useWorkspace()

  if (!activeWorkspace) {
    return null
  }

  return (
    <ServicesWorkspaceView
      key={activeWorkspace.key}
      businessId={activeWorkspace.businessId}
      businessName={activeWorkspace.businessName}
      isOwnerWorkspace={activeWorkspace.kind === 'OWNER'}
      scopedBranchId={
        activeWorkspace.kind === 'STAFF' ? activeWorkspace.branchId : null
      }
      scopedBranchName={
        activeWorkspace.kind === 'STAFF' ? activeWorkspace.branchName : null
      }
      isSuspended={activeWorkspace.verificationStatus === 'SUSPENDED'}
    />
  )
}
