import { SetupDomain } from "@/components/domain-intent/setup-domain"
import { getServerSession } from "@/lib/session"
import { getActiveTenant } from "@/lib/tenant"
import { redirect } from "next/navigation"

export const metadata = {
  title: "Your domain — EwaTrade",
  robots: { index: false, follow: false },
}

function one(value: string | string[] | undefined) {
  const text = Array.isArray(value) ? value[0] : value
  const trimmed = text?.trim() ?? ""
  return /^[A-Za-z0-9_-]{1,64}$/.test(trimmed) ? trimmed : null
}

/**
 * End of onboarding (and the re-check email link, and the Paystack return):
 * pay for the domain picked on the marketing site, then watch it connect.
 */
export default async function SetupDomainPage({
  searchParams,
}: {
  searchParams: Promise<{
    intent?: string | string[]
    domainOrderId?: string | string[]
  }>
}) {
  const session = await getServerSession()
  if (!session) redirect("/login?next=/setup/domain")
  const params = await searchParams
  const ctx = await getActiveTenant(session.user.id)
  if (!ctx) redirect("/setup")
  return (
    <SetupDomain
      intentId={one(params.intent)}
      domainOrderId={one(params.domainOrderId)}
      storeName={ctx.tenant.name}
    />
  )
}
