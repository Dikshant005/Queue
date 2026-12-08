import { useState, type FormEvent } from 'react'
import { AlertCircle, Shield, Trash2 } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { Input } from '@/components/common/Input'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { StaffRoleAndOverrideFields } from '@/features/staff/components/StaffRoleAndOverrideFields'
import {
  useRemoveBranchStaffMutation,
  useUpdateBranchStaffMutation,
} from '@/features/staff/hooks/useStaffQueries'
import { deriveBusinessRoleFromQueueRoles } from '@/features/staff/utils/staffConfig'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'
import type { QueueStaffRole } from '@/types/auth'
import type {
  BranchStaffStatus,
  ManagedBranchStaff,
  StaffPermissionOverride,
} from '@/types/staff'

export interface StaffDetailPanelProps {
  businessId: string
  branchId: string
  staff: ManagedBranchStaff
  isOwnerWorkspace: boolean
  isSuspended: boolean
  onRemoved: () => void
}

function StaffDetailForm({
  businessId,
  branchId,
  staff,
  isOwnerWorkspace,
  isSuspended,
  onRemoved,
}: StaffDetailPanelProps) {
  const { user } = useAuth()
  const { staffMemberships } = useWorkspace()
  const { showToast } = useToast()

  const updateMutation = useUpdateBranchStaffMutation(businessId, branchId)
  const removeMutation = useRemoveBranchStaffMutation(businessId, branchId)

  const [roles, setRoles] = useState<QueueStaffRole[]>(() => [...staff.roles])
  const [permissionOverrides, setPermissionOverrides] = useState<
    StaffPermissionOverride[]
  >(() => [...staff.permissionOverrides])
  const [status, setStatus] = useState<BranchStaffStatus>(staff.status)
  const [reason, setReason] = useState('')
  const [apiError, setApiError] = useState<string | null>(null)
  const [showRemoveDialog, setShowRemoveDialog] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const isSelf = user?.id === staff.user.id
  const targetIsBranchManager = staff.roles.includes('BRANCH_MANAGER')
  const blockedSelfEdit = !isOwnerWorkspace && isSelf
  const blockedManagerEdit = !isOwnerWorkspace && targetIsBranchManager
  const controlsDisabled =
    isSuspended || blockedSelfEdit || blockedManagerEdit || updateMutation.isPending

  // For the signed-in user's own branch membership, access-context exposes backend-resolved effectivePermissions.
  const selfAccessMembership = isSelf
    ? staffMemberships.find((m) => m.branchStaffId === staff.branchStaffId)
    : undefined

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (controlsDisabled) {
      return
    }
    setApiError(null)
    try {
      await updateMutation.mutateAsync({
        staffId: staff.branchStaffId,
        payload: {
          businessRole: deriveBusinessRoleFromQueueRoles(roles),
          roles,
          permissionOverrides,
          status,
          reason: reason.trim() ? reason.trim() : null,
        },
      })
      setReason('')
      showToast({
        title: 'Staff permissions updated',
        description: `${staff.user.fullName} membership saved.`,
        tone: 'success',
      })
    } catch (error) {
      setApiError(normalizeApiError(error).message)
    }
  }

  const handleConfirmRemove = async (removeReason: string) => {
    if (removeMutation.isPending || isSuspended || blockedSelfEdit || blockedManagerEdit) {
      return
    }
    setRemoveError(null)
    try {
      const result = await removeMutation.mutateAsync({
        staffId: staff.branchStaffId,
        reason: removeReason.trim() ? removeReason.trim() : null,
      })
      setShowRemoveDialog(false)
      showToast({
        title:
          result.removalMode === 'REVOKED'
            ? 'Staff access revoked'
            : 'Staff member removed',
        description:
          result.removalMode === 'REVOKED'
            ? 'Membership marked removed while preserving historical audit records.'
            : `${staff.user.fullName} removed from this branch.`,
        tone: 'success',
      })
      onRemoved()
    } catch (error) {
      setRemoveError(normalizeApiError(error).message)
    }
  }

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[#0A0A0B]">
              {staff.user.fullName}
            </h3>
            <Badge tone={staff.status === 'active' ? 'success' : 'neutral'}>
              {staff.status}
            </Badge>
            <Badge tone="neutral">{staff.businessRole}</Badge>
          </div>
          <p className="mt-1 font-mono text-xs text-[#6B7280]">
            {staff.user.phone} · User status: {staff.user.status}
          </p>
        </div>

        <Button
          type="button"
          variant="danger"
          size="sm"
          disabled={isSuspended || blockedSelfEdit || blockedManagerEdit}
          onClick={() => {
            setRemoveError(null)
            setShowRemoveDialog(true)
          }}
          leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          Remove staff
        </Button>
      </div>

      {(blockedSelfEdit || blockedManagerEdit) && (
        <div
          role="status"
          className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#B45309]"
        >
          {blockedSelfEdit
            ? 'Branch managers cannot modify or remove their own staff membership.'
            : 'Only a business owner can modify or remove a Branch Manager.'}
        </div>
      )}

      <div className="space-y-2 rounded-md border border-[#E5E7EB] bg-[#F7F8FA] p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0A0A0B]">
          <Shield className="h-3.5 w-3.5 text-[#2563EB]" aria-hidden="true" />
          <span>Current Backend Roles &amp; Explicit Overrides</span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {staff.roles.length > 0 ? (
            staff.roles.map((role) => (
              <Badge key={role} tone="info">
                Role: {role}
              </Badge>
            ))
          ) : (
            <Badge tone="neutral">No active roles</Badge>
          )}

          {staff.permissionOverrides.map((item) => (
            <Badge
              key={item.permission}
              tone={item.granted ? 'success' : 'danger'}
            >
              {item.granted ? `+ ${item.permission}` : `- ${item.permission}`}
            </Badge>
          ))}
        </div>

        {selfAccessMembership ? (
          <div className="pt-2 border-t border-[#E5E7EB]">
            <p className="text-[11px] font-medium text-[#4B5563]">
              Your backend-resolved effective permissions (
              {selfAccessMembership.effectivePermissions.length}):
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {selfAccessMembership.effectivePermissions.map((perm) => (
                <Badge key={perm} tone="neutral">
                  {perm}
                </Badge>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-[#6B7280]">
            The staff directory API returns assigned roles and explicit permission overrides; effective permissions are enforced server-side.
          </p>
        )}
      </div>

      <form onSubmit={handleSave} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="staff-membership-status"
            className="block text-xs font-medium text-[#0A0A0B]"
          >
            Membership status
          </label>
          <select
            id="staff-membership-status"
            value={status}
            disabled={controlsDisabled}
            onChange={(event) =>
              setStatus(event.target.value as BranchStaffStatus)
            }
            className="h-9 w-full rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none disabled:bg-[#F7F8FA]"
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <StaffRoleAndOverrideFields
          roles={roles}
          permissionOverrides={permissionOverrides}
          canAssignBranchManager={isOwnerWorkspace}
          disabled={controlsDisabled}
          onRolesChange={setRoles}
          onOverridesChange={setPermissionOverrides}
        />

        <Input
          label="Change reason (optional)"
          maxLength={300}
          value={reason}
          disabled={controlsDisabled}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Optional audit log note"
        />

        {apiError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{apiError}</span>
          </div>
        )}

        <div className="flex justify-end border-t border-[#E5E7EB] pt-3">
          <Button
            type="submit"
            disabled={controlsDisabled}
            isLoading={updateMutation.isPending}
          >
            Save role &amp; permissions
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={showRemoveDialog}
        title={`Remove ${staff.user.fullName}?`}
        description="This removes active branch access immediately, deletes branch schedules/service qualifications, and revokes active roles (historical audit records are preserved if present). Removal is blocked if the staff member has active queue entries or future confirmed appointments."
        confirmLabel="Remove staff member"
        showReasonInput
        reasonLabel="Removal reason (optional)"
        isLoading={removeMutation.isPending}
        errorMessage={removeError}
        onCancel={() => setShowRemoveDialog(false)}
        onConfirm={handleConfirmRemove}
      />
    </div>
  )
}

export function StaffDetailPanel(props: StaffDetailPanelProps) {
  const stateKey = `${props.staff.branchStaffId}-${props.staff.status}-${props.staff.roles.join(',')}-${JSON.stringify(props.staff.permissionOverrides)}`
  return <StaffDetailForm key={stateKey} {...props} />
}
