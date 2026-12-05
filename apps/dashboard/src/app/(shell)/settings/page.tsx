import { ConnectedAccountsSection } from "@/components/connected-banking/connected-accounts-section"
import {
  SettingsHeader,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-page"
import { getDashboardRoleLabel } from "@/lib/navigation"
import { getDashboardPlanFeatures } from "@/lib/plan-features"
import { getServerSession } from "@/lib/session"
import { getActiveTenant } from "@/lib/tenant"
import { normalizeRole } from "@ewatrade/auth/roles"
import { buttonVariants } from "@ewatrade/ui"
import Link from "next/link"
import { redirect } from "next/navigation"

export const metadata = { title: "General settings | EwaTrade" }

function currencyName(code: string) {
  try {
    const name = new Intl.DisplayNames(["en-NG"], { type: "currency" }).of(code)
    return name && name !== code ? `${name} (${code})` : code
  } catch {
    return code
  }
}

function timeZoneLabel(timeZone: string) {
  const city = timeZone.split("/").pop()?.replaceAll("_", " ") ?? timeZone
  try {
    const short = new Intl.DateTimeFormat("en-NG", {
      timeZone,
      timeZoneName: "short",
    })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value
    return short ? `${city} time (${short})` : city
  } catch {
    return timeZone
  }
}

export default async function GeneralSettingsPage() {
  const session = await getServerSession()
  const ctx = session ? await getActiveTenant(session.user.id) : null

  if (!session || !ctx) {
    redirect("/")
  }

  const store = ctx.activeStore ?? ctx.stores[0]
  const currency = store?.currencyCode ?? ctx.tenant.currencyCode
  const role = normalizeRole(ctx.membership.role)
  const showConnectedAccounts =
    (role === "OWNER" || role === "ADMIN") &&
    (await getDashboardPlanFeatures(ctx.tenant))?.includes("finance") === false

  return (
    <SettingsPage>
      <SettingsHeader title="General" />
      <SettingsSection title="Business">
        <SettingsRow
          label="Logo"
          description={
            ctx.tenant.logoMarkSrc
              ? "On your website, tab and dashboard"
              : "Not added yet"
          }
        >
          <span className="flex items-center gap-3">
            {ctx.tenant.logoMarkSrc ? (
              <img
                src={ctx.tenant.logoMarkSrc}
                alt=""
                width={36}
                height={36}
                className="size-9 rounded-lg border border-border bg-white object-contain p-0.5"
              />
            ) : null}
            <Link
              href="/settings/logo"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {ctx.tenant.logoMarkSrc ? "Change" : "Add logo"}
            </Link>
          </span>
        </SettingsRow>
        <SettingsRow label="Business name">
          <span className="text-sm font-medium">{ctx.tenant.name}</span>
        </SettingsRow>
        <SettingsRow label="Currency">
          <span className="text-sm font-medium">{currencyName(currency)}</span>
        </SettingsRow>
        <SettingsRow label="Time zone">
          <span className="text-sm font-medium">
            {timeZoneLabel(ctx.tenant.timezone)}
          </span>
        </SettingsRow>
        <SettingsRow label="Current store">
          <span className="text-sm font-medium">
            {store?.name ?? "Not set"}
          </span>
        </SettingsRow>
      </SettingsSection>
      {showConnectedAccounts ? (
        <ConnectedAccountsSection showRecordedBalances={false} />
      ) : null}
      <SettingsSection title="Your account">
        <SettingsRow label="Signed in as">
          <span className="grid min-w-0 text-right text-sm font-medium [overflow-wrap:anywhere]">
            {session.user.displayName ?? session.user.email}
            {session.user.displayName ? (
              <span className="font-normal text-muted-foreground">
                {session.user.email}
              </span>
            ) : null}
          </span>
        </SettingsRow>
        <SettingsRow label="Role">
          <span className="text-sm font-medium">
            {getDashboardRoleLabel(ctx.membership.role)}
          </span>
        </SettingsRow>
      </SettingsSection>
    </SettingsPage>
  )
}
