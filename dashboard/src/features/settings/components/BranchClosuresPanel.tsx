import { useState, type FormEvent } from 'react'
import {
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { Badge } from '@/components/common/Badge'
import { Button } from '@/components/common/Button'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { EmptyState } from '@/components/common/EmptyState'
import { Input } from '@/components/common/Input'
import {
  useBranchClosuresQuery,
  useCreateClosureMutation,
  useDeleteClosureMutation,
  useUpdateClosureMutation,
} from '@/features/settings/hooks/useSettingsQueries'
import {
  convertZonedDateTimeLocalToUtcIso,
  formatClosureDateTime,
  resolveEffectiveBranchTimezone,
  utcIsoToZonedDateTimeLocal,
} from '@/features/settings/utils/settingsUtils'
import { useToast } from '@/hooks/useToast'
import { ApiError } from '@/lib/api/errors'
import type { BranchClosureItem } from '@/types/settings'

export interface BranchClosuresPanelProps {
  branchId: string
  branchName: string
  timezone: string | null
  isSuspended: boolean
}

type ClosureMode = 'full_day' | 'time_range'

interface ClosureEditorState {
  mode: ClosureMode
  closureDate: string
  startsAtLocal: string
  endsAtLocal: string
  reason: string
}

function buildEditorState(
  editing: BranchClosureItem | null,
  effectiveTimezone: string,
): ClosureEditorState {
  if (!editing) {
    return {
      mode: 'full_day',
      closureDate: '',
      startsAtLocal: '',
      endsAtLocal: '',
      reason: '',
    }
  }
  if (editing.closureDate) {
    return {
      mode: 'full_day',
      closureDate: editing.closureDate,
      startsAtLocal: '',
      endsAtLocal: '',
      reason: editing.reason ?? '',
    }
  }
  return {
    mode: 'time_range',
    closureDate: '',
    startsAtLocal: utcIsoToZonedDateTimeLocal(
      editing.startsAt,
      effectiveTimezone,
    ),
    endsAtLocal: utcIsoToZonedDateTimeLocal(
      editing.endsAt,
      effectiveTimezone,
    ),
    reason: editing.reason ?? '',
  }
}

function BranchClosuresContent({
  branchId,
  branchName,
  timezone,
  isSuspended,
}: BranchClosuresPanelProps) {
  const { showToast } = useToast()
  const effectiveTimezone = resolveEffectiveBranchTimezone(timezone)
  const [page, setPage] = useState(1)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingClosure, setEditingClosure] =
    useState<BranchClosureItem | null>(null)
  const [form, setForm] = useState<ClosureEditorState>(() =>
    buildEditorState(null, effectiveTimezone),
  )
  const [formError, setFormError] = useState<string | null>(null)

  const [deletingClosure, setDeletingClosure] =
    useState<BranchClosureItem | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const closuresQuery = useBranchClosuresQuery(branchId, page)
  const createMutation = useCreateClosureMutation(branchId)
  const updateMutation = useUpdateClosureMutation(branchId)
  const deleteMutation = useDeleteClosureMutation(branchId)

  const items = closuresQuery.data?.items ?? []
  const pagination = closuresQuery.data?.pagination
  const isSaving = createMutation.isPending || updateMutation.isPending

  const openCreate = () => {
    setEditingClosure(null)
    setForm(buildEditorState(null, effectiveTimezone))
    setFormError(null)
    setEditorOpen(true)
  }

  const openEdit = (item: BranchClosureItem) => {
    setEditingClosure(item)
    setForm(buildEditorState(item, effectiveTimezone))
    setFormError(null)
    setEditorOpen(true)
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (isSaving || isSuspended) {
      return
    }
    setFormError(null)

    let payload:
      | { closureDate: string; reason?: string }
      | { startsAt: string; endsAt: string; reason?: string }

    if (form.mode === 'full_day') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.closureDate.trim())) {
        setFormError('Select a valid calendar closure date (YYYY-MM-DD).')
        return
      }
      payload = {
        closureDate: form.closureDate.trim(),
        ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
      }
    } else {
      if (!form.startsAtLocal || !form.endsAtLocal) {
        setFormError('Both start date/time and end date/time are required.')
        return
      }
      const startsAtResult = convertZonedDateTimeLocalToUtcIso(
        form.startsAtLocal,
        effectiveTimezone,
      )
      if (!startsAtResult.ok) {
        setFormError(startsAtResult.message)
        return
      }
      const endsAtResult = convertZonedDateTimeLocalToUtcIso(
        form.endsAtLocal,
        effectiveTimezone,
      )
      if (!endsAtResult.ok) {
        setFormError(endsAtResult.message)
        return
      }
      if (Date.parse(startsAtResult.iso) >= Date.parse(endsAtResult.iso)) {
        setFormError('Closure start time must be earlier than end time.')
        return
      }
      payload = {
        startsAt: startsAtResult.iso,
        endsAt: endsAtResult.iso,
        ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
      }
    }

    try {
      if (editingClosure) {
        await updateMutation.mutateAsync({
          closureId: editingClosure.id,
          payload,
        })
        showToast({
          title: 'Closure updated',
          description: `Updated closure schedule for ${branchName}.`,
          tone: 'success',
        })
      } else {
        await createMutation.mutateAsync(payload)
        showToast({
          title: 'Closure created',
          description: `Scheduled closure for ${branchName}.`,
          tone: 'success',
        })
      }
      setEditorOpen(false)
      setEditingClosure(null)
    } catch (error) {
      setFormError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to save branch closure.',
      )
    }
  }

  const handleConfirmDelete = async (reason: string) => {
    if (!deletingClosure || deleteMutation.isPending || isSuspended) {
      return
    }
    setDeleteError(null)
    try {
      await deleteMutation.mutateAsync({
        closureId: deletingClosure.id,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      })
      setDeletingClosure(null)
      if (items.length === 1 && page > 1) {
        setPage((p) => Math.max(1, p - 1))
      }
      showToast({
        title: 'Closure removed',
        description: 'Branch closure deleted cleanly.',
        tone: 'info',
      })
    } catch (error) {
      setDeleteError(
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to delete branch closure.',
      )
    }
  }

  return (
    <section
      aria-label="Branch closures and holidays"
      className="rounded-lg border border-[#E5E7EB] bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div>
          <h2 className="text-sm font-semibold text-[#0A0A0B]">
            Branch Closures &amp; Holidays
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Closures block customer appointment slot availability and reject
            changes overlapping future confirmed bookings. Queue sessions remain
            controlled in Queue Operations.
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          disabled={isSuspended}
          onClick={openCreate}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          Add closure
        </Button>
      </div>

      {closuresQuery.isLoading ? (
        <div className="p-6 text-center text-xs text-[#6B7280]">
          Loading scheduled branch closures…
        </div>
      ) : closuresQuery.isError ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#991B1B]">
          <span>
            {closuresQuery.error instanceof Error
              ? closuresQuery.error.message
              : 'Unable to load branch closures.'}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void closuresQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={CalendarOff}
          title="No closures scheduled"
          description="Schedule full-day holidays or custom closure windows when the branch cannot take appointments."
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border border-[#E5E7EB]">
            <table className="min-w-full divide-y divide-[#E5E7EB] text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[11px] font-medium uppercase tracking-wider text-[#6B7280]">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Type
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Schedule Window
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Reason
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6] bg-white">
                {items.map((closure) => (
                  <tr key={closure.id}>
                    <td className="px-3 py-2.5">
                      {closure.closureDate ? (
                        <Badge tone="warning">Full day</Badge>
                      ) : (
                        <Badge tone="info">Time range</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[#0A0A0B]">
                      {closure.closureDate
                        ? closure.closureDate
                        : `${formatClosureDateTime(closure.startsAt, effectiveTimezone)} → ${formatClosureDateTime(closure.endsAt, effectiveTimezone)}`}
                    </td>
                    <td className="px-3 py-2.5 text-[#4B5563]">
                      {closure.reason ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={isSuspended}
                          aria-label={`Edit closure ${closure.closureDate ?? closure.id}`}
                          onClick={() => openEdit(closure)}
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          disabled={isSuspended}
                          aria-label={`Remove closure ${closure.closureDate ?? closure.id}`}
                          onClick={() => {
                            setDeleteError(null)
                            setDeletingClosure(closure)
                          }}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Remove
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#6B7280]">
              <span>
                Page {pagination.page} of {Math.max(pagination.totalPages, 1)} •{' '}
                {pagination.total} total closure(s)
              </span>
              {pagination.totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    Prev
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!pagination.hasNext}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
        >
          <form
            noValidate
            onSubmit={(e) => void handleSubmit(e)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="closure-editor-title"
            className="w-full max-w-md rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-lg space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="closure-editor-title"
                  className="text-sm font-semibold text-[#0A0A0B]"
                >
                  {editingClosure ? 'Edit branch closure' : 'Schedule branch closure'}
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  Specify either a full calendar day or a timestamp range.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                disabled={isSaving}
                onClick={() => setEditorOpen(false)}
                className="rounded p-1 text-[#6B7280] hover:bg-[#F1F3F5]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={form.mode === 'full_day' ? 'primary' : 'secondary'}
                disabled={isSaving}
                onClick={() => {
                  setFormError(null)
                  setForm((prev) => ({
                    ...prev,
                    mode: 'full_day',
                    startsAtLocal: '',
                    endsAtLocal: '',
                  }))
                }}
              >
                Full-day date
              </Button>
              <Button
                type="button"
                size="sm"
                variant={form.mode === 'time_range' ? 'primary' : 'secondary'}
                disabled={isSaving}
                onClick={() => {
                  setFormError(null)
                  setForm((prev) => ({
                    ...prev,
                    mode: 'time_range',
                    closureDate: '',
                  }))
                }}
              >
                Time range
              </Button>
            </div>

            {form.mode === 'full_day' ? (
              <Input
                label="Closure date"
                type="date"
                value={form.closureDate}
                disabled={isSaving}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, closureDate: e.target.value }))
                }
              />
            ) : (
              <div className="space-y-3">
                <p className="rounded border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1.5 text-[11px] text-[#4B5563]">
                  Times use branch timezone:{' '}
                  <span className="font-mono font-medium text-[#0A0A0B]">
                    {effectiveTimezone}
                  </span>
                </p>
                <Input
                  label="Starts at"
                  type="datetime-local"
                  value={form.startsAtLocal}
                  disabled={isSaving}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      startsAtLocal: e.target.value,
                    }))
                  }
                />
                <Input
                  label="Ends at"
                  type="datetime-local"
                  value={form.endsAtLocal}
                  disabled={isSaving}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      endsAtLocal: e.target.value,
                    }))
                  }
                />
              </div>
            )}

            <Input
              label="Reason (optional)"
              maxLength={500}
              value={form.reason}
              disabled={isSaving}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, reason: e.target.value }))
              }
              placeholder="e.g. Public holiday or staff meeting"
            />

            {formError && (
              <p
                role="alert"
                className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
              >
                {formError}
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSaving}
                onClick={() => setEditorOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" isLoading={isSaving}>
                {editingClosure ? 'Save closure' : 'Create closure'}
              </Button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deletingClosure)}
        title="Remove branch closure?"
        description="Removing this closure reopens appointment slot generation during that window according to branch operating hours and staff schedules."
        confirmLabel="Confirm remove"
        isLoading={deleteMutation.isPending}
        errorMessage={deleteError}
        showReasonInput
        reasonLabel="Audit reason (optional)"
        onCancel={() => {
          if (!deleteMutation.isPending) {
            setDeletingClosure(null)
            setDeleteError(null)
          }
        }}
        onConfirm={handleConfirmDelete}
      />
    </section>
  )
}

export function BranchClosuresPanel(props: BranchClosuresPanelProps) {
  return <BranchClosuresContent key={props.branchId} {...props} />
}
