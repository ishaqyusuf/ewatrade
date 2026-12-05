import { LogoStudio } from "@/components/business-logo/logo-studio"
import { getServerSession } from "@/lib/session"
import { storefrontUrl } from "@/lib/storefront-url"
import { getActiveTenant } from "@/lib/tenant"
import { HydrateClient, prefetch, trpc } from "@/trpc/server"
import { canManageTenant, normalizeRole } from "@ewatrade/auth/roles"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { LogoStudioSkeleton } from "./skeleton"

export const metadata = { title: "Logo | EwaTrade" }

export default async function LogoSettingsPage() {
  const session = await getServerSession()
  const ctx = session ? await getActiveTenant(session.user.id) : null
  if (!session || !ctx) redirect("/")
  // The logo shows on the public website, so only Owners and Admins (the API
  // checks too).
  const role = normalizeRole(ctx.membership.role)
  if (!role || !canManageTenant(role)) redirect("/settings")

  prefetch(trpc.businessLogo.state.queryOptions())

  const storeCount = ctx.stores.length
  return (
    <HydrateClient>
      <Suspense fallback={<LogoStudioSkeleton />}>
        <LogoStudio
          websiteHost={new URL(storefrontUrl(ctx.tenant.slug)).host}
          storeLabel={
            storeCount === 1
              ? (ctx.stores[0]?.name ?? "1 store")
              : `${storeCount} stores`
          }
        />
      </Suspense>
    </HydrateClient>
  )
}
