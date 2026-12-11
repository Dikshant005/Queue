import { useState, type FormEvent } from 'react'
import {
  Layers,
  Megaphone,
  Pause,
  Play,
  Sliders,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import type {
  BranchQueueConfigurationResponse,
  BranchQueueInformation,
  BranchQueuePublicLane,
  ConfiguredQueueLane,
} from '@/types/queue'

export interface LaneOperationsGridProps {
  configData: BranchQueueConfigurationResponse | undefined
  publicData: BranchQueueInformation | undefined
  canManageLanes: boolean
  canManageCapacity: boolean
  canCallTokens: boolean
  callingLaneId: string | null
  pausingLaneId: string | null
  updatingCapacityLaneId: string | null
  onCallNext: (laneId: string) => Promise<void>
  onPauseLane: (laneId: string, reason?: string) => Promise<void>
  onResumeLane: (laneId: string, reason?: string) => Promise<void>
  onUpdateCapacity: (
    laneId: string,
    capacity: number,
    reason: string,
  ) => Promise<void>
}

interface LaneDisplayRow {
  id: string | null
  name: string
  kind: 'VISIT' | 'TASK'
  tokenPrefix: string | null
  isActive: boolean
  isPaused: boolean
  acceptsNewRequests: boolean | null
  capacity: number
  reservedCount: number | null
  waitingCount: number | null
  calledCount: number | null
  currentlyServing: string[]
  serviceName: string | null
}

function matchPublicLane(
  configured: ConfiguredQueueLane,
  publicLanes: BranchQueuePublicLane[],
): BranchQueuePublicLane | undefined {
  return publicLanes.find(
    (pub) =>
      pub.type === configured.kind &&
      (configured.name ? pub.name === configured.name : true),
  )
}

export function LaneOperationsGrid({
  configData,
  publicData,
  canManageLanes,
  canManageCapacity,
  canCallTokens,
  callingLaneId,
  pausingLaneId,
  updatingCapacityLaneId,
  onCallNext,
  onPauseLane,
  onResumeLane,
  onUpdateCapacity,
}: LaneOperationsGridProps) {
  const [pauseTarget, setPauseTarget] = useState<{
    laneId: string
    laneName: string
  } | null>(null)
  const [pauseReason, setPauseReason] = useState('')
  const [capacityTarget, setCapacityTarget] = useState<{
    laneId: string
    laneName: string
    currentCapacity: number
    reservedCount: number | null
  } | null>(null)
  const [newCapacity, setNewCapacity] = useState('')
  const [capacityReason, setCapacityReason] = useState('')
  const [capacityError, setCapacityError] = useState<string | null>(null)

  const sessionLaneMap = new Map(
    (configData?.activeSession?.sessionLanes ?? []).map((sl) => [sl.laneId, sl]),
  )
  const publicLanes = publicData?.lanes ?? []

  const laneRows: LaneDisplayRow[] = configData
    ? configData.lanes.map((lane) => {
        const sessionLane = sessionLaneMap.get(lane.id)
        const pub = matchPublicLane(lane, publicLanes)
        return {
          id: lane.id,
          name: lane.name ?? (lane.kind === 'VISIT' ? 'Visit Lane' : 'Service Lane'),
          kind: lane.kind,
          tokenPrefix: sessionLane?.tokenPrefix ?? lane.tokenPrefix,
          isActive: lane.isActive,
          isPaused: sessionLane?.isPaused ?? pub?.paused ?? false,
          acceptsNewRequests: pub?.acceptsNewRequests ?? null,
          capacity: sessionLane?.capacity ?? pub?.capacity ?? lane.capacity,
          reservedCount: sessionLane?.reservedCount ?? null,
          waitingCount: pub?.waitingCount ?? null,
          calledCount: pub?.calledCount ?? null,
          currentlyServing: pub?.currentlyServing ?? [],
          serviceName: pub?.service?.name ?? null,
        }
      })
    : publicLanes.map((pub, idx) => ({
        id: null,
        name: pub.name ?? `Lane ${idx + 1}`,
        kind: pub.type,
        tokenPrefix: null,
        isActive: pub.active,
        isPaused: pub.paused,
        acceptsNewRequests: pub.acceptsNewRequests,
        capacity: pub.capacity,
        reservedCount: Math.max(0, pub.capacity - pub.availableCapacity),
        waitingCount: pub.waitingCount,
        calledCount: pub.calledCount,
        currentlyServing: pub.currentlyServing,
        serviceName: pub.service?.name ?? null,
      }))

  const hasActiveSession = Boolean(
    configData?.activeSession ?? publicData?.session,
  )

  const handlePauseSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!pauseTarget) {
      return
    }
    await onPauseLane(pauseTarget.laneId, pauseReason.trim() || undefined)
    setPauseTarget(null)
    setPauseReason('')
  }

  const handleCapacitySubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!capacityTarget) {
      return
    }
    setCapacityError(null)
    const cap = Number(newCapacity)
    if (!Number.isInteger(cap) || cap < 0 || cap > 10000) {
      setCapacityError('Capacity must be a whole number from 0 to 10000.')
      return
    }
    if (
      capacityTarget.reservedCount !== null &&
      cap < capacityTarget.reservedCount
    ) {
      setCapacityError(
        `Capacity cannot be below currently reserved slots (${capacityTarget.reservedCount}).`,
      )
      return
    }
    if (!capacityReason.trim()) {
      setCapacityError('Audit reason is required when changing capacity.')
      return
    }
    await onUpdateCapacity(capacityTarget.laneId, cap, capacityReason.trim())
    setCapacityTarget(null)
    setNewCapacity('')
    setCapacityReason('')
  }

  return (
    <section
      aria-label="Queue lanes"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#0A0A0B]">
            Queue Lanes & Calling
          </h3>
          <p className="text-xs text-[#6B7280]">
            Monitor waiting load, pause/resume intake, adjust capacity, and
            call next FIFO tokens.
          </p>
        </div>
        {!configData && publicLanes.length > 0 && (
          <Badge tone="neutral">Read-only lane summary</Badge>
        )}
      </div>

      {laneRows.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No queue lanes configured"
          description="Configure VISIT or TASK lanes for this branch before opening a queue session."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {laneRows.map((lane, idx) => {
            const laneKey = lane.id ?? `${lane.name}-${idx}`
            return (
              <div
                key={laneKey}
                className="flex flex-col justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#0A0A0B]">
                          {lane.name}
                        </span>
                        <Badge tone="info">{lane.kind}</Badge>
                        {lane.tokenPrefix && (
                          <Badge tone="neutral">
                            Prefix {lane.tokenPrefix}
                          </Badge>
                        )}
                      </div>
                      {lane.serviceName && (
                        <p className="mt-0.5 text-[11px] text-[#6B7280]">
                          Service: {lane.serviceName}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!lane.isActive ? (
                        <Badge tone="neutral">Inactive</Badge>
                      ) : lane.isPaused ? (
                        <Badge tone="warning">Paused</Badge>
                      ) : hasActiveSession ? (
                        <Badge tone="success">Active</Badge>
                      ) : (
                        <Badge tone="neutral">Idle</Badge>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-2 text-center">
                    <div>
                      <p className="text-[10px] font-medium uppercase text-[#6B7280]">
                        Reserved / Cap
                      </p>
                      <p className="font-mono text-xs font-semibold tabular-nums text-[#0A0A0B]">
                        {lane.reservedCount !== null
                          ? `${lane.reservedCount} / ${lane.capacity}`
                          : lane.capacity}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium uppercase text-[#6B7280]">
                        Waiting
                      </p>
                      <p className="font-mono text-xs font-semibold tabular-nums text-[#0A0A0B]">
                        {lane.waitingCount ?? '--'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-medium uppercase text-[#6B7280]">
                        Called
                      </p>
                      <p className="font-mono text-xs font-semibold tabular-nums text-[#D97706]">
                        {lane.calledCount ?? '--'}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[#6B7280]">
                      Serving:
                    </span>
                    {lane.currentlyServing.length === 0 ? (
                      <span className="text-[11px] text-[#9CA3AF]">None</span>
                    ) : (
                      lane.currentlyServing.map((tokenDisplay) => (
                        <Badge key={tokenDisplay} tone="info">
                          {tokenDisplay}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>

                {lane.id && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E5E7EB] pt-2.5">
                    {canCallTokens && (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={!hasActiveSession || !lane.isActive || lane.isPaused}
                        isLoading={callingLaneId === lane.id}
                        onClick={() => void onCallNext(lane.id!)}
                      >
                        <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                        Call next
                      </Button>
                    )}

                    {canManageLanes && hasActiveSession && lane.isActive && (
                      lane.isPaused ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          isLoading={pausingLaneId === lane.id}
                          onClick={() => void onResumeLane(lane.id!)}
                        >
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          Resume lane
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={pausingLaneId === lane.id}
                          onClick={() =>
                            setPauseTarget({
                              laneId: lane.id!,
                              laneName: lane.name,
                            })
                          }
                        >
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          Pause lane
                        </Button>
                      )
                    )}

                    {canManageCapacity && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setCapacityError(null)
                          setNewCapacity(String(lane.capacity))
                          setCapacityReason('')
                          setCapacityTarget({
                            laneId: lane.id!,
                            laneName: lane.name,
                            currentCapacity: lane.capacity,
                            reservedCount: lane.reservedCount,
                          })
                        }}
                      >
                        <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                        Capacity
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {pauseTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-lane-title"
        >
          <form
            onSubmit={(e) => void handlePauseSubmit(e)}
            className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-3"
          >
            <h4
              id="pause-lane-title"
              className="text-sm font-semibold text-[#0A0A0B]"
            >
              Pause {pauseTarget.laneName}?
            </h4>
            <p className="text-xs text-[#6B7280]">
              New requests and approvals for this lane will be paused while
              existing reservations are preserved.
            </p>
            <Input
              label="Reason (optional)"
              value={pauseReason}
              onChange={(e) => setPauseReason(e.target.value)}
              placeholder="e.g. Counter break for 15 minutes"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setPauseTarget(null)
                  setPauseReason('')
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={pausingLaneId === pauseTarget.laneId}
              >
                Pause lane
              </Button>
            </div>
          </form>
        </div>
      )}

      {capacityTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="capacity-lane-title"
        >
          <form
            onSubmit={(e) => void handleCapacitySubmit(e)}
            className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-xl space-y-3"
          >
            <h4
              id="capacity-lane-title"
              className="text-sm font-semibold text-[#0A0A0B]"
            >
              Update capacity for {capacityTarget.laneName}
            </h4>
            <p className="text-xs text-[#6B7280]">
              {hasActiveSession
                ? `Updates active session capacity (${capacityTarget.reservedCount ?? 0} slots currently reserved).`
                : 'Updates default persistent lane capacity for future sessions.'}
            </p>
            <Input
              label="New capacity"
              type="number"
              min={capacityTarget.reservedCount ?? 0}
              max={10000}
              value={newCapacity}
              onChange={(e) => setNewCapacity(e.target.value)}
            />
            <Input
              label="Reason (required)"
              value={capacityReason}
              onChange={(e) => setCapacityReason(e.target.value)}
              placeholder="e.g. Opened extra counter desk"
            />
            {capacityError && (
              <p className="rounded border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-xs text-[#991B1B]">
                {capacityError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setCapacityTarget(null)
                  setCapacityError(null)
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                isLoading={updatingCapacityLaneId === capacityTarget.laneId}
              >
                Save capacity
              </Button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
