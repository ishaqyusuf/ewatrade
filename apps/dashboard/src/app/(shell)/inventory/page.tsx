import { InventoryPage } from "@/components/dashboard/inventory-page"
import { InventoryTableSkeleton } from "@/components/tables/inventory/skeleton"
import { canOperateInventory } from "@/lib/inventory-operations"
import { inventoryPageAccess } from "@/lib/inventory-page-access"
import { getServerSession } from "@/lib/session"
import { getActiveTenant } from "@/lib/tenant"
import { HydrateClient, prefetch, trpc } from "@/trpc/server"
import { getInitialTableSettings } from "@/utils/columns"
import { getInitialDirectoryView } from "@/utils/directory-views"
import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

export const metadata: Metadata = {
  title: "Inventory | EwaTrade",
}

export default async function InventoryRoutePage({
  searchParams,
}: { searchParams?: Promise<{ inventoryScope?: string | string[] }> } = {}) {
  const session = await getServerSession()

  if (!session) {
    redirect("/login")
  }

  const ctx = await getActiveTenant(session.user.id)

  if (!ctx) {
    redirect("/login?error=no_tenant")
  }

  if (
    !canOperateInventory(ctx.membership.role, ctx.membership.staffAccessMode)
  ) {
    redirect("/")
  }

  const store = ctx.activeStore ?? ctx.stores[0] ?? null

  if (!store) {
    redirect("/setup")
  }

  // Overview links stay on the current authorized store without changing preferences.
  const allStores =
    ctx.inventoryScope === "all" &&
    (await searchParams)?.inventoryScope !== "active"
  const identity = { userId: session.user.id, tenantId: ctx.tenant.id }
  const [initialSettings, initialViewSettings] = await Promise.all([
    getInitialTableSettings("inventory", identity),
    getInitialDirectoryView("inventory", identity),
  ])

  void Promise.allSettled([
    prefetch(
      trpc.inventory.balanceReport.queryOptions({
        storeId: allStores ? undefined : store.id,
      }),
    ),
  ])

  return (
    <HydrateClient>
      <Suspense
        fallback={<InventoryTableSkeleton settings={initialSettings} />}
      >
        <InventoryPage
          {...inventoryPageAccess(ctx)}
          store={store}
          allStores={allStores}
          initialSettings={initialSettings}
          initialViewSettings={initialViewSettings}
        />
      </Suspense>
    </HydrateClient>
  )
}
