import { useState, type FormEvent } from 'react'
import { AlertCircle, Info, MailX, Plus } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import { StaffRoleAndOverrideFields } from '@/features/staff/components/StaffRoleAndOverrideFields'
import {
  useBranchInvitationsQuery,
  useCreateInvitationMutation,
  useRevokeInvitationMutation,
} from '@/features/staff/hooks/useStaffQueries'
import {
  deriveBusinessRoleFromQueueRoles,
  validateInvitationExpiryHours,
  validateInvitationPhone,
} from '@/features/staff/utils/staffConfig'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'
import type { QueueStaffRole } from '@/types/auth'
import type {
  BranchStaffInvitation,
  StaffInvitationStatus,
  StaffPermissionOverride,
} from '@/types/staff'

function invitationStatusTone(
  status: StaffInvitationStatus,
): 'warning' | 'success' | 'danger' | 'neutral' {
  switch (status) {
    case 'PENDING':
      return 'warning'
    case 'ACCEPTED':
      return 'success'
    case 'REVOKED':
      return 'danger'
    case 'EXPIRED':
    default:
      return 'neutral'
  }
}

export interface StaffInvitationsPanelProps {
  businessId: string
  branchId: string
  branchName: string
  isOwnerWorkspace: boolean
  isSuspended: boolean
}

export function StaffInvitationsPanel({
  businessId,
  branchId,
  branchName,
  isOwnerWorkspace,
  isSuspended,
}: StaffInvitationsPanelProps) {
  const { showToast } = useToast()
  const [page, setPage] = useState(1)
  const invitationsQuery = useBranchInvitationsQuery(businessId, branchId, page)
  const createMutation = useCreateInvitationMutation(businessId, branchId)
  const revokeMutation = useRevokeInvitationMutation(businessId, branchId)

  const [showCreateForm, setShowCreateForm] = useState(false)
  const [invitedPhone, setInvitedPhone] = useState('')
  const [roles, setRoles] = useState<QueueStaffRole[]>(['SERVICE_STAFF'])
  const [permissionOverrides, setPermissionOverrides] = useState<
    StaffPermissionOverride[]
  >([])
  const [expiresInHours, setExpiresInHours] = useState('72')
  const [reason, setReason] = useState('')
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const [createApiError, setCreateApiError] = useState<string | null>(null)
  const [lastDeliveryNotice, setLastDeliveryNotice] = useState<{
    phone: string
    deliveryStatus: 'NOT_SENT'
  } | null>(null)

  const [revokingInvitation, setRevokingInvitation] =
    useState<BranchStaffInvitation | null>(null)
  const [revokeError, setRevokeError] = useState<string | null>(null)

  const invitations = invitationsQuery.data?.items ?? []
  const pagination = invitationsQuery.data?.pagination

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createMutation.isPending || isSuspended) {
      return
    }

    const errors: Record<string, string> = {}
    const phoneErr = validateInvitationPhone(invitedPhone)
    if (phoneErr) errors.invitedPhone = phoneErr
    const expErr = validateInvitationExpiryHours(expiresInHours)
    if (expErr) errors.expiresInHours = expErr

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    setFormErrors({})
    setCreateApiError(null)
    try {
      const result = await createMutation.mutateAsync({
        invitedPhone: invitedPhone.trim(),
        businessRole: deriveBusinessRoleFromQueueRoles(roles),
        roles,
        permissionOverrides,
        expiresInHours: Number(expiresInHours),
        reason: reason.trim() ? reason.trim() : null,
      })

      setLastDeliveryNotice({
        phone: result.invitation.invitedPhone,
        deliveryStatus: result.deliveryStatus,
      })
      setInvitedPhone('')
      setReason('')
      setShowCreateForm(false)
      showToast({
        title: 'Invitation created',
        description: `Delivery status: ${result.deliveryStatus} (automatic delivery not configured).`,
        tone: 'info',
      })
    } catch (error) {
      setCreateApiError(normalizeApiError(error).message)
    }
  }

  const handleConfirmRevoke = async () => {
    if (!revokingInvitation || revokeMutation.isPending) {
      return
    }
    setRevokeError(null)
    try {
      await revokeMutation.mutateAsync(revokingInvitation.id)
      setRevokingInvitation(null)
      showToast({
        title: 'Invitation revoked',
        tone: 'success',
      })
    } catch (error) {
      setRevokeError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Staff Invitations — {branchName}
          </h3>
          <p className="text-xs text-[#6B7280]">
            Create and revoke branch staff invitations. Pending invitations expire automatically after their configured lifetime.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={isSuspended}
          onClick={() => setShowCreateForm((prev) => !prev)}
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {showCreateForm ? 'Close form' : 'Create invitation'}
        </Button>
      </div>

      {lastDeliveryNotice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#B45309]"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              Invitation created for {lastDeliveryNotice.phone} — Delivery status:{' '}
              {lastDeliveryNotice.deliveryStatus}
            </p>
            <p className="mt-0.5">
              Automatic SMS/email invitation delivery is not configured in the backend (
              <code>{lastDeliveryNotice.deliveryStatus}</code>). Raw invitation tokens are never displayed in the dashboard.
            </p>
          </div>
        </div>
      )}

      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          noValidate
          className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-4"
        >
          <h4 className="text-sm font-semibold text-[#0A0A0B]">
            New Invitation
          </h4>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Invited phone number"
              required
              placeholder="9876543210 or +919876543210"
              value={invitedPhone}
              disabled={createMutation.isPending}
              onChange={(event) => {
                setInvitedPhone(event.target.value)
                setFormErrors((prev) => ({ ...prev, invitedPhone: '' }))
              }}
              error={formErrors.invitedPhone || null}
            />

            <Input
              label="Expires in (hours)"
              required
              inputMode="numeric"
              value={expiresInHours}
              disabled={createMutation.isPending}
              onChange={(event) => {
                setExpiresInHours(event.target.value)
                setFormErrors((prev) => ({ ...prev, expiresInHours: '' }))
              }}
              error={formErrors.expiresInHours || null}
              hint="1 to 168 hours (7 days max)"
            />
          </div>

          <StaffRoleAndOverrideFields
            roles={roles}
            permissionOverrides={permissionOverrides}
            canAssignBranchManager={isOwnerWorkspace}
            disabled={createMutation.isPending}
            onRolesChange={setRoles}
            onOverridesChange={setPermissionOverrides}
          />

          <Input
            label="Reason (optional)"
            maxLength={300}
            value={reason}
            disabled={createMutation.isPending}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Optional audit log note"
          />

          {createApiError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{createApiError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowCreateForm(false)}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={createMutation.isPending}>
              Create invitation
            </Button>
          </div>
        </form>
      )}

      {invitationsQuery.isLoading ? (
        <div
          role="status"
          aria-label="Loading invitations"
          className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-2"
        >
          <div className="h-4 w-40 animate-pulse rounded bg-[#F1F3F5]" />
          <div className="h-16 w-full animate-pulse rounded bg-[#F7F8FA]" />
        </div>
      ) : invitationsQuery.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <span>
            {invitationsQuery.error instanceof Error
              ? invitationsQuery.error.message
              : 'Unable to load invitations.'}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void invitationsQuery.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : invitations.length === 0 ? (
        <EmptyState
          icon={MailX}
          title="No invitations for this branch"
          description="Create an invitation to pre-configure branch roles for a phone number."
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                  <th className="px-4 py-2.5">Invited phone</th>
                  <th className="px-4 py-2.5">Roles</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Expires</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {invitations.map((inv) => {
                  const isPending = inv.status === 'PENDING'
                  const managerInviteBlocked =
                    !isOwnerWorkspace &&
                    (inv.roles.includes('BRANCH_MANAGER') ||
                      inv.businessRole === 'manager')

                  return (
                    <tr key={inv.id}>
                      <td className="px-4 py-3 font-mono text-[#0A0A0B]">
                        {inv.invitedPhone}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {inv.roles.length > 0 ? (
                            inv.roles.map((r) => (
                              <Badge key={r} tone="info">
                                {r}
                              </Badge>
                            ))
                          ) : (
                            <Badge tone="neutral">{inv.businessRole}</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={invitationStatusTone(inv.status)}>
                          {inv.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[#4B5563]">
                        {new Date(inv.expiresAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isPending && !managerInviteBlocked ? (
                          <button
                            type="button"
                            onClick={() => {
                              setRevokeError(null)
                              setRevokingInvitation(inv)
                            }}
                            className="font-medium text-[#B91C1C] hover:underline"
                          >
                            Revoke
                          </button>
                        ) : isPending && managerInviteBlocked ? (
                          <span className="text-[11px] text-[#9CA3AF]">
                            Owner required
                          </span>
                        ) : (
                          <span className="text-[#9CA3AF]">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-[#E5E7EB] px-4 py-2.5 text-xs text-[#6B7280]">
              <span>
                Page {pagination.page} of {pagination.totalPages} (
                {pagination.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasNext}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(revokingInvitation)}
        title={`Revoke invitation for ${revokingInvitation?.invitedPhone ?? ''}?`}
        description="Once revoked, this invitation token can no longer be accepted."
        confirmLabel="Revoke invitation"
        isLoading={revokeMutation.isPending}
        errorMessage={revokeError}
        onCancel={() => setRevokingInvitation(null)}
        onConfirm={handleConfirmRevoke}
      />
    </div>
  )
}
