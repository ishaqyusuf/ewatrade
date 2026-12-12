"use client"

import { WorkspaceError } from "@/components/dashboard/workspace-error"
import { ScrollableContent } from "@/components/scrollable-content"
import { CustomerRequests } from "@/components/service-work/customer-requests"
import { ServiceWorkHeader } from "@/components/service-work/service-work-header"
import { ServiceJobSheet } from "@/components/sheets/service-job-sheet"
import { ServiceRequestSheet } from "@/components/sheets/service-request-sheet"
import { ServiceSettingsSheet } from "@/components/sheets/service-settings-sheet"
import { TableToolbarSlotProvider } from "@/components/tables/core"
import { ServiceWorkDataTable } from "@/components/tables/service-work/data-table"
import { ServiceWorkTableSkeleton } from "@/components/tables/service-work/skeleton"
import { useDirectoryView } from "@/hooks/use-directory-view"
import { useMobileOverlay } from "@/hooks/use-mobile-overlay"
import { useServiceWorkParams } from "@/hooks/use-service-work-params"
import type { DirectoryViewSettings } from "@/utils/directory-view-settings"
import type { TableSettings } from "@/utils/table-settings"
import { Alert, AlertDescription, Button } from "@ewatrade/ui"
import { ErrorBoundary } from "next/dist/client/components/error-boundary"
import { Suspense } from "react"

type StoreSummary = {
  currencyCode: string
  id: string
  name: string
}

export function ServiceJobsPage({
  canManage,
  store,
  timeZone,
  initialSettings,
  initialViewSettings,
}: {
  canManage: boolean
  store: StoreSummary
  timeZone: string
  initialSettings?: Partial<TableSettings>
  initialViewSettings: DirectoryViewSettings
}) {
  const { tab } = useServiceWorkParams()
  const showRequests = canManage && tab === "requests"
  const { view, setView, persistenceError, retryPersistence } =
    useDirectoryView({
      pageId: "service-work",
      queryKey: "serviceView",
      initialSettings: initialViewSettings,
    })
  // Phones hide the view menu and always get the readable list.
  const phone = useMobileOverlay()
  const shownView = phone ? "list" : view
  return (
    <TableToolbarSlotProvider>
      <ScrollableContent>
        <div className="flex min-w-0 flex-1 flex-col gap-4 pt-6 md:pt-9 pb-24 sm:pb-8">
          <ServiceWorkHeader
            canManage={canManage}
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
          <ErrorBoundary errorComponent={WorkspaceError}>
            <Suspense
              fallback={
                <ServiceWorkTableSkeleton
                  initialSettings={initialSettings}
                  view={shownView}
                />
              }
            >
              {showRequests ? (
                <CustomerRequests storeId={store.id} timeZone={timeZone} />
              ) : (
                <ServiceWorkDataTable
                  initialSettings={initialSettings}
                  canManage={canManage}
                  storeId={store.id}
                  timeZone={timeZone}
                  view={shownView}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        </div>
      </ScrollableContent>
      {canManage ? (
        <>
          <ServiceRequestSheet store={store} />
          <ServiceSettingsSheet
            currencyCode={store.currencyCode}
            storeId={store.id}
          />
        </>
      ) : null}
      <ServiceJobSheet canManage={canManage} storeId={store.id} />
    </TableToolbarSlotProvider>
  )
}
