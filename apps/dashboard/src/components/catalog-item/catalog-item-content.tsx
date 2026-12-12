"use client"

import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useCatalogItemParams } from "@/hooks/use-catalog-item-params"
import type { SavedCatalogItem } from "@/lib/catalog-item-edit"
import { type ComponentProps, useState } from "react"
import { useCatalogThemeClass } from "./catalog-appearance"
import { CatalogItemKindChoices } from "./catalog-item-kind-choices"
import { CatalogItemSheetHeader } from "./catalog-item-sheet-header"
import { CatalogItemSkeleton } from "./catalog-item-skeleton"
import { CatalogItemForm } from "./form"
import {
  CatalogItemFormProvider,
  type SimpleCatalogItemKind,
  useCatalogItemForm,
} from "./form-context"

type CatalogItemContentProps = {
  finalFocus?: ComponentProps<typeof SheetFrame>["finalFocus"]
  closeError?: string | null
  allowKindChange?: boolean
  businessProfileKey?: string | null
  currencyCode: string
  editItem?: SavedCatalogItem
  onCreated: (name: string) => void
  onSaved?: (name: string) => void
  storeId: string
}

type CatalogItemWorkspaceProps = CatalogItemContentProps & {
  initialKind?: SimpleCatalogItemKind | null
  initialName?: string
  /** Major-unit text, as the price field holds it. */
  initialPrice?: string
}

/** The sheet's deferred entry: form state loads with its content, never while closed. */
export function CatalogItemWorkspace({
  initialKind,
  initialName,
  initialPrice,
  ...props
}: CatalogItemWorkspaceProps) {
  return (
    <CatalogItemFormProvider
      initialKind={initialKind}
      initialName={initialName}
      initialPrice={initialPrice}
    >
      <CatalogItemContent {...props} />
    </CatalogItemFormProvider>
  )
}

export function CatalogItemContent(props: CatalogItemContentProps) {
  const themeClass = useCatalogThemeClass()
  const { form, setForm } = useCatalogItemForm()
  const { setParams, catalogConversation, catalogCreateMode } =
    useCatalogItemParams()
  const [footerHost, setFooterHost] = useState<HTMLDivElement | null>(null)
  const [qaHost, setQaHost] = useState<HTMLDivElement | null>(null)
  return (
    <SheetFrame
      loadingFallback={
        <div
          className={catalogCreateMode === "chat" ? "max-md:px-4" : undefined}
        >
          <CatalogItemSkeleton chat={catalogCreateMode === "chat"} />
        </div>
      }
      finalFocus={props.finalFocus}
      closeError={props.closeError}
      popupClassName={`${themeClass} ${catalogCreateMode === "chat" ? "sm:w-[min(1120px,95vw)] sm:max-w-[1120px]" : "sm:w-[560px] sm:max-w-[560px] md:p-0"}`}
      mobileBottomSheet={!form.kind}
      // Phones run the product chat edge to edge under a compact header.
      headerClassName={
        catalogCreateMode === "chat"
          ? "max-md:px-4 max-md:pb-3"
          : "mx-4 border-b border-border px-0 pb-5 md:mx-7 [&_h2]:text-[26px] [&_h2]:font-bold [&_h2]:tracking-tight"
      }
      contentClassName={
        catalogCreateMode === "chat"
          ? "max-md:px-0 max-md:pb-0"
          : "px-4 pt-5 md:px-7"
      }
      title={
        props.editItem
          ? form.kind === "service"
            ? "Edit service"
            : "Edit item"
          : form.kind === "product"
            ? "Add item"
            : form.kind === "service"
              ? "Add service"
              : "Add item"
      }
      // Only the kind chooser needs a subtitle; the forms and chat keep the top compact.
      description={form.kind ? undefined : "Choose what you want to add."}
      // Chat mode has no form action, so it skips the empty footer bar.
      footer={
        form.kind && catalogCreateMode !== "chat" ? (
          <div className="w-full" ref={setFooterHost} />
        ) : undefined
      }
    >
      {!form.kind ||
      props.allowKindChange === false ||
      catalogCreateMode === "chat" ? null : (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <CatalogItemSheetHeader />
          {/* QA-only Quick Fill renders here (see CatalogItemForm). */}
          <div ref={setQaHost} className="empty:hidden" />
        </div>
      )}
      {form.kind ? (
        <CatalogItemForm
          key={catalogConversation ?? "new"}
          {...props}
          footerHost={footerHost}
          qaHost={qaHost}
        />
      ) : (
        <CatalogItemKindChoices
          onSelect={(kind) => {
            setForm((current) => ({ ...current, kind }))
            void setParams({ catalogCreateKind: kind })
          }}
        />
      )}
    </SheetFrame>
  )
}
