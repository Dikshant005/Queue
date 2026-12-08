import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/utils/cn'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  hint?: string
  error?: string | null
  prefixSlot?: ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, prefixSlot, id, className, ...props },
  ref,
) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const errorId = `${inputId}-error`
  const hintId = `${inputId}-hint`

  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium text-[#0A0A0B]"
        >
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex items-center rounded-md border bg-white transition-colors focus-within:ring-2 focus-within:ring-[#2563EB]/20',
          error
            ? 'border-[#B91C1C] focus-within:border-[#B91C1C]'
            : 'border-[#D1D5DB] focus-within:border-[#2563EB]',
        )}
      >
        {prefixSlot && (
          <div className="flex items-center border-r border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2 text-xs font-medium text-[#4B5563] rounded-l-md select-none">
            {prefixSlot}
          </div>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={
            [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ') || undefined
          }
          className={cn(
            'w-full bg-transparent px-3 py-2 text-sm text-[#0A0A0B] placeholder:text-[#9CA3AF] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F7F8FA] disabled:text-[#6B7280]',
            prefixSlot ? 'rounded-r-md' : 'rounded-md',
            className,
          )}
          {...props}
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-xs text-[#B91C1C]">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={hintId} className="text-xs text-[#6B7280]">
          {hint}
        </p>
      )}
    </div>
  )
})
