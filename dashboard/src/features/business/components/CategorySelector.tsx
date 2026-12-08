import { useState } from 'react'
import { useActiveCategoriesQuery } from '@/features/business/hooks/useBusinessSetupQueries'
import type { BusinessCategorySummary } from '@/types/business'

export interface CategorySelectorProps {
  selectedIds: string[]
  knownCategories?: BusinessCategorySummary[]
  disabled?: boolean
  onChange: (nextIds: string[]) => void
  error?: string | null
}

export function CategorySelector({
  selectedIds,
  knownCategories = [],
  disabled = false,
  onChange,
  error,
}: CategorySelectorProps) {
  const categoriesQuery = useActiveCategoriesQuery()
  const [limitError, setLimitError] = useState<string | null>(null)

  const mergedCategories = new Map<string, BusinessCategorySummary>()
  for (const cat of knownCategories) {
    mergedCategories.set(cat.id, cat)
  }
  for (const cat of categoriesQuery.data ?? []) {
    mergedCategories.set(cat.id, cat)
  }
  const availableCategories = Array.from(mergedCategories.values()).sort((a, b) =>
    a.name.localeCompare(b.name),
  )

  const toggleCategory = (categoryId: string) => {
    setLimitError(null)
    if (selectedIds.includes(categoryId)) {
      onChange(selectedIds.filter((id) => id !== categoryId))
      return
    }
    if (selectedIds.length >= 10) {
      setLimitError('Select at most 10 categories.')
      return
    }
    onChange([...selectedIds, categoryId])
  }

  return (
    <div className="space-y-3">
      {categoriesQuery.isLoading ? (
        <p className="text-xs text-[#6B7280]">Loading categories…</p>
      ) : availableCategories.length > 0 ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {availableCategories.map((category) => {
            const checked = selectedIds.includes(category.id)
            return (
              <label
                key={category.id}
                className="flex items-center gap-2.5 rounded-md border border-[#E5E7EB] bg-white px-3 py-2 text-xs hover:bg-[#FAFAFB] cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleCategory(category.id)}
                  className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span className="font-medium text-[#0A0A0B]">
                  {category.name}
                </span>
              </label>
            )
          })}
        </div>
      ) : (
        <p className="rounded-md border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2.5 text-xs text-[#6B7280]">
          Category selection is temporarily unavailable and can be completed later.
        </p>
      )}

      {(limitError || error) && (
        <p role="alert" className="text-xs text-[#B91C1C]">
          {limitError || error}
        </p>
      )}
    </div>
  )
}
