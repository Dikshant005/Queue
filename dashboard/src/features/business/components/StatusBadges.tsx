import { Badge } from '@/components/common/Badge'
import type { BusinessVerificationStatus } from '@/types/business'

function verificationStatusTone(
  status: BusinessVerificationStatus,
): 'neutral' | 'warning' | 'success' | 'danger' {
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

export function VerificationStatusBadge({
  status,
}: {
  status: BusinessVerificationStatus
}) {
  return <Badge tone={verificationStatusTone(status)}>{status}</Badge>
}

export function OperationalStatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={status === 'active' ? 'info' : 'neutral'}>{status}</Badge>
  )
}
