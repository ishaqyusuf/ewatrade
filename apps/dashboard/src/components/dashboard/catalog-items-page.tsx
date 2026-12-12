"use client"

import {
  CatalogAppearance,
  useCatalogThemeClass,
} from "@/components/catalog-item/catalog-appearance"
import { CatalogHeader } from "@/components/catalog-item/catalog-header"
import { CatalogItemSheet } from "@/components/catalog-item/catalog-item-sheet"
import { WorkspaceError } from "@/components/dashboard/workspace-error"
import { ScrollableContent } from "@/components/scrollable-content"
import { InventoryOperationSheet } from "@/components/sheets/inventory-operation-sheet"
import { CatalogDataTable } from "@/components/tables/catalog/data-table"
import { CatalogTableSkeleton } from "@/components/tables/catalog/skeleton"
import {
  DirectoryCollectionSkeleton,
  TableToolbarSlotProvider,
} from "@/components/tables/core"
import { useDirectoryView } from "@/hooks/use-directory-view"
import { useMobileOverlay } from "@/hooks/use-mobile-overlay"
import type { DirectoryViewSettings } from "@/utils/directory-view-settings"
import type { TableSettings } from "@/utils/table-settings"
import { Alert, AlertDescription, Button } from "@ewatrade/ui"
import { ErrorBoundary } from "next/dist/client/components/error-boundary"
import { Suspense, useState } from "react"

type StoreSummary = {
  businessProfileKey: string | null
  currencyCode: string
  id: string
  name: string
}

export function CatalogItemsPage({
  store,
  initialSettings,
  initialViewSettings,
}: {
  store: StoreSummary
  initialSettings: TableSettings
  initialViewSettings: DirectoryViewSettings
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const { view, setView, persistenceError, retryPersistence } =
    useDirectoryView({
      pageId: "catalog",
      queryKey: "catalogView",
      initialSettings: initialViewSettings,
    })
  // A saved Table or Grid choice applies from 768px; phones always get the
  // two-line list (the view menu is hidden there), as on Sales and Transfers.
  const phone = useMobileOverlay()
  const shownView = phone ? "list" : view

  return (
    <CatalogAppearance>
      <TableToolbarSlotProvider>
        <ScrollableContent>
          <div className="flex min-w-0 flex-1 flex-col gap-3 pt-6 md:pt-9">
            <CatalogHeader
              storeId={store.id}
              storeName={store.name}
              view={view}
              onViewChange={setView}
            />
            {persistenceError ? (
              <Alert appearance="dashboard" role="alert">
                <AlertDescription>{persistenceError}</AlertDescription>
                <Button variant="outline" size="sm" onClick={retryPersistence}>
                  Retry saving view
                </Button>
              </Alert>
            ) : null}
            {notice ? (
              <output className="block rounded-[var(--ui-radius-surface)] border border-success-border bg-success px-4 py-3 text-success-foreground">
                {notice}
              </output>
            ) : null}
            <ErrorBoundary errorComponent={WorkspaceError}>
              <Suspense
                fallback={
                  shownView === "table" ? (
                    <CatalogTableSkeleton settings={initialSettings} />
                  ) : (
                    <DirectoryCollectionSkeleton label="catalog items" />
                  )
                }
              >
                <CatalogDataTable
                  initialSettings={initialSettings}
                  storeId={store.id}
                  view={shownView}
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        </ScrollableContent>
      </TableToolbarSlotProvider>
      <CatalogInventorySheet store={store} />
      <CatalogItemSheet
        businessProfileKey={store.businessProfileKey}
        currencyCode={store.currencyCode}
        storeId={store.id}
        onCreated={(name) => setNotice(`${name} added.`)}
        onSaved={(name) => setNotice(`${name} saved.`)}
      />
    </CatalogAppearance>
  )
}

function CatalogInventorySheet({ store }: { store: StoreSummary }) {
  const themeClass = useCatalogThemeClass()
  return <InventoryOperationSheet store={store} popupClassName={themeClass} />
}
