import { useState, type FormEvent } from 'react'
import { AlertCircle } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import { StaffRoleAndOverrideFields } from '@/features/staff/components/StaffRoleAndOverrideFields'
import { useAddBranchStaffMutation } from '@/features/staff/hooks/useStaffQueries'
import {
  deriveBusinessRoleFromQueueRoles,
  validateDirectAddIdentifier,
} from '@/features/staff/utils/staffConfig'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'
import type { QueueStaffRole } from '@/types/auth'
import type { StaffPermissionOverride } from '@/types/staff'

export interface AddStaffPanelProps {
  businessId: string
  branchId: string
  branchName: string
  isOwnerWorkspace: boolean
  isSuspended: boolean
  onClose: () => void
  onAdded: (staffId: string) => void
}

export function AddStaffPanel({
  businessId,
  branchId,
  branchName,
  isOwnerWorkspace,
  isSuspended,
  onClose,
  onAdded,
}: AddStaffPanelProps) {
  const { showToast } = useToast()
  const addMutation = useAddBranchStaffMutation(businessId, branchId)

  const [lookupMode, setLookupMode] = useState<'phone' | 'userId'>('phone')
  const [identifier, setIdentifier] = useState('')
  const [roles, setRoles] = useState<QueueStaffRole[]>(['SERVICE_STAFF'])
  const [permissionOverrides, setPermissionOverrides] = useState<
    StaffPermissionOverride[]
  >([])
  const [reason, setReason] = useState('')
  const [identifierError, setIdentifierError] = useState<string | null>(null)
  const [apiError, setApiError] = useState<string | null>(null)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (addMutation.isPending || isSuspended) {
      return
    }

    const validationError = validateDirectAddIdentifier(lookupMode, identifier)
    if (validationError) {
      setIdentifierError(validationError)
      return
    }

    setIdentifierError(null)
    setApiError(null)
    const trimmed = identifier.trim()

    try {
      const created = await addMutation.mutateAsync({
        ...(lookupMode === 'phone' ? { phone: trimmed } : { userId: trimmed }),
        businessRole: deriveBusinessRoleFromQueueRoles(roles),
        roles,
        permissionOverrides,
        reason: reason.trim() ? reason.trim() : null,
      })
      showToast({
        title: 'Staff member added',
        description: `${created.user.fullName} added to ${branchName}.`,
        tone: 'success',
      })
      onAdded(created.branchStaffId)
    } catch (error) {
      setApiError(normalizeApiError(error).message)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-lg border border-[#E5E7EB] bg-white p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Add existing user to {branchName}
          </h3>
          <p className="text-xs text-[#6B7280]">
            Assigns an already-registered active FLOWGUARD user directly to this branch.
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium text-[#4B5563]">Lookup by:</span>
        <button
          type="button"
          onClick={() => {
            setLookupMode('phone')
            setIdentifier('')
            setIdentifierError(null)
          }}
          className={`rounded px-2.5 py-1 font-medium ${
            lookupMode === 'phone'
              ? 'bg-[#2563EB] text-white'
              : 'border border-[#D1D5DB] bg-white text-[#4B5563]'
          }`}
        >
          Phone number
        </button>
        <button
          type="button"
          onClick={() => {
            setLookupMode('userId')
            setIdentifier('')
            setIdentifierError(null)
          }}
          className={`rounded px-2.5 py-1 font-medium ${
            lookupMode === 'userId'
              ? 'bg-[#2563EB] text-white'
              : 'border border-[#D1D5DB] bg-white text-[#4B5563]'
          }`}
        >
          User ID (UUID)
        </button>
      </div>

      <Input
        label={
          lookupMode === 'phone' ? 'Registered user phone' : 'Registered user UUID'
        }
        required
        value={identifier}
        disabled={isSuspended || addMutation.isPending}
        placeholder={
          lookupMode === 'phone'
            ? '9876543210'
            : '00000000-0000-4000-8000-000000000000'
        }
        onChange={(event) => {
          setIdentifier(event.target.value)
          setIdentifierError(null)
          setApiError(null)
        }}
        error={identifierError}
      />

      <StaffRoleAndOverrideFields
        roles={roles}
        permissionOverrides={permissionOverrides}
        canAssignBranchManager={isOwnerWorkspace}
        disabled={isSuspended || addMutation.isPending}
        onRolesChange={setRoles}
        onOverridesChange={setPermissionOverrides}
      />

      <Input
        label="Reason (optional)"
        maxLength={300}
        value={reason}
        disabled={isSuspended || addMutation.isPending}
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

      <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-3">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={isSuspended}
          isLoading={addMutation.isPending}
        >
          Add staff member
        </Button>
      </div>
    </form>
  )
}
