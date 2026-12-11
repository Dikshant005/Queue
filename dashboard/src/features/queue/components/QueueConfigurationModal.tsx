import { useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import type { ManagedBranchService } from '@/types/business'
import type {
  BranchQueueConfigurationResponse,
  BranchQueueInformation,
  QueueOperatingModel,
  UpdateBranchQueueConfigurationPayload,
} from '@/types/queue'

export interface QueueConfigurationModalProps {
  configData: BranchQueueConfigurationResponse
  publicData: BranchQueueInformation | undefined
  branchServices: ManagedBranchService[]
  isSaving: boolean
  isUpdatingService: boolean
  onClose: () => void
  onSaveConfig: (
    payload: UpdateBranchQueueConfigurationPayload,
  ) => Promise<void>
  onToggleServiceQueue: (
    branchServiceId: string,
    nextQueueEnabled: boolean,
  ) => Promise<void>
}

interface TaskLaneDraft {
  branchServiceId: string
  serviceName: string
  name: string
  tokenPrefix: string
  capacity: string
}

function buildInitialTaskLanes(
  configData: BranchQueueConfigurationResponse,
  publicData: BranchQueueInformation | undefined,
  branchServices: ManagedBranchService[],
): TaskLaneDraft[] {
  const serviceNameMap = new Map<string, string>()
  for (const svc of branchServices) {
    serviceNameMap.set(svc.branchServiceId, svc.name)
    serviceNameMap.set(svc.id, svc.name)
  }
  for (const svc of publicData?.services ?? []) {
    serviceNameMap.set(svc.branchServiceId, svc.name)
  }

  const existingTaskLaneMap = new Map(
    configData.lanes
      .filter((lane) => lane.kind === 'TASK' && lane.branchServiceId)
      .map((lane) => [lane.branchServiceId!, lane]),
  )

  const eligibleServices = configData.services.filter(
    (svc) => svc.isActive && svc.queueEnabled,
  )

  return eligibleServices.map((svc, idx) => {
    const existing = existingTaskLaneMap.get(svc.id)
    const fallbackName =
      serviceNameMap.get(svc.id) ?? `Service ${idx + 1}`
    return {
      branchServiceId: svc.id,
      serviceName: fallbackName,
      name: existing?.name ?? fallbackName,
      tokenPrefix: existing?.tokenPrefix ?? String.fromCharCode(65 + (idx % 26)),
      capacity: String(existing?.capacity ?? 10),
    }
  })
}

export function QueueConfigurationModal({
  configData,
  publicData,
  branchServices,
  isSaving,
  isUpdatingService,
  onClose,
  onSaveConfig,
  onToggleServiceQueue,
}: QueueConfigurationModalProps) {
  const existingConfig = configData.configuration
  const existingVisitLane = configData.lanes.find((l) => l.kind === 'VISIT')
  const hasActiveSession = Boolean(configData.activeSession)

  const [operatingModel, setOperatingModel] = useState<QueueOperatingModel>(
    existingConfig?.operatingModel ?? 'VISIT',
  )
  const [timezone, setTimezone] = useState(
    existingConfig?.timezone ?? 'Asia/Kolkata',
  )
  const [closingTime, setClosingTime] = useState(
    existingConfig?.closingTime?.slice(0, 5) ?? '20:00',
  )
  const [earlyCheckInMinutes, setEarlyCheckInMinutes] = useState(
    String(existingConfig?.appointmentEarlyCheckInMinutes ?? 15),
  )
  const [lateGraceMinutes, setLateGraceMinutes] = useState(
    String(existingConfig?.appointmentLateGraceMinutes ?? 15),
  )
  const [visitLaneName, setVisitLaneName] = useState(
    existingVisitLane?.name ?? 'Main Queue',
  )
  const [visitTokenPrefix, setVisitTokenPrefix] = useState(
    existingVisitLane?.tokenPrefix ?? 'A',
  )
  const [visitCapacity, setVisitCapacity] = useState(
    String(existingVisitLane?.capacity ?? 20),
  )
  const [taskLanes, setTaskLanes] = useState<TaskLaneDraft[]>(() =>
    buildInitialTaskLanes(configData, publicData, branchServices),
  )
  const [reason, setReason] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const serviceNameLookup = new Map<string, string>()
  for (const svc of branchServices) {
    serviceNameLookup.set(svc.branchServiceId, svc.name)
    serviceNameLookup.set(svc.id, svc.name)
  }
  for (const svc of publicData?.services ?? []) {
    serviceNameLookup.set(svc.branchServiceId, svc.name)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setValidationError(null)

    if (!timezone.trim()) {
      setValidationError('Timezone is required (e.g. Asia/Kolkata).')
      return
    }
    if (!/^\d{2}:\d{2}(:\d{2})?$/.test(closingTime.trim())) {
      setValidationError('Closing time must be formatted as HH:MM.')
      return
    }

    const early = Number(earlyCheckInMinutes)
    const late = Number(lateGraceMinutes)
    if (!Number.isInteger(early) || early < 0 || !Number.isInteger(late) || late < 0) {
      setValidationError('Check-in and grace minutes must be whole numbers >= 0.')
      return
    }

    if (operatingModel === 'VISIT') {
      const cap = Number(visitCapacity)
      if (!visitLaneName.trim() || !visitTokenPrefix.trim()) {
        setValidationError('Visit lane name and token prefix are required.')
        return
      }
      if (!Number.isInteger(cap) || cap < 0 || cap > 10000) {
        setValidationError('Visit lane capacity must be between 0 and 10000.')
        return
      }
      await onSaveConfig({
        operatingModel: 'VISIT',
        timezone: timezone.trim(),
        closingTime: closingTime.trim(),
        appointmentEarlyCheckInMinutes: early,
        appointmentLateGraceMinutes: late,
        visitLane: {
          name: visitLaneName.trim(),
          tokenPrefix: visitTokenPrefix.trim(),
          capacity: cap,
        },
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      })
      return
    }

    const currentTaskDrafts = buildInitialTaskLanes(
      configData,
      publicData,
      branchServices,
    ).map((base) => taskLanes.find((d) => d.branchServiceId === base.branchServiceId) ?? base)

    if (currentTaskDrafts.length === 0) {
      setValidationError(
        'Enable at least one active branch service for queues before saving TASK mode.',
      )
      return
    }

    const parsedLanes: NonNullable<UpdateBranchQueueConfigurationPayload['taskLanes']> = []
    for (const draft of currentTaskDrafts) {
      const cap = Number(draft.capacity)
      if (!draft.name.trim() || !draft.tokenPrefix.trim()) {
        setValidationError(`Name and prefix required for ${draft.serviceName}.`)
        return
      }
      if (!Number.isInteger(cap) || cap < 0 || cap > 10000) {
        setValidationError(
          `Capacity for ${draft.serviceName} must be between 0 and 10000.`,
        )
        return
      }
      parsedLanes.push({
        branchServiceId: draft.branchServiceId,
        name: draft.name.trim(),
        tokenPrefix: draft.tokenPrefix.trim(),
        capacity: cap,
      })
    }

    await onSaveConfig({
      operatingModel: 'TASK',
      timezone: timezone.trim(),
      closingTime: closingTime.trim(),
      appointmentEarlyCheckInMinutes: early,
      appointmentLateGraceMinutes: late,
      taskLanes: parsedLanes,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="queue-config-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#F3F4F6] pb-3">
          <div>
            <h3
              id="queue-config-modal-title"
              className="text-sm font-semibold text-[#0A0A0B]"
            >
              Branch Queue Configuration
            </h3>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              Set operating model, lane prefixes, closing cutoff, and service
              queue participation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close configuration modal"
            className="rounded-md p-1 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#0A0A0B]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {hasActiveSession && (
          <div className="mt-3 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]">
            An active queue session is open. Close the session before updating
            persistent configuration, though live lane capacities can still be
            adjusted on the lane cards.
          </div>
        )}

        <div className="mt-4 space-y-2 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-[#0A0A0B]">
              Branch Services Queue Participation
            </h4>
            <span className="text-[11px] text-[#6B7280]">
              Active services enabled for queue
            </span>
          </div>
          {configData.services.length === 0 ? (
            <p className="text-xs text-[#6B7280]">
              No branch services assigned yet. Assign services on the Services
              page first.
            </p>
          ) : (
            <div className="space-y-1.5">
              {configData.services.map((svc, idx) => {
                const label =
                  serviceNameLookup.get(svc.id) ??
                  `Branch service ${idx + 1} (${svc.id.slice(0, 8)})`
                return (
                  <div
                    key={svc.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 border border-[#E5E7EB]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#0A0A0B]">
                        {label}
                      </span>
                      <Badge tone={svc.isActive ? 'success' : 'neutral'}>
                        {svc.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                      <Badge tone={svc.queueEnabled ? 'info' : 'neutral'}>
                        {svc.queueEnabled ? 'Queue On' : 'Queue Off'}
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={isUpdatingService}
                      onClick={() =>
                        void onToggleServiceQueue(svc.id, !svc.queueEnabled)
                      }
                    >
                      {svc.queueEnabled ? 'Disable queue' : 'Enable queue'}
                    </Button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="queue-operating-model"
                className="mb-1 block text-xs font-medium text-[#374151]"
              >
                Operating model
              </label>
              <select
                id="queue-operating-model"
                value={operatingModel}
                onChange={(e) =>
                  setOperatingModel(e.target.value as QueueOperatingModel)
                }
                className="h-9 w-full rounded-md border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#0A0A0B]"
              >
                <option value="VISIT">VISIT (Single shared lane)</option>
                <option value="TASK">TASK (One lane per service)</option>
              </select>
            </div>
            <Input
              label="Timezone (IANA)"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="Asia/Kolkata"
            />
            <Input
              label="Closing time (HH:MM)"
              value={closingTime}
              onChange={(e) => setClosingTime(e.target.value)}
              placeholder="20:00"
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Early check-in (min)"
                type="number"
                min={0}
                value={earlyCheckInMinutes}
                onChange={(e) => setEarlyCheckInMinutes(e.target.value)}
              />
              <Input
                label="Late grace (min)"
                type="number"
                min={0}
                value={lateGraceMinutes}
                onChange={(e) => setLateGraceMinutes(e.target.value)}
              />
            </div>
          </div>

          {operatingModel === 'VISIT' ? (
            <div className="rounded-md border border-[#E5E7EB] p-3">
              <p className="mb-2 text-xs font-semibold text-[#0A0A0B]">
                VISIT Lane Settings
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label="Lane name"
                  value={visitLaneName}
                  onChange={(e) => setVisitLaneName(e.target.value)}
                />
                <Input
                  label="Token prefix"
                  value={visitTokenPrefix}
                  onChange={(e) => setVisitTokenPrefix(e.target.value)}
                />
                <Input
                  label="Capacity"
                  type="number"
                  min={0}
                  max={10000}
                  value={visitCapacity}
                  onChange={(e) => setVisitCapacity(e.target.value)}
                />
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-[#E5E7EB] p-3 space-y-2">
              <p className="text-xs font-semibold text-[#0A0A0B]">
                TASK Lanes (one per active queue-enabled service)
              </p>
              {taskLanes.length === 0 ? (
                <p className="text-xs text-[#DC2626]">
                  Enable at least one active service for queue participation
                  above before saving TASK lanes.
                </p>
              ) : (
                taskLanes.map((draft, idx) => (
                  <div
                    key={draft.branchServiceId}
                    className="grid grid-cols-1 gap-2 rounded border border-[#F3F4F6] bg-[#F8FAFC] p-2.5 sm:grid-cols-3"
                  >
                    <Input
                      label={`Lane (${draft.serviceName})`}
                      value={draft.name}
                      onChange={(e) =>
                        setTaskLanes((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item,
                          ),
                        )
                      }
                    />
                    <Input
                      label="Prefix"
                      value={draft.tokenPrefix}
                      onChange={(e) =>
                        setTaskLanes((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, tokenPrefix: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                    <Input
                      label="Capacity"
                      type="number"
                      min={0}
                      max={10000}
                      value={draft.capacity}
                      onChange={(e) =>
                        setTaskLanes((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, capacity: e.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </div>
                ))
              )}
            </div>
          )}

          <Input
            label="Audit reason (optional)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason for configuration update"
          />

          {validationError && (
            <p className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
              {validationError}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t border-[#F3F4F6] pt-3">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              isLoading={isSaving}
              disabled={hasActiveSession}
            >
              Save configuration
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
