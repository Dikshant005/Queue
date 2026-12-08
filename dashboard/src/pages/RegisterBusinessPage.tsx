import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/common/Button'
import { Input } from '@/components/common/Input'
import { CategorySelector } from '@/features/business/components/CategorySelector'
import { useRegisterBusinessMutation } from '@/features/business/hooks/useBusinessSetupQueries'
import {
  validateBusinessName,
  validateOptionalText,
  validateUuidList,
} from '@/features/business/utils/validation'
import { useWorkspace } from '@/features/workspace/hooks/useWorkspace'
import { useToast } from '@/hooks/useToast'
import { normalizeApiError } from '@/lib/api/errors'

export function RegisterBusinessPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { selectBusiness } = useWorkspace()
  const registerMutation = useRegisterBusinessMutation()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [logo, setLogo] = useState('')
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID())

  const resetSubmissionKeyOnEdit = () => {
    if (apiError) {
      setApiError(null)
    }
    idempotencyKeyRef.current = crypto.randomUUID()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (registerMutation.isPending) {
      return
    }

    const errors: Record<string, string> = {}
    const nameErr = validateBusinessName(name)
    if (nameErr) errors.name = nameErr

    const descErr = validateOptionalText(description, 1000, 'Description')
    if (descErr) errors.description = descErr

    const logoErr = validateOptionalText(logo, 500, 'Logo URL')
    if (logoErr) errors.logo = logoErr

    const catErr = validateUuidList(categoryIds)
    if (catErr) errors.categoryIds = catErr

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }

    setFieldErrors({})
    setApiError(null)

    try {
      const created = await registerMutation.mutateAsync({
        name: name.trim(),
        description: description.trim() ? description.trim() : null,
        logo: logo.trim() ? logo.trim() : null,
        ...(categoryIds.length > 0 ? { categoryIds } : {}),
        idempotencyKey: idempotencyKeyRef.current,
      })

      selectBusiness(created.id)
      showToast({
        title: 'Business registered',
        description: `${created.name} created in DRAFT state. Complete branches and services before submitting for verification.`,
        tone: 'success',
      })
      navigate('/dashboard', { replace: true })
    } catch (error) {
      const normalized = normalizeApiError(error)
      setApiError(normalized.message)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#0A0A0B]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Overview</span>
          </Link>
          <h2 className="mt-2 text-lg font-semibold tracking-tight text-[#0A0A0B]">
            Register a business
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            New businesses start in <strong>DRAFT</strong> verification status and stay hidden from customer discovery until approved.
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="rounded-lg border border-[#E5E7EB] bg-white p-6 space-y-5"
      >
        <Input
          label="Business name"
          required
          maxLength={120}
          placeholder="e.g. Apex Dental Clinic"
          value={name}
          disabled={registerMutation.isPending}
          onChange={(event) => {
            setName(event.target.value)
            setFieldErrors((prev) => ({ ...prev, name: '' }))
            resetSubmissionKeyOnEdit()
          }}
          error={fieldErrors.name || null}
          hint="Must be 2 to 120 characters and unique among your owned businesses."
        />

        <div className="space-y-1.5">
          <label
            htmlFor="register-business-description"
            className="block text-xs font-medium text-[#0A0A0B]"
          >
            Description
          </label>
          <textarea
            id="register-business-description"
            rows={3}
            maxLength={1000}
            value={description}
            disabled={registerMutation.isPending}
            onChange={(event) => {
              setDescription(event.target.value)
              setFieldErrors((prev) => ({ ...prev, description: '' }))
              resetSubmissionKeyOnEdit()
            }}
            placeholder="Concise summary of services and customer experience (optional)"
            className="w-full rounded-md border border-[#D1D5DB] bg-white px-3 py-2 text-sm text-[#0A0A0B] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 disabled:bg-[#F7F8FA]"
          />
          {fieldErrors.description && (
            <p role="alert" className="text-xs text-[#B91C1C]">
              {fieldErrors.description}
            </p>
          )}
        </div>

        <Input
          label="Logo URL"
          maxLength={500}
          placeholder="https://example.com/logo.png (optional)"
          value={logo}
          disabled={registerMutation.isPending}
          onChange={(event) => {
            setLogo(event.target.value)
            setFieldErrors((prev) => ({ ...prev, logo: '' }))
            resetSubmissionKeyOnEdit()
          }}
          error={fieldErrors.logo || null}
        />

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-[#0A0A0B]">
            Categories
          </span>
          <CategorySelector
            selectedIds={categoryIds}
            disabled={registerMutation.isPending}
            onChange={(nextIds) => {
              setCategoryIds(nextIds)
              setFieldErrors((prev) => ({ ...prev, categoryIds: '' }))
              resetSubmissionKeyOnEdit()
            }}
            error={fieldErrors.categoryIds || null}
          />
        </div>

        {apiError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs text-[#B91C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{apiError}</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-[#E5E7EB] pt-4">
          <Link
            to="/dashboard"
            className="inline-flex h-9 items-center rounded-md border border-[#D1D5DB] bg-white px-3.5 text-sm font-medium text-[#0A0A0B] hover:bg-[#F7F8FA]"
          >
            Cancel
          </Link>
          <Button
            type="submit"
            isLoading={registerMutation.isPending}
          >
            Register business
          </Button>
        </div>
      </form>
    </div>
  )
}
