import { useState } from 'react'
import {
  Clock,
  PauseCircle,
  Play,
  RefreshCw,
  Settings2,
  Square,
} from 'lucide-react'
import { Badge, type BadgeTone } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import type {
  BranchQueueConfigurationResponse,
  BranchQueueInformation,
} from '@/types/queue'

export interface SessionOverviewBarProps {
  branchName: string
  configData: BranchQueueConfigurationResponse | undefined
  publicData: BranchQueueInformation | undefined
  canReadConfig: boolean
  canManageSessions: boolean
  canManageCapacity: boolean
  autoRefresh: boolean
  isFetching: boolean
  isSessionMutating: boolean
  lastUpdatedAt: Date | null
  onToggleAutoRefresh: () => void
  onRefreshNow: () => void
  onSessionAction: (
    action: 'open' | 'stop-incoming' | 'resume-incoming' | 'close',
    reason?: string,
  ) => Promise<void>
  onOpenConfigModal: () => void
}

function getSessionStatusBadge(
  sessionStatus: string | null | undefined,
  hasConfig: boolean,
): { label: string; tone: BadgeTone } {
  if (!hasConfig) {
    return { label: 'NOT CONFIGURED', tone: 'warning' }
  }
  if (sessionStatus === 'open') {
    return { label: 'OPEN', tone: 'success' }
  }
  if (sessionStatus === 'stopping_incoming') {
    return { label: 'STOPPING INCOMING', tone: 'warning' }
  }
  return { label: 'NO ACTIVE SESSION', tone: 'neutral' }
}

function formatUpdatedClock(value: Date | null): string {
  if (!value) {
    return 'Not synced yet'
  }
  return value.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function SessionOverviewBar({
  branchName,
  configData,
  publicData,
  canReadConfig,
  canManageSessions,
  canManageCapacity,
  autoRefresh,
  isFetching,
  isSessionMutating,
  lastUpdatedAt,
  onToggleAutoRefresh,
  onRefreshNow,
  onSessionAction,
  onOpenConfigModal,
}: SessionOverviewBarProps) {
  const [confirmAction, setConfirmAction] = useState<
    'stop-incoming' | 'close' | null
  >(null)

  const activeSessionStatus =
    configData?.activeSession?.status ?? publicData?.session?.status ?? null
  const operatingModel =
    configData?.configuration?.operatingModel ??
    publicData?.branch.operatingModel ??
    null
  const hasConfig = Boolean(configData?.configuration) ||
    publicData?.configurationStatus === 'CONFIGURED'

  const sessionLanes = configData?.activeSession?.sessionLanes ?? []
  const publicLanes = publicData?.lanes ?? []

  const totalWaiting = publicLanes.reduce(
    (sum, lane) => sum + lane.waitingCount,
    0,
  )
  const totalCalled = publicLanes.reduce(
    (sum, lane) => sum + lane.calledCount,
    0,
  )
  const totalServing = publicLanes.reduce(
    (sum, lane) => sum + lane.currentlyServing.length,
    0,
  )
  const totalReserved = sessionLanes.reduce(
    (sum, lane) => sum + lane.reservedCount,
    0,
  )
  const totalCapacity = sessionLanes.reduce(
    (sum, lane) => sum + lane.capacity,
    0,
  )

  const statusBadge = getSessionStatusBadge(
    activeSessionStatus,
    canReadConfig ? Boolean(configData?.configuration) : hasConfig,
  )

  const handleConfirmedSessionAction = async (reasonText: string) => {
    if (!confirmAction) {
      return
    }
    const pendingAction = confirmAction
    const reasonValue = reasonText.trim() || undefined
    await onSessionAction(pendingAction, reasonValue)
    setConfirmAction(null)
  }

  return (
    <section
      aria-label="Queue session overview"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[#0A0A0B]">
              {branchName} Queue Session
            </h2>
            <Badge tone={statusBadge.tone}>{statusBadge.label}</Badge>
            {operatingModel && (
              <Badge tone="info">{operatingModel} MODEL</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
            {configData?.configuration && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Closes{' '}
                <span className="font-mono text-[#0A0A0B]">
                  {configData.configuration.closingTime ?? '--:--'}
                </span>{' '}
                ({configData.configuration.timezone})
              </span>
            )}
            <span className="font-mono text-[11px] text-[#6B7280]">
              Last updated: {formatUpdatedClock(lastUpdatedAt)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onToggleAutoRefresh}
          >
            {autoRefresh ? 'Auto-poll: 10s' : 'Auto-poll: Paused'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onRefreshNow}
            isLoading={isFetching}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </Button>
          {canManageCapacity && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onOpenConfigModal}
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Configure queue
            </Button>
          )}
          {canManageSessions && !activeSessionStatus && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={isSessionMutating}
              disabled={!configData?.configuration}
              onClick={() => void onSessionAction('open')}
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Open session
            </Button>
          )}
          {canManageSessions && activeSessionStatus === 'open' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSessionMutating}
              onClick={() => setConfirmAction('stop-incoming')}
            >
              <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Stop incoming
            </Button>
          )}
          {canManageSessions &&
            activeSessionStatus === 'stopping_incoming' && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                isLoading={isSessionMutating}
                onClick={() => void onSessionAction('resume-incoming')}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Resume incoming
              </Button>
            )}
          {canManageSessions && Boolean(activeSessionStatus) && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={isSessionMutating}
              onClick={() => setConfirmAction('close')}
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              Close session
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#F3F4F6] pt-3 sm:grid-cols-4">
        <div className="rounded-md bg-[#F8FAFC] px-3 py-2">
          <p className="text-[11px] font-medium text-[#6B7280]">Waiting</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#0A0A0B]">
            {publicData ? totalWaiting : '--'}
          </p>
        </div>
        <div className="rounded-md bg-[#F8FAFC] px-3 py-2">
          <p className="text-[11px] font-medium text-[#6B7280]">Called</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#D97706]">
            {publicData ? totalCalled : '--'}
          </p>
        </div>
        <div className="rounded-md bg-[#F8FAFC] px-3 py-2">
          <p className="text-[11px] font-medium text-[#6B7280]">In service</p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#2563EB]">
            {publicData ? totalServing : '--'}
          </p>
        </div>
        <div className="rounded-md bg-[#F8FAFC] px-3 py-2">
          <p className="text-[11px] font-medium text-[#6B7280]">
            Reserved / Capacity
          </p>
          <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-[#0A0A0B]">
            {sessionLanes.length > 0 ? `${totalReserved} / ${totalCapacity}` : '--'}
          </p>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'close'
            ? 'Close active queue session?'
            : 'Stop incoming queue requests?'
        }
        description={
          confirmAction === 'close'
            ? 'Closing ends the current queue session. Backend requires all pending, waiting, called, ready, and in-service entries to be resolved first.'
            : 'Customers can no longer submit new queue join requests, while existing waiting and in-service entries continue normally.'
        }
        confirmLabel={
          confirmAction === 'close' ? 'Close session' : 'Stop incoming'
        }
        confirmVariant={confirmAction === 'close' ? 'danger' : 'primary'}
        showReasonInput
        isLoading={isSessionMutating}
        onCancel={() => setConfirmAction(null)}
        onConfirm={(reasonText) => void handleConfirmedSessionAction(reasonText)}
      />
    </section>
  )
}
