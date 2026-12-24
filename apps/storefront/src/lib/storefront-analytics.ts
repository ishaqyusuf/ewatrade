import { auth } from "@ewatrade/auth"
import { prisma } from "@ewatrade/db"
import { isQaAnalyticsPrincipal } from "@ewatrade/events/qa-policy-server"
import { createStorefrontAnalyticsHandlers } from "@ewatrade/events/storefront-server"
import { loadFactoryStorefront } from "./storefront-factory"

export const storefrontAnalytics = createStorefrontAnalyticsHandlers({
  resolveMerchant: async (request) => {
    const { load } = await loadFactoryStorefront(
      prisma,
      request.headers.get("host") ?? "",
    )
    if (load.status !== "ready" || load.scope.mode !== "live") return null
    if (!(await analyticsVisitorAllowed(request, load.scope.tenantId)))
      return null
    return {
      tenantId: load.scope.tenantId,
      name: load.snapshot.resources.business.name,
    }
  },
})

export async function analyticsVisitorAllowed(
  request: Request,
  tenantId: string,
) {
  if (
    /bot\b|crawler|spider|headlesschrome|lighthouse|facebookexternalhit|whatsapp\//i.test(
      request.headers.get("user-agent") ?? "",
    )
  )
    return false
  const session = await auth.api.getSession({ headers: request.headers })
  if (isQaAnalyticsPrincipal({ email: session?.user.email })) return false
  const [tenant, stored] = await Promise.all([
    prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        isActive: true,
        dataClassification: true,
        ...(session
          ? {
              users: {
                where: { userId: session.user.id, status: "ACTIVE" as const },
                take: 1,
                select: { userId: true },
              },
            }
          : {}),
      },
    }),
    session
      ? prisma.session.findUnique({
          where: { id: session.session.id },
          select: { qaAuthorizationId: true },
        })
      : null,
  ])
  return Boolean(
    tenant?.isActive &&
      tenant.dataClassification === "LIVE" &&
      (!session ||
        (stored && !stored.qaAuthorizationId && tenant.users?.length === 0)),
  )
}
