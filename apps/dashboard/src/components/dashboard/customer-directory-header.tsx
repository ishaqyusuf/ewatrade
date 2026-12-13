"use client"

import {
  type CustomerFilter,
  customerFilters,
} from "@/components/customers/customer-list"
import { SearchField } from "@/components/search-field"
import { Button } from "@ewatrade/ui"
import { Add01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode } from "react"

/** Search, the balance filter (owners and admins) and Add customer. */
export function CustomerDirectoryHeader({
  children,
  query,
  canSeeBalances,
  onSearch,
  filter,
  onFilterChange,
  onAddCustomer,
}: {
  children?: ReactNode
  query: string
  canSeeBalances: boolean
  onSearch: (value: string) => void
  filter: CustomerFilter
  onFilterChange: (filter: CustomerFilter) => void
  onAddCustomer?: () => void
}) {
  return (
    <div className="grid gap-6 md:gap-8">
      <div className="flex min-w-0 flex-col items-end gap-3 sm:flex-row sm:items-center">
        <SearchField
          className="min-w-0 sm:max-w-[390px] sm:flex-1"
          placeholder="Search name, phone or email"
          value={query}
          onSearch={onSearch}
        />
        {onAddCustomer ? (
          <Button onClick={onAddCustomer} className="ml-auto h-[42px] px-4">
            <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
            Add customer
          </Button>
        ) : null}
      </div>
      {children}
      {canSeeBalances ? (
        <fieldset className="flex flex-wrap gap-x-5">
          <legend className="sr-only">Show customers</legend>
          {customerFilters.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              className="min-h-11 border-b-2 border-transparent text-[15px] font-semibold text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-primary"
              onClick={() => onFilterChange(id)}
            >
              {label}
            </button>
          ))}
        </fieldset>
      ) : null}
    </div>
  )
}
