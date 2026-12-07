import { ProductReviewsPage } from "@/components/product-reviews/product-reviews-page"
import { canUseSalesOperations } from "@/lib/sales-operations"
import { getServerSession } from "@/lib/session"
import { getActiveTenant } from "@/lib/tenant"
import { canManageTenant, normalizeRole } from "@ewatrade/auth/roles"
import { redirect } from "next/navigation"

export const metadata = { title: "Reviews | EwaTrade" }

/** Product reviews across all items; the API rechecks role on every read and write. */
export default async function Page() {
  const session = await getServerSession()
  if (!session) redirect("/login")
  const ctx = await getActiveTenant(session.user.id)
  if (!ctx || !canUseSalesOperations(ctx.membership.role)) redirect("/")
  const role = normalizeRole(ctx.membership.role)
  return (
    <ProductReviewsPage
      key={ctx.tenant.id}
      showStoreLink={Boolean(role && canManageTenant(role))}
    />
  )
}
