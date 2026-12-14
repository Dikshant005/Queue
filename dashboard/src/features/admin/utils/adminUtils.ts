import type { BadgeTone } from '@/components/common/Badge'
import { ApiError } from '@/lib/api/errors'
import type { PlatformAdminAuditAction } from '@/types/admin'
import type { BusinessVerificationStatus } from '@/types/business'

export const VERIFICATION_STATUS_OPTIONS: readonly BusinessVerificationStatus[] = [
  'PENDING_REVIEW',
  'DRAFT',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
]

export const AUDIT_ACTION_OPTIONS: readonly PlatformAdminAuditAction[] = [
  'VERIFICATION_APPROVED',
  'VERIFICATION_REJECTED',
  'BUSINESS_SUSPENDED',
  'BUSINESS_REINSTATED',
  'ADMIN_PROVISIONED',
  'ADMIN_REVOKED',
]

const MISSING_REQUIREMENT_LABELS: Record<string, string> = {
  BUSINESS_NAME: 'Business name (minimum 2 characters)',
  BUSINESS_CATEGORY: 'At least one business category',
  ACTIVE_BRANCH: 'At least one active branch',
  CATALOG_SERVICE: 'At least one catalog service',
  ACTIVE_BRANCH_SERVICE: 'At least one service assigned to an active branch',
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const SENSITIVE_METADATA_KEY_PATTERN = /(token|secret|password|hash|otp|phone)/i

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim())
}

export function formatMissingRequirement(code: string): string {
  return MISSING_REQUIREMENT_LABELS[code] ?? code
}

export function getVerificationBadgeTone(
  status: BusinessVerificationStatus,
): BadgeTone {
  switch (status) {
    case 'APPROVED':
      return 'success'
    case 'PENDING_REVIEW':
      return 'warning'
    case 'REJECTED':
    case 'SUSPENDED':
      return 'danger'
    case 'DRAFT':
    default:
      return 'neutral'
  }
}

export function getOperationalBadgeTone(status: string): BadgeTone {
  return status === 'active' ? 'info' : 'neutral'
}

export function getAuditActionBadgeTone(
  action: PlatformAdminAuditAction,
): BadgeTone {
  switch (action) {
    case 'VERIFICATION_APPROVED':
    case 'BUSINESS_REINSTATED':
    case 'ADMIN_PROVISIONED':
      return 'success'
    case 'VERIFICATION_REJECTED':
    case 'BUSINESS_SUSPENDED':
    case 'ADMIN_REVOKED':
      return 'danger'
    default:
      return 'neutral'
  }
}

export function formatAdminDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—'
  }
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) {
    return '—'
  }
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed)
}

export function formatAdminErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (error instanceof ApiError) {
    if (error.code === 'BUSINESS_PROFILE_INCOMPLETE') {
      const items = error.missingRequirements?.map(formatMissingRequirement)
      return items && items.length > 0
        ? `Cannot approve business: profile setup is incomplete (${items.join('; ')}).`
        : 'Cannot approve business: required profile, category, active branch, or branch-service setup is incomplete.'
    }
    if (error.code === 'INVALID_VERIFICATION_TRANSITION') {
      return error.currentStatus
        ? `Action is not valid in the business's current verification status (${error.currentStatus}).`
        : 'This verification or lifecycle transition is invalid for the current business status.'
    }
    if (error.code === 'BUSINESS_HAS_ACTIVE_QUEUE_SESSION') {
      return 'Cannot suspend business while one or more branches have an open queue session.'
    }
    if (error.code === 'BUSINESS_HAS_ACTIVE_QUEUE_ENTRIES') {
      return 'Cannot suspend business while active queue entries are still open.'
    }
    if (error.code === 'BUSINESS_HAS_FUTURE_APPOINTMENTS') {
      return 'Cannot suspend business while future confirmed appointments remain.'
    }
    return error.message
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message
  }
  return fallback
}

export function formatAuditMetadataEntries(
  metadata: Record<string, unknown> | null,
): Array<{ key: string; value: string }> {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return []
  }

  return Object.entries(metadata)
    .filter(
      ([key, value]) =>
        !SENSITIVE_METADATA_KEY_PATTERN.test(key) &&
        value !== undefined &&
        value !== null,
    )
    .map(([key, value]) => ({
      key,
      value:
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
          ? String(value)
          : JSON.stringify(value),
    }))
}
