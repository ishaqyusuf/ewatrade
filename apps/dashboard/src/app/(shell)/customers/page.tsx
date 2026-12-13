import { CustomersContent } from "@/components/dashboard/customers-content"
import { PageLoading } from "@/components/dashboard/page-loading"
import { loadCustomerDirectoryState } from "@/hooks/customer-directory-params"
import { canUseSalesOperations } from "@/lib/sales-operations"
import { getServerSession } from "@/lib/session"
import { getActiveTenant } from "@/lib/tenant"
import { redirect } from "next/navigation"
import { Suspense } from "react"

export default async function CustomersRoutePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const session = await getServerSession()

  if (!session) {
    redirect("/login")
  }

  const ctx = await getActiveTenant(session.user.id)

  if (!ctx) {
    redirect("/login?error=no_tenant")
  }

  if (!canUseSalesOperations(ctx.membership.role)) {
    redirect("/")
  }

  const store = ctx.activeStore ?? ctx.stores[0] ?? null

  if (!store) {
    redirect("/setup")
  }

  const { customerQuery, customerShow } =
    await loadCustomerDirectoryState(searchParams)

  return (
    <Suspense fallback={<PageLoading />}>
      <CustomersContent
        store={store}
        role={ctx.membership.role}
        canWriteCustomers={
          ctx.membership.staffAccessMode !== "SCOPED" ||
          ["OWNER", "ADMIN"].includes(ctx.membership.role)
        }
        tenantId={ctx.tenant.id}
        userId={session.user.id}
        search={customerQuery}
        filter={customerShow ?? "all"}
      />
    </Suspense>
  )
}
