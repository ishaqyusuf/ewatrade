"use client"

import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useCatalogItemParams } from "@/hooks/use-catalog-item-params"
import { useMobileOverlay } from "@/hooks/use-mobile-overlay"
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetTrigger,
} from "@ewatrade/ui"
import { Add01Icon, ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useRef, useState } from "react"
import { useCatalogThemeClass } from "./catalog-appearance"
import {
  CatalogItemKindChoices,
  CatalogItemKindLabel,
  catalogItemKinds,
} from "./catalog-item-kind-choices"
import type { SimpleCatalogItemKind } from "./form-context"

export function OpenCatalogItemSheet() {
  const themeClass = useCatalogThemeClass()
  const { setParams } = useCatalogItemParams()
  const smallScreen = useMobileOverlay()
  const [chooserOpen, setChooserOpen] = useState(false)
  const choosing = useRef(false)
  function choose(kind: SimpleCatalogItemKind) {
    choosing.current = true
    setChooserOpen(false)
    void setParams({ catalogItem: "create", catalogCreateKind: kind })
  }
  const trigger = (
    <Button type="button" className="h-[42px] gap-2 px-4">
      <HugeiconsIcon icon={Add01Icon} data-icon="inline-start" />
      Add item
      <HugeiconsIcon icon={ArrowDown01Icon} data-icon="inline-end" />
    </Button>
  )
  if (smallScreen)
    return (
      <Sheet
        open={chooserOpen}
        onOpenChange={(open) => {
          if (open) choosing.current = false
          setChooserOpen(open)
        }}
      >
        <SheetTrigger render={trigger} />
        <SheetFrame
          popupClassName={themeClass}
          title="Add item"
          description="Choose what you want to add."
          mobileBottomSheet
          finalFocus={() => !choosing.current}
        >
          <CatalogItemKindChoices onSelect={choose} />
        </SheetFrame>
      </Sheet>
    )
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) choosing.current = false
      }}
    >
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent
        appearance="dashboard"
        align="end"
        side="bottom"
        finalFocus={() => !choosing.current}
        sideOffset={8}
        className={`${themeClass} w-[252px] max-w-[calc(100vw-32px)] rounded-2xl shadow-lg`}
      >
        <DropdownMenuGroup className="divide-y divide-border">
          {catalogItemKinds.map(({ kind }) => (
            <DropdownMenuItem
              key={kind}
              className="gap-3 py-3"
              onClick={() => choose(kind)}
            >
              <CatalogItemKindLabel kind={kind} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
