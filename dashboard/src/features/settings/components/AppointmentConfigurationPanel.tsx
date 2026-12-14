import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Info, RefreshCw, RotateCcw, Save } from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import { useUpsertAppointmentConfigMutation } from '@/features/settings/hooks/useSettingsQueries'
import { useToast } from '@/hooks/useToast'
import { ApiError } from '@/lib/api/errors'
import type { BranchAppointmentConfiguration } from '@/types/settings'

export interface AppointmentConfigurationPanelProps {
  branchId: string
  branchName: string
  configuration: BranchAppointmentConfiguration | null | undefined
  isLoading: boolean
  isError: boolean
  errorMessage: string | null
  isSuspended: boolean
  onRetry: () => void
}

interface ConfigFormState {
  acceptsAppointments: boolean
  slotIntervalMinutes: string
  bufferMinutes: string
  bookingCutoffMinutes: string
  cancellationCutoffMinutes: string
  reschedulingCutoffMinutes: string
  maxAdvanceBookingDays: string
  timezone: string
  reason: string
}

function buildInitialState(
  config: BranchAppointmentConfiguration | null | undefined,
): ConfigFormState {
  return {
    acceptsAppointments: config?.acceptsAppointments ?? false,
    slotIntervalMinutes: config ? String(config.slotIntervalMinutes) : '15',
    bufferMinutes: config ? String(config.bufferMinutes) : '0',
    bookingCutoffMinutes: config ? String(config.bookingCutoffMinutes) : '15',
    cancellationCutoffMinutes: config
      ? String(config.cancellationCutoffMinutes)
      : '60',
    reschedulingCutoffMinutes: config
      ? String(config.reschedulingCutoffMinutes)
      : '60',
    maxAdvanceBookingDays: config ? String(config.maxAdvanceBookingDays) : '30',
    timezone: config?.timezone ?? 'Asia/Kolkata',
    reason: '',
  }
}

function validateIntegerBound(
  raw: string,
  min: number,
  max: number,
  label: string,
): { ok: true; value: number } | { ok: false; error: string } {
  if (!raw.trim()) {
    return { ok: false, error: `${label} is required.` }
  }
  const num = Number(raw)
  if (!Number.isInteger(num) || num < min || num > max) {
    return {
      ok: false,
      error: `${label} must be a whole number between ${min} and ${max}.`,
    }
  }
  return { ok: true, value: num }
}

function AppointmentConfigForm({
  branchId,
  branchName,
  configuration,
  isSuspended,
}: {
  branchId: string
  branchName: string
  configuration: BranchAppointmentConfiguration | null
  isSuspended: boolean
}) {
  const { showToast } = useToast()
  const upsertMutation = useUpsertAppointmentConfigMutation(branchId)

  const [form, setForm] = useState<ConfigFormState>(() =>
    buildInitialState(configuration),
  )
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [apiError, setApiError] = useState<string | null>(null)

  const baseline = buildInitialState(configuration)
  const hasUnsavedChanges =
    !configuration ||
    form.acceptsAppointments !== baseline.acceptsAppointments ||
    form.slotIntervalMinutes !== baseline.slotIntervalMinutes ||
    form.bufferMinutes !== baseline.bufferMinutes ||
    form.bookingCutoffMinutes !== baseline.bookingCutoffMinutes ||
    form.cancellationCutoffMinutes !== baseline.cancellationCutoffMinutes ||
    form.reschedulingCutoffMinutes !== baseline.reschedulingCutoffMinutes ||
    form.maxAdvanceBookingDays !== baseline.maxAdvanceBookingDays ||
    form.timezone.trim() !== baseline.timezone

  const isDisabled = isSuspended || upsertMutation.isPending

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (isDisabled) {
      return
    }
    setApiError(null)

    const errors: Record<string, string> = {}
    const slotInterval = validateIntegerBound(
      form.slotIntervalMinutes,
      1,
      240,
      'Slot interval',
    )
    if (!slotInterval.ok) errors.slotIntervalMinutes = slotInterval.error

    const buffer = validateIntegerBound(
      form.bufferMinutes,
      0,
      240,
      'Booking buffer',
    )
    if (!buffer.ok) errors.bufferMinutes = buffer.error

    const bookingCutoff = validateIntegerBound(
      form.bookingCutoffMinutes,
      0,
      10080,
      'Booking cutoff',
    )
    if (!bookingCutoff.ok) errors.bookingCutoffMinutes = bookingCutoff.error

    const cancelCutoff = validateIntegerBound(
      form.cancellationCutoffMinutes,
      0,
      43200,
      'Cancellation cutoff',
    )
    if (!cancelCutoff.ok) errors.cancellationCutoffMinutes = cancelCutoff.error

    const rescheduleCutoff = validateIntegerBound(
      form.reschedulingCutoffMinutes,
      0,
      43200,
      'Rescheduling cutoff',
    )
    if (!rescheduleCutoff.ok) {
      errors.reschedulingCutoffMinutes = rescheduleCutoff.error
    }

    const maxAdvance = validateIntegerBound(
      form.maxAdvanceBookingDays,
      0,
      365,
      'Max advance booking window',
    )
    if (!maxAdvance.ok) errors.maxAdvanceBookingDays = maxAdvance.error

    const tz = form.timezone.trim()
    if (!tz || tz.length > 100) {
      errors.timezone = 'Provide a valid IANA timezone (1–100 characters).'
    }

    if (
      Object.keys(errors).length > 0 ||
      !slotInterval.ok ||
      !buffer.ok ||
      !bookingCutoff.ok ||
      !cancelCutoff.ok ||
      !rescheduleCutoff.ok ||
      !maxAdvance.ok
    ) {
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    try {
      await upsertMutation.mutateAsync({
        acceptsAppointments: form.acceptsAppointments,
        slotIntervalMinutes: slotInterval.value,
        bufferMinutes: buffer.value,
        bookingCutoffMinutes: bookingCutoff.value,
        cancellationCutoffMinutes: cancelCutoff.value,
        reschedulingCutoffMinutes: rescheduleCutoff.value,
        maxAdvanceBookingDays: maxAdvance.value,
        timezone: tz,
        ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
      })
      setForm((prev) => ({ ...prev, reason: '' }))
      showToast({
        title: 'Appointment settings saved',
        description: `Updated scheduling configuration for ${branchName}.`,
        tone: 'success',
      })
    } catch (error) {
      const message =
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to save appointment configuration.'
      setApiError(message)
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-[#0A0A0B]">
              Appointment Scheduling Rules
            </h2>
            {configuration ? (
              hasUnsavedChanges ? (
                <Badge tone="warning">Unsaved changes</Badge>
              ) : (
                <Badge tone="success">Saved</Badge>
              )
            ) : (
              <Badge tone="neutral">Not configured yet</Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Configure slot generation intervals, booking cutoffs, advance
            windows, and branch timezone for {branchName}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {configuration && hasUnsavedChanges && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isDisabled}
              onClick={() => {
                setForm(buildInitialState(configuration))
                setFieldErrors({})
                setApiError(null)
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            isLoading={upsertMutation.isPending}
            disabled={isSuspended}
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {configuration ? 'Save configuration' : 'Create configuration'}
          </Button>
        </div>
      </div>

      {!configuration && (
        <div className="flex items-start gap-2 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2.5 text-xs text-[#1E3A8A]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
          <span>
            No appointment configuration exists yet for this branch. Values shown
            below reflect backend initialization defaults until saved.
          </span>
        </div>
      )}

      {apiError && (
        <p
          role="alert"
          className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
        >
          {apiError}
        </p>
      )}

      <div className="rounded-md border border-[#E5E7EB] bg-[#F8FAFC] p-3">
        <label className="flex cursor-pointer items-start gap-2.5 text-xs">
          <input
            type="checkbox"
            checked={form.acceptsAppointments}
            disabled={isDisabled}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                acceptsAppointments: e.target.checked,
              }))
            }
            className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
          />
          <div>
            <span className="font-medium text-[#0A0A0B]">
              Accept online customer appointments
            </span>
            <p className="mt-0.5 text-[11px] text-[#6B7280]">
              Disabling pauses new customer bookings while preserving existing
              confirmed appointments.
            </p>
          </div>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          label="Slot interval (minutes)"
          type="number"
          min={1}
          max={240}
          value={form.slotIntervalMinutes}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, slotIntervalMinutes: e.target.value }))
          }
          error={fieldErrors.slotIntervalMinutes}
          hint="1 to 240 min between candidate start times."
        />

        <Input
          label="Booking buffer (minutes)"
          type="number"
          min={0}
          max={240}
          value={form.bufferMinutes}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, bufferMinutes: e.target.value }))
          }
          error={fieldErrors.bufferMinutes}
          hint="0 to 240 min recovery gap between bookings."
        />

        <Input
          label="Booking cutoff (minutes)"
          type="number"
          min={0}
          max={10080}
          value={form.bookingCutoffMinutes}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({
              ...prev,
              bookingCutoffMinutes: e.target.value,
            }))
          }
          error={fieldErrors.bookingCutoffMinutes}
          hint="Minimum lead time before slot start (0–10080 min)."
        />

        <Input
          label="Cancellation cutoff (minutes)"
          type="number"
          min={0}
          max={43200}
          value={form.cancellationCutoffMinutes}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({
              ...prev,
              cancellationCutoffMinutes: e.target.value,
            }))
          }
          error={fieldErrors.cancellationCutoffMinutes}
          hint="Cutoff before scheduled start for self-cancellation (0–43200 min)."
        />

        <Input
          label="Rescheduling cutoff (minutes)"
          type="number"
          min={0}
          max={43200}
          value={form.reschedulingCutoffMinutes}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({
              ...prev,
              reschedulingCutoffMinutes: e.target.value,
            }))
          }
          error={fieldErrors.reschedulingCutoffMinutes}
          hint="Cutoff before scheduled start for customer rescheduling (0–43200 min)."
        />

        <Input
          label="Max advance window (days)"
          type="number"
          min={0}
          max={365}
          value={form.maxAdvanceBookingDays}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({
              ...prev,
              maxAdvanceBookingDays: e.target.value,
            }))
          }
          error={fieldErrors.maxAdvanceBookingDays}
          hint="Days ahead customers may book (0–365)."
        />

        <Input
          label="Appointment timezone (IANA)"
          value={form.timezone}
          disabled={isDisabled}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, timezone: e.target.value }))
          }
          placeholder="e.g. Asia/Kolkata"
          error={fieldErrors.timezone}
          hint="Must match an active PostgreSQL IANA timezone identifier."
        />

        <div className="sm:col-span-2">
          <Input
            label="Audit reason (optional)"
            maxLength={500}
            value={form.reason}
            disabled={isDisabled}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, reason: e.target.value }))
            }
            placeholder="e.g. Updated summer slot intervals"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#4B5563]">
        <span>
          Appointment check-in window &amp; no-show late grace minutes are
          configured per branch queue policy.
        </span>
        <Link
          to="/queue"
          className="font-medium text-[#2563EB] hover:underline"
        >
          Configure check-in &amp; no-show grace in Queue Operations →
        </Link>
      </div>
    </form>
  )
}

export function AppointmentConfigurationPanel({
  branchId,
  branchName,
  configuration,
  isLoading,
  isError,
  errorMessage,
  isSuspended,
  onRetry,
}: AppointmentConfigurationPanelProps) {
  if (isLoading) {
    return (
      <section
        aria-label="Appointment scheduling configuration"
        className="rounded-lg border border-[#E5E7EB] bg-white p-6 text-center text-xs text-[#6B7280]"
      >
        Loading appointment scheduling configuration…
      </section>
    )
  }

  if (isError) {
    return (
      <section
        aria-label="Appointment scheduling configuration"
        className="rounded-lg border border-[#E5E7EB] bg-white p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
          <span>
            {errorMessage ?? 'Unable to load appointment configuration.'}
          </span>
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      </section>
    )
  }

  const formKey = configuration
    ? `${branchId}:${configuration.acceptsAppointments}:${configuration.slotIntervalMinutes}:${configuration.bufferMinutes}:${configuration.bookingCutoffMinutes}:${configuration.cancellationCutoffMinutes}:${configuration.reschedulingCutoffMinutes}:${configuration.maxAdvanceBookingDays}:${configuration.timezone}`
    : `${branchId}:none`

  return (
    <section
      aria-label="Appointment scheduling configuration"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4"
    >
      <AppointmentConfigForm
        key={formKey}
        branchId={branchId}
        branchName={branchName}
        configuration={configuration ?? null}
        isSuspended={isSuspended}
      />
    </section>
  )
}
