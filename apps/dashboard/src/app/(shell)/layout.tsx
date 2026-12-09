import { CatalogCreateAccessProvider } from "@/components/catalog-item/catalog-create-access"
import { catalogDetailAccessFingerprint } from "@/components/catalog-item/detail/read-access"
import { DashboardHeader } from "@/components/dashboard/header"
import { PageLoading } from "@/components/dashboard/page-loading"
import { DashboardPageTitleProvider } from "@/components/dashboard/page-title"
import { DashboardSidebar } from "@/components/dashboard/sidebar"
import { DashboardShellFrame } from "@/components/dashboard/sidebar-state"
import { QuickAssistant } from "@/components/quick-assistant/quick-assistant"
import { GlobalSheetsProvider } from "@/components/sheets/global-sheets-provider"
import {
  SIDEBAR_PIN_COOKIE,
  SIDEBAR_PIN_VALUE,
  canAccessDashboardPath,
  getDashboardNavigation,
} from "@/lib/navigation"
import { getDashboardPlanFeatures } from "@/lib/plan-features"
import {
  canManageSalesReports,
  canUseSalesOperations,
} from "@/lib/sales-operations"
import { getServerSession } from "@/lib/session"
import { setupRedirectPath } from "@/lib/setup-redirect"
import { getActiveTenant } from "@/lib/tenant"
import { canManageTenant, normalizeRole } from "@ewatrade/auth/roles"
import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/website-domains-launch-gate"
import { isQaForbiddenRuntime } from "@ewatrade/utils/qa-policy-server"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { Suspense } from "react"

async function ResolvedShell({ children }: { children: React.ReactNode }) {
  const session = await getServerSession()
  const [headerStore, cookieStore] = await Promise.all([headers(), cookies()])

  if (!session) {
    redirect("/login")
  }

  const ctx = await getActiveTenant(session.user.id)
  // Unfinished setup: keep a domain picked on the website (?domain=&intent=).
  const toSetup = setupRedirectPath(headerStore.get("x-search"))

  // Verified owners already have a Store, but must finish its descriptive setup.
  if (
    ctx &&
    ctx.membership.role === "OWNER" &&
    ctx.stores.some(
      (store) => store.businessOnboarding?.setupStatus === "pending",
    )
  ) {
    redirect(toSetup)
  }

  // No store yet: the owner sets one up; staff can't, so /setup would only
  // send them back here.
  if (
    ctx &&
    ctx.stores.length === 0 &&
    (ctx.staffAccess?.mode === "SCOPED" || ctx.membership.role !== "OWNER")
  )
    redirect("/access-unavailable")
  if (ctx && ctx.stores.length === 0) {
    redirect(toSetup)
  }

  // No tenant membership found: account issue.
  if (!ctx) {
    redirect("/login?error=no_tenant")
  }

  const pathname = headerStore.get("x-pathname") ?? "/"
  const store = ctx.activeStore ?? ctx.stores[0]
  if (!store) {
    redirect(toSetup)
  }
  // A failed plan read leaves navigation ungated; the API still enforces.
  const planFeatures = await getDashboardPlanFeatures(ctx.tenant)
  const navigationContext = {
    staffAccessMode: ctx.membership.staffAccessMode,
    catalogEditor: ctx.membership.catalogEditor,
    isPlatformAdmin: session.user.isPlatformAdmin,
    operatingModel: store.businessOnboarding?.operatingModel,
    businessProfileKey: store.businessOnboarding?.businessProfileKey,
    planFeatures,
    websiteDomainsEnabled: isWebsiteDomainsLaunchApproved(),
    qaMaintenanceAvailable: !isQaForbiddenRuntime(),
  }

  if (
    !canAccessDashboardPath(pathname, ctx.membership.role, navigationContext)
  ) {
    redirect("/")
  }

  const navItems = getDashboardNavigation(
    ctx.membership.role,
    navigationContext,
  )
  const commandPaths = ["/catalog", "/staff"].filter((path) =>
    canAccessDashboardPath(path, ctx.membership.role, navigationContext),
  )
  const membershipRole = normalizeRole(ctx.membership.role)
  const scopedStaff =
    ctx.membership.staffAccessMode === "SCOPED" &&
    !["OWNER", "ADMIN"].includes(ctx.membership.role)

  return (
    <DashboardShellFrame
      initialPinned={
        cookieStore.get(SIDEBAR_PIN_COOKIE)?.value === SIDEBAR_PIN_VALUE
      }
    >
      <DashboardSidebar ctx={ctx} navItems={navItems} />
      <div className="dashboard-shell-content min-h-screen pb-4">
        <DashboardHeader
          commandPaths={commandPaths}
          user={session.user}
          ctx={ctx}
          navItems={navItems}
        />
        <CatalogCreateAccessProvider
          allowed={canAccessDashboardPath(
            "/catalog",
            ctx.membership.role,
            navigationContext,
          )}
        >
          <GlobalSheetsProvider
            access={{
              serviceJobs: canUseSalesOperations(ctx.membership.role),
              manageServiceJobs: canManageSalesReports(ctx.membership.role),
              catalogReadAccessKey: catalogDetailAccessFingerprint({
                membership: ctx.membership,
                staffAccess: ctx.staffAccess,
                storeId: store.id,
              }),
              serviceIntake:
                ["OWNER", "ADMIN"].includes(ctx.membership.role) ||
                (ctx.membership.role === "MANAGER" &&
                  ctx.membership.staffAccessMode === "LEGACY"),
              staffHistory: ["OWNER", "ADMIN"].includes(ctx.membership.role),
              staffDirectory:
                ["OWNER", "ADMIN"].includes(ctx.membership.role) ||
                (ctx.membership.role === "MANAGER" &&
                  ctx.membership.staffAccessMode === "LEGACY"),
              sales: canUseSalesOperations(ctx.membership.role),
              ordersPage: canAccessDashboardPath(
                "/sales",
                ctx.membership.role,
                navigationContext,
              ),
              catalog: canAccessDashboardPath(
                "/catalog",
                ctx.membership.role,
                navigationContext,
              ),
              scopedStaff,
              domains: canAccessDashboardPath(
                "/settings/domains",
                ctx.membership.role,
                navigationContext,
              ),
              finance:
                ["OWNER", "ADMIN"].includes(
                  ctx.membership.role.toUpperCase(),
                ) &&
                (planFeatures?.includes("finance") ?? true),
              connectedBanking:
                membershipRole === "OWNER" || membershipRole === "ADMIN",
              prescriptions:
                !scopedStaff && canUseSalesOperations(ctx.membership.role),
              managePrescriptionSetup: Boolean(
                membershipRole && canManageTenant(membershipRole),
              ),
            }}
            actorUserId={session.user.id}
            store={{
              id: store.id,
              name: store.name,
              currencyCode: store.currencyCode,
              businessProfileKey:
                store.businessOnboarding?.businessProfileKey ?? null,
            }}
            storeIds={ctx.stores.map((item) => item.id)}
            tenantId={ctx.tenant.id}
            timeZone={ctx.tenant.timezone}
          >
            {/* Top bar + this + the wrapper's pb-4 fill exactly one screen. */}
            <main className="flex min-h-[calc(100vh-var(--header-height)-1rem)] min-w-0 flex-col px-4 md:px-6">
              <DashboardPageTitleProvider navItems={navItems}>
                {children}
              </DashboardPageTitleProvider>
            </main>
          </GlobalSheetsProvider>
        </CatalogCreateAccessProvider>
        {canAccessDashboardPath(
          "/assistant",
          ctx.membership.role,
          navigationContext,
        ) ? (
          <QuickAssistant
            key={`${session.user.id}:${ctx.tenant.id}:${store.id}`}
          />
        ) : null}
      </div>
    </DashboardShellFrame>
  )
}

/** The auth/scope read stays authoritative while the initial document can stream feedback. */
export default function ShellLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen px-4 py-6 md:px-6">
          <PageLoading />
        </div>
      }
    >
      <ResolvedShell>{children}</ResolvedShell>
    </Suspense>
  )
}
