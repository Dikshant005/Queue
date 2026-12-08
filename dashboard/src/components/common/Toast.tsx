import { useCallback, useState, type ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import {
  ToastContext,
  type ToastItem,
  type ToastTone,
} from '@/components/common/toastContext'
import { cn } from '@/lib/utils/cn'

const toneStyles: Record<ToastTone, string> = {
  info: 'border-[#BFDBFE] bg-white text-[#0A0A0B]',
  success: 'border-[#BBF7D0] bg-white text-[#0A0A0B]',
  warning: 'border-[#FDE68A] bg-white text-[#0A0A0B]',
  danger: 'border-[#FECACA] bg-white text-[#0A0A0B]',
}

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'success') {
    return <CheckCircle2 className="h-4 w-4 text-[#15803D] shrink-0" aria-hidden="true" />
  }
  if (tone === 'warning' || tone === 'danger') {
    return (
      <AlertCircle
        className={cn(
          'h-4 w-4 shrink-0',
          tone === 'danger' ? 'text-[#B91C1C]' : 'text-[#B45309]',
        )}
        aria-hidden="true"
      />
    )
  }
  return <Info className="h-4 w-4 text-[#2563EB] shrink-0" aria-hidden="true" />
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const showToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }])
      window.setTimeout(() => {
        dismiss(id)
      }, 5000)
    },
    [dismiss],
  )

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        aria-label="Notifications"
        className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            role="status"
            className={cn(
              'pointer-events-auto flex items-start gap-2.5 rounded-md border p-3 shadow-sm',
              toneStyles[item.tone],
            )}
          >
            <div className="mt-0.5">
              <ToastIcon tone={item.tone} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#0A0A0B]">{item.title}</p>
              {item.description && (
                <p className="mt-0.5 text-xs text-[#6B7280]">{item.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-[#6B7280] hover:bg-[#F1F3F5] hover:text-[#0A0A0B]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
