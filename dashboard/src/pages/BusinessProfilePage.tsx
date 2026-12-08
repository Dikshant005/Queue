import { useState, type FormEvent } from 'react'
import { AlertCircle, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import { CategorySelector } from '@/features/business/components/CategorySelector'
import {
  OperationalStatusBadge,
  VerificationStatusBadge,
} from '@/features/business/components/StatusBadges'
import {
  useOwnedBusinessDetailQuery,
  useUpdateBusinessCategoriesMutation,
  useUpdateBusinessProfileMutation,
  useUpdateBusinessStatusMutation,
} from '@/features/business/hooks/useBusinessSetupQueries'
import {
  validateBusinessName,
  validateOptionalText,
  validateUuidList,
} from '@/features/business/utils/validation'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'
import type { OwnerBusinessDetail } from '@/types/business'

function BusinessProfileForm({ business }: { business: OwnerBusinessDetail }) {
  const { showToast } = useToast()
  const updateProfileMutation = useUpdateBusinessProfileMutation(business.id)
  const updateCategoriesMutation = useUpdateBusinessCategoriesMutation(
    business.id,
  )
  const updateStatusMutation = useUpdateBusinessStatusMutation(business.id)

  const [name, setName] = useState(business.name)
  const [description, setDescription] = useState(business.description ?? '')
  const [logo, setLogo] = useState(business.logo ?? '')
  const [categoryIds, setCategoryIds] = useState<string[]>(() =>
    business.categories.map((c) => c.id),
  )
  const [statusReason, setStatusReason] = useState('')
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({})
  const [profileApiError, setProfileApiError] = useState<string | null>(null)
  const [categoriesError, setCategoriesError] = useState<string | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)

  const isSuspended = business.verificationStatus === 'SUSPENDED'
  const canToggleOperationalStatus = business.verificationStatus === 'APPROVED'

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (updateProfileMutation.isPending || isSuspended) {
      return
    }

    const errors: Record<string, string> = {}
    const nameErr = validateBusinessName(name)
    if (nameErr) errors.name = nameErr
    const descErr = validateOptionalText(description, 1000, 'Description')
    if (descErr) errors.description = descErr
    const logoErr = validateOptionalText(logo, 500, 'Logo URL')
    if (logoErr) errors.logo = logoErr

    if (Object.keys(errors).length > 0) {
      setProfileErrors(errors)
      return
    }

    setProfileErrors({})
    setProfileApiError(null)
    try {
      await updateProfileMutation.mutateAsync({
        name: name.trim(),
        description: description.trim() ? description.trim() : null,
        logo: logo.trim() ? logo.trim() : null,
      })
      showToast({
        title: 'Business profile saved',
        tone: 'success',
      })
    } catch (error) {
      setProfileApiError(normalizeApiError(error).message)
    }
  }

  const handleSaveCategories = async () => {
    if (updateCategoriesMutation.isPending || isSuspended) {
      return
    }
    const validationErr = validateUuidList(categoryIds)
    if (validationErr) {
      setCategoriesError(validationErr)
      return
    }
    setCategoriesError(null)
    try {
      await updateCategoriesMutation.mutateAsync({ categoryIds })
      showToast({
        title: 'Business categories updated',
        tone: 'success',
      })
    } catch (error) {
      setCategoriesError(normalizeApiError(error).message)
    }
  }

  const handleToggleOperationalStatus = async () => {
    if (
      updateStatusMutation.isPending ||
      !canToggleOperationalStatus ||
      isSuspended
    ) {
      return
    }
    setStatusError(null)
    const nextStatus =
      business.operationalStatus === 'active' ? 'inactive' : 'active'
    try {
      await updateStatusMutation.mutateAsync({
        status: nextStatus,
        reason: statusReason.trim() ? statusReason.trim() : null,
      })
      setStatusReason('')
      showToast({
        title: `Business marked ${nextStatus}`,
        tone: 'success',
      })
    } catch (error) {
      setStatusError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Business Profile
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Manage profile details, categories, and operational visibility for{' '}
            <strong className="font-medium text-[#0A0A0B]">{business.name}</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <VerificationStatusBadge status={business.verificationStatus} />
          <OperationalStatusBadge status={business.operationalStatus} />
        </div>
      </div>

      {isSuspended && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Business suspended</p>
            <p className="mt-0.5">
              {business.suspensionReason ||
                'Suspended businesses are read-only until reinstated by a platform administrator.'}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <form
            onSubmit={handleSaveProfile}
            noValidate
            className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Core Profile Details
            </h3>

            <Input
              label="Business name"
              required
              maxLength={120}
              value={name}
              disabled={isSuspended || updateProfileMutation.isPending}
              onChange={(event) => {
                setName(event.target.value)
                setProfileErrors((prev) => ({ ...prev, name: '' }))
                setProfileApiError(null)
              }}
              error={profileErrors.name || null}
            />

            <div className="space-y-1.5">
              <label
                htmlFor="edit-business-description"
                className="block text-xs font-medium text-[#0A0A0B]"
              >
                Description
              </label>
              <textarea
                id="edit-business-description"
                rows={3}
                maxLength={1000}
                value={description}
                disabled={isSuspended || updateProfileMutation.isPending}
                onChange={(event) => {
                  setDescription(event.target.value)
                  setProfileErrors((prev) => ({ ...prev, description: '' }))
                  setProfileApiError(null)
                }}
                className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 disabled:bg-[#F7F8FA]"
              />
              {profileErrors.description && (
                <p role="alert" className="text-xs text-[#B91C1C]">
                  {profileErrors.description}
                </p>
              )}
            </div>

            <Input
              label="Logo URL"
              maxLength={500}
              value={logo}
              disabled={isSuspended || updateProfileMutation.isPending}
              onChange={(event) => {
                setLogo(event.target.value)
                setProfileErrors((prev) => ({ ...prev, logo: '' }))
                setProfileApiError(null)
              }}
              error={profileErrors.logo || null}
            />

            {profileApiError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{profileApiError}</span>
              </div>
            )}

            <div className="flex justify-end border-t border-[#E5E7EB] pt-3">
              <Button
                type="submit"
                disabled={isSuspended}
                isLoading={updateProfileMutation.isPending}
              >
                Save profile
              </Button>
            </div>
          </form>

          <section className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0A0A0B]">
                  Categories
                </h3>
                <p className="text-xs text-[#6B7280]">
                  At least one category is required before verification approval.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSuspended}
                isLoading={updateCategoriesMutation.isPending}
                onClick={handleSaveCategories}
              >
                Save categories
              </Button>
            </div>

            <CategorySelector
              selectedIds={categoryIds}
              knownCategories={business.categories}
              disabled={isSuspended || updateCategoriesMutation.isPending}
              onChange={setCategoryIds}
              error={categoriesError}
            />
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Read-only Metadata
            </h3>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-3 border-b border-[#E5E7EB] pb-2">
                <dt className="text-[#6B7280]">Business ID</dt>
                <dd className="font-mono text-[#4B5563] break-all text-right">
                  {business.id}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#E5E7EB] pb-2">
                <dt className="text-[#6B7280]">Verification</dt>
                <dd>
                  <VerificationStatusBadge status={business.verificationStatus} />
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#E5E7EB] pb-2">
                <dt className="text-[#6B7280]">Operational</dt>
                <dd>
                  <OperationalStatusBadge status={business.operationalStatus} />
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-[#E5E7EB] pb-2">
                <dt className="text-[#6B7280]">Public discovery</dt>
                <dd className="font-medium text-[#0A0A0B]">
                  {business.isPubliclyDiscoverable ? 'Visible' : 'Hidden'}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#6B7280]">Branches / Services</dt>
                <dd className="tabular-nums text-[#0A0A0B]">
                  {business.counts.activeBranches}/{business.counts.branches} ·{' '}
                  {business.counts.services}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              Operational Status
            </h3>
            <p className="text-xs text-[#6B7280]">
              {canToggleOperationalStatus
                ? 'Activate or deactivate customer visibility once verified and profile setup is complete.'
                : 'Operational status can only be toggled after platform verification is APPROVED.'}
            </p>

            <Input
              label="Change reason (optional)"
              maxLength={300}
              value={statusReason}
              disabled={!canToggleOperationalStatus || updateStatusMutation.isPending}
              onChange={(event) => setStatusReason(event.target.value)}
              placeholder="Optional audit note"
            />

            {statusError && (
              <p role="alert" className="text-xs text-[#B91C1C]">
                {statusError}
              </p>
            )}

            <Button
              type="button"
              variant={
                business.operationalStatus === 'active' ? 'secondary' : 'primary'
              }
              size="sm"
              disabled={!canToggleOperationalStatus}
              isLoading={updateStatusMutation.isPending}
              onClick={handleToggleOperationalStatus}
              className="w-full"
            >
              {business.operationalStatus === 'active'
                ? 'Set operational status inactive'
                : 'Set operational status active'}
            </Button>
          </section>
        </div>
      </div>
    </div>
  )
}

function BusinessProfileEditor({ businessId }: { businessId: string }) {
  const detailQuery = useOwnedBusinessDetailQuery(businessId)

  if (detailQuery.isLoading) {
    return (
      <div
        role="status"
        aria-label="Loading business profile"
        className="rounded-lg border border-[#E5E7EB] bg-white p-6 space-y-3"
      >
        <div className="h-4 w-48 animate-pulse rounded bg-[#F1F3F5]" />
        <div className="h-24 w-full animate-pulse rounded bg-[#F7F8FA]" />
      </div>
    )
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
      >
        <span>
          {detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'Unable to load business profile.'}
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void detailQuery.refetch()}
        >
          Retry
        </Button>
      </div>
    )
  }

  return (
    <BusinessProfileForm
      key={`${detailQuery.data.id}-${detailQuery.data.updatedAt}`}
      business={detailQuery.data}
    />
  )
}

export function BusinessProfilePage() {
  const { activeWorkspace } = useWorkspace()

  if (!activeWorkspace || activeWorkspace.kind !== 'OWNER') {
    return null
  }

  return (
    <BusinessProfileEditor
      key={activeWorkspace.businessId}
      businessId={activeWorkspace.businessId}
    />
  )
}
