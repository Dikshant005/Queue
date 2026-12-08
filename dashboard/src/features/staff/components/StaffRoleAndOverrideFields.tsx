import {
  OVERRIDABLE_QUEUE_PERMISSIONS,
  STAFF_ROLE_OPTIONS,
} from '@/features/staff/utils/staffConfig'
import type { QueuePermission, QueueStaffRole } from '@/types/auth'
import type { StaffPermissionOverride } from '@/types/staff'

export interface StaffRoleAndOverrideFieldsProps {
  roles: QueueStaffRole[]
  permissionOverrides: StaffPermissionOverride[]
  canAssignBranchManager: boolean
  disabled?: boolean
  onRolesChange: (nextRoles: QueueStaffRole[]) => void
  onOverridesChange: (nextOverrides: StaffPermissionOverride[]) => void
}

type OverrideChoice = 'inherit' | 'grant' | 'revoke'

export function StaffRoleAndOverrideFields({
  roles,
  permissionOverrides,
  canAssignBranchManager,
  disabled = false,
  onRolesChange,
  onOverridesChange,
}: StaffRoleAndOverrideFieldsProps) {
  const overrideMap = new Map<QueuePermission, boolean>(
    permissionOverrides.map((item) => [item.permission, item.granted]),
  )

  const toggleRole = (role: QueueStaffRole) => {
    if (roles.includes(role)) {
      onRolesChange(roles.filter((r) => r !== role))
    } else {
      onRolesChange([...roles, role])
    }
  }

  const handleOverrideChange = (
    permission: Exclude<QueuePermission, 'MANAGE_CAPACITY'>,
    choice: OverrideChoice,
  ) => {
    const filtered = permissionOverrides.filter(
      (item) => item.permission !== permission,
    )
    if (choice === 'inherit') {
      onOverridesChange(filtered)
      return
    }
    onOverridesChange([
      ...filtered,
      { permission, granted: choice === 'grant' },
    ])
  }

  const visibleRoleOptions = STAFF_ROLE_OPTIONS.filter(
    (option) => canAssignBranchManager || !option.ownerOnly,
  )

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-medium text-[#0A0A0B]">
          Branch roles
        </p>
        {!canAssignBranchManager && (
          <p className="text-[11px] text-[#6B7280]">
            Branch Manager assignment is restricted to business owners.
          </p>
        )}
        <div className="space-y-2">
          {visibleRoleOptions.map((option) => {
            const checked = roles.includes(option.value)
            return (
              <label
                key={option.value}
                className="flex items-start gap-2.5 rounded-md border border-[#E5E7EB] bg-white px-3 py-2.5 text-xs hover:bg-[#FAFAFB] cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleRole(option.value)}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <div className="min-w-0">
                  <div className="font-medium text-[#0A0A0B]">
                    {option.label}{' '}
                    <span className="font-mono text-[10px] text-[#6B7280]">
                      ({option.value})
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#6B7280]">
                    {option.description}
                  </p>
                </div>
              </label>
            )
          })}
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#0A0A0B]">
            Permission overrides
          </p>
          <span className="text-[11px] text-[#6B7280]">
            Explicit grants/revocations applied on top of role defaults by backend
          </span>
        </div>

        <div className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-[11px] text-[#4B5563]">
          <strong className="font-medium text-[#0A0A0B]">MANAGE_CAPACITY</strong>{' '}
          cannot be overridden per staff member; it is derived exclusively from Business Ownership or Branch Manager role.
        </div>

        <div className="max-h-60 overflow-y-auto rounded-md border border-[#E5E7EB] divide-y divide-[#E5E7EB] bg-white">
          {OVERRIDABLE_QUEUE_PERMISSIONS.map(({ permission, label }) => {
            const current = overrideMap.get(permission)
            const choice: OverrideChoice =
              current === true ? 'grant' : current === false ? 'revoke' : 'inherit'

            return (
              <div
                key={permission}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-[#0A0A0B]">{label}</span>
                  <span className="ml-1.5 font-mono text-[10px] text-[#6B7280]">
                    {permission}
                  </span>
                </div>
                <select
                  aria-label={`Override for ${permission}`}
                  value={choice}
                  disabled={disabled}
                  onChange={(event) =>
                    handleOverrideChange(
                      permission,
                      event.target.value as OverrideChoice,
                    )
                  }
                  className="h-7 rounded border border-[#D1D5DB] bg-white px-2 text-[11px] text-[#0A0A0B] focus:border-[#2563EB] focus:outline-none disabled:bg-[#F7F8FA]"
                >
                  <option value="inherit">Inherit from role</option>
                  <option value="grant">Explicitly grant</option>
                  <option value="revoke">Explicitly revoke</option>
                </select>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
