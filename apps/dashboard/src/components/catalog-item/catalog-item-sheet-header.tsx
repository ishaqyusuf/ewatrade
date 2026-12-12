"use client"

import { useCatalogItemParams } from "@/hooks/use-catalog-item-params"
import { Button } from "@ewatrade/ui"
import { useCatalogItemForm } from "./form-context"

export function CatalogItemSheetHeader() {
  const { setParams } = useCatalogItemParams()
  const { form, setForm } = useCatalogItemForm()
  if (!form.kind) return null
  // One line under the title: the type, and a way to change it.
  return (
    <p className="flex flex-1 items-center justify-between gap-3 text-[15px] font-bold">
      {form.kind === "service" ? "Service" : "Goods"}
      <Button
        type="button"
        variant="link"
        className="h-auto p-0 text-sm font-semibold text-primary"
        onClick={() => {
          setForm((current) => ({ ...current, kind: null }))
          void setParams({ catalogCreateKind: null })
        }}
      >
        Change type
      </Button>
    </p>
  )
}
