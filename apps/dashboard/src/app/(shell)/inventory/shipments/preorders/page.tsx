import { PreordersPage } from "@/components/preorders/preorders-page"
import { inventoryPageAccess } from "@/lib/inventory-page-access"
import { getServerSession } from "@/lib/session"
import { getActiveTenant } from "@/lib/tenant"
import { HydrateClient, prefetch, trpc } from "@/trpc/server"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

export const metadata: Metadata = { title: "Preorders | EwaTrade" }

export default async function Page() {
  const session = await getServerSession()
  if (!session) redirect("/login")
  const ctx = await getActiveTenant(session.user.id)
  if (!ctx) redirect("/login?error=no_tenant")
  // Preorder money is Finance data, so it shares the Shipments owner/admin gate.
  if (!["OWNER", "ADMIN"].includes(ctx.membership.role.toUpperCase()))
    redirect("/inventory")
  const store = ctx.activeStore ?? ctx.stores[0]
  if (!store) redirect("/setup")
  prefetch(trpc.finance.book.queryOptions())
  return (
    <HydrateClient>
      <PreordersPage
        store={store}
        storePicker={inventoryPageAccess(ctx).storePicker}
      />
    </HydrateClient>
  )
}
