import type { QueuePermission, QueueStaffRole } from '@/types/auth'
import type { BusinessStaffRoleName } from '@/types/staff'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const INDIA_MOBILE_REGEX = /^[6-9]\d{9}$/
const E164_MOBILE_REGEX = /^\+[1-9]\d{6,14}$/
const LOOKUP_PHONE_MIN = 6
const LOOKUP_PHONE_MAX = 120

export const STAFF_ROLE_OPTIONS: ReadonlyArray<{
  value: QueueStaffRole
  label: string
  description: string
  ownerOnly: boolean
}> = [
  {
    value: 'BRANCH_MANAGER',
    label: 'Branch Manager',
    description:
      'Grants full branch management, queue, appointment, review, and staff management permissions (except owner-only branch/catalog creation).',
    ownerOnly: true,
  },
  {
    value: 'QUEUE_OPERATOR',
    label: 'Queue Operator',
    description:
      'Manages queue sessions, lanes, request approvals/declines, token issuance, calling, skipping, and presence confirmation.',
    ownerOnly: false,
  },
  {
    value: 'SERVICE_STAFF',
    label: 'Service Staff',
    description: 'Executes assigned customer queue and appointment services.',
    ownerOnly: false,
  },
]

export const OVERRIDABLE_QUEUE_PERMISSIONS: ReadonlyArray<{
  permission: Exclude<QueuePermission, 'MANAGE_CAPACITY'>
  label: string
}> = [
  { permission: 'MANAGE_SESSIONS', label: 'Manage queue sessions' },
  { permission: 'MANAGE_LANES', label: 'Manage queue lanes' },
  { permission: 'REVIEW_REQUESTS', label: 'Review queue requests' },
  { permission: 'APPROVE_REQUESTS', label: 'Approve queue requests' },
  { permission: 'DECLINE_REQUESTS', label: 'Decline queue requests' },
  { permission: 'CALL_TOKENS', label: 'Call tokens' },
  { permission: 'ISSUE_TOKENS', label: 'Issue tokens' },
  { permission: 'SKIP_TOKENS', label: 'Skip tokens' },
  { permission: 'CONFIRM_PRESENCE', label: 'Confirm customer presence' },
  { permission: 'ASSIGN_STAFF', label: 'Assign staff' },
  { permission: 'REASSIGN_STAFF', label: 'Reassign staff' },
  { permission: 'EXECUTE_SERVICE', label: 'Execute service' },
  { permission: 'CANCEL_ENTRIES', label: 'Cancel queue entries' },
  { permission: 'CHECK_IN_APPOINTMENTS', label: 'Check in appointments' },
  { permission: 'MANAGE_APPOINTMENTS', label: 'Manage appointments' },
  { permission: 'MANAGE_REVIEWS', label: 'Manage reviews & responses' },
]

export function deriveBusinessRoleFromQueueRoles(
  roles: readonly QueueStaffRole[],
): BusinessStaffRoleName {
  if (roles.includes('BRANCH_MANAGER')) {
    return 'manager'
  }
  if (roles.includes('QUEUE_OPERATOR')) {
    return 'operator'
  }
  return 'staff'
}

export function validateDirectAddIdentifier(
  mode: 'phone' | 'userId',
  value: string,
): string | null {
  const trimmed = value.trim()
  if (!trimmed) {
    return mode === 'phone'
      ? 'Registered user phone number is required.'
      : 'User UUID is required.'
  }
  if (mode === 'phone') {
    if (trimmed.length < LOOKUP_PHONE_MIN || trimmed.length > LOOKUP_PHONE_MAX) {
      return 'Phone lookup must be 6 to 120 characters.'
    }
    return null
  }
  if (!UUID_REGEX.test(trimmed)) {
    return 'Enter a valid user UUID.'
  }
  return null
}

export function validateInvitationPhone(phone: string): string | null {
  const trimmed = phone.trim()
  if (!trimmed) {
    return 'Phone number is required.'
  }
  if (
    !INDIA_MOBILE_REGEX.test(trimmed) &&
    !E164_MOBILE_REGEX.test(trimmed)
  ) {
    return 'Enter a 10-digit Indian mobile number or E.164 phone (e.g. +919876543210).'
  }
  return null
}

export function validateInvitationExpiryHours(rawValue: string): string | null {
  const parsed = Number(rawValue)
  if (!rawValue.trim() || !Number.isInteger(parsed) || parsed < 1 || parsed > 168) {
    return 'Expiry must be a whole number between 1 and 168 hours.'
  }
  return null
}
