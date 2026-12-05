import { describe, expect, test } from "bun:test"
import type { DashboardNavContext, DashboardNavItem } from "./navigation"
import {
  canAccessDashboardPath,
  getDashboardNavItem,
  getDashboardNavigation,
  getDashboardPageTitle,
  getDashboardRoleLabel,
  getSidebarNavItems,
} from "./navigation"

function context(
  overrides: Partial<DashboardNavContext> = {},
): DashboardNavContext {
  return {
    hasActiveSellableItems: false,
    hasCatalogItems: false,
    hasCustomers: false,
    hasOrders: false,
    hasPrescriptionCommerce: false,
    hasProductItems: false,
    hasReportableActivity: false,
    hasServiceItems: false,
    hasServiceJobs: false,
    hasStaff: false,
    websiteDomainsEnabled: true,
    ...overrides,
  }
}

function flatten(items: DashboardNavItem[]): DashboardNavItem[] {
  return items.flatMap((item) => [item, ...flatten(item.children ?? [])])
}

describe("dashboard navigation policy", () => {
  test("Store settings are available only to business administrators", () => {
    for (const role of ["OWNER", "ADMIN"]) {
      expect(canAccessDashboardPath("/settings/stores", role, context())).toBe(
        true,
      )
      expect(
        flatten(getDashboardNavigation(role, context())).some(
          (item) => item.href === "/settings/stores",
        ),
      ).toBe(true)
    }
    for (const role of ["MANAGER", "OPERATOR", "CASHIER"]) {
      expect(canAccessDashboardPath("/settings/stores", role, context())).toBe(
        false,
      )
      expect(
        flatten(getDashboardNavigation(role, context())).some(
          (item) => item.href === "/settings/stores",
        ),
      ).toBe(false)
    }
  })

  test("keeps permitted primary pages available when a new business has no records", () => {
    const ownerItems = getDashboardNavigation("OWNER", context())

    expect(ownerItems.map((item) => item.href)).toEqual([
      "/assistant",
      "/",
      "/conversations",
      "/catalog",
      "/storefront",
      "/inventory",
      "/sales",
      "/services",
      "/website-requests",
      "/customers",
      "/activity",
      "/staff",
      "/finance",
      "/analytics",
      "/settings",
    ])
    expect(canAccessDashboardPath("/sales", "OWNER", context())).toBe(true)
    expect(canAccessDashboardPath("/services", "OWNER", context())).toBe(true)
    expect(ownerItems.some((item) => item.href === "/customers")).toBe(true)
  })

  test("shows full page coverage for a mixed pharmacy business", () => {
    const fullBusiness = context({
      businessProfileKey: "pharmacy-health-retail",
      operatingModel: "products_and_services",
    })
    const ownerItems = getDashboardNavigation("OWNER", fullBusiness)
    const adminItems = getDashboardNavigation("ADMIN", fullBusiness)

    expect(ownerItems.map((item) => item.href)).toEqual([
      "/assistant",
      "/",
      "/conversations",
      "/catalog",
      "/storefront",
      "/inventory",
      "/sales",
      "/services",
      "/prescriptions",
      "/website-requests",
      "/customers",
      "/activity",
      "/staff",
      "/finance",
      "/analytics",
      "/settings",
    ])
    expect(adminItems).toEqual(ownerItems)
    expect(new Set(flatten(ownerItems).map((item) => item.href)).size).toBe(38)
  })

  test("hides and redirects Website & domain until launch approval", () => {
    for (const websiteDomainsEnabled of [false, undefined]) {
      const off = context({ websiteDomainsEnabled })
      expect(
        flatten(getDashboardNavigation("OWNER", off)).some(
          (item) => item.href === "/settings/domains",
        ),
      ).toBe(false)
      expect(canAccessDashboardPath("/settings/domains", "OWNER", off)).toBe(
        false,
      )
    }
    expect(
      canAccessDashboardPath("/settings/domains", "OWNER", context()),
    ).toBe(true)
  })

  test("nests every existing Finance, Reports, and Settings page", () => {
    const items = getDashboardNavigation(
      "OWNER",
      context({ businessProfileKey: "pharmacy-health-retail" }),
    )
    const finance = items.find((item) => item.href === "/finance")
    const reports = items.find((item) => item.href === "/analytics")
    const settings = items.find((item) => item.href === "/settings")

    expect(finance?.children?.map((item) => item.href)).toEqual([
      "/finance",
      "/finance/spending",
      "/finance/accounts",
      "/finance/payments",
      "/finance/bank",
      "/finance/suppliers",
      "/customer-ledger",
      "/finance/reports",
    ])
    expect(reports?.children?.map((item) => item.href)).toEqual([
      "/analytics",
      "/service-commerce/reports",
      "/prescriptions/reports",
    ])
    expect(settings?.children?.map((item) => item.href)).toEqual([
      "/settings",
      "/settings/logo",
      "/settings/stores",
      "/settings/billing",
      "/settings/receipts",
      "/settings/returns",
      "/settings/service-commerce",
      "/settings/whatsapp-messages",
      "/settings/domains",
      "/settings/channels",
      "/settings/notifications",
      "/settings/compliance",
    ])
    expect(
      flatten(items).some((item) => item.href === "/settings/prescriptions"),
    ).toBe(false)
  })

  test("keeps child route permissions aligned with their specific pages", () => {
    const managerItems = getDashboardNavigation("MANAGER")
    const managerReports = managerItems.find(
      (item) => item.href === "/analytics",
    )

    expect(managerItems.some((item) => item.href === "/finance")).toBe(false)
    expect(managerItems.some((item) => item.href === "/settings")).toBe(false)
    expect(managerReports?.children?.map((item) => item.href)).toEqual([
      "/analytics",
      "/service-commerce/reports",
    ])
    expect(canAccessDashboardPath("/analytics", "MANAGER")).toBe(true)
    expect(canAccessDashboardPath("/service-commerce/reports", "MANAGER")).toBe(
      true,
    )
    expect(canAccessDashboardPath("/prescriptions/reports", "MANAGER")).toBe(
      false,
    )
    expect(canAccessDashboardPath("/prescriptions", "MANAGER")).toBe(true)
    expect(canAccessDashboardPath("/settings", "MANAGER")).toBe(false)
  })

  test("uses the selected operating model to show matching work families", () => {
    const productsContext = context({ operatingModel: "products" })
    const servicesContext = context({ operatingModel: "services" })
    const mixedContext = context({ operatingModel: "products_and_services" })
    const products = getDashboardNavigation("OWNER", productsContext)
    const services = getDashboardNavigation("OWNER", servicesContext)
    const mixed = getDashboardNavigation("OWNER", mixedContext)

    expect(products.some((item) => item.href === "/sales")).toBe(true)
    expect(products.some((item) => item.href === "/services")).toBe(false)
    expect(services.some((item) => item.href === "/sales")).toBe(false)
    expect(services.some((item) => item.href === "/services")).toBe(true)
    expect(mixed.some((item) => item.href === "/sales")).toBe(true)
    expect(mixed.some((item) => item.href === "/services")).toBe(true)
    expect(products.some((item) => item.href === "/customers")).toBe(true)
    expect(services.some((item) => item.href === "/customers")).toBe(true)
    expect(getDashboardNavItem("/services", "OWNER", productsContext)).toBe(
      undefined,
    )
    expect(
      getDashboardNavItem("/services", "OWNER", servicesContext)?.label,
    ).toBe("Service jobs")
    expect(canAccessDashboardPath("/services", "OWNER", productsContext)).toBe(
      true,
    )
    expect(
      canAccessDashboardPath("/prescriptions", "OWNER", productsContext),
    ).toBe(true)
  })

  test("derives work families from profiles and reserves prescription surfaces for pharmacy", () => {
    const productProfile = getDashboardNavigation(
      "OWNER",
      context({ businessProfileKey: "general-retail-groceries" }),
    )
    const serviceProfile = getDashboardNavigation(
      "OWNER",
      context({ businessProfileKey: "laundry-dry-cleaning" }),
    )
    const pharmacyProfile = getDashboardNavigation(
      "OWNER",
      context({ businessProfileKey: "pharmacy-health-retail" }),
    )
    const explicitServices = getDashboardNavigation(
      "OWNER",
      context({
        businessProfileKey: "general-retail-groceries",
        operatingModel: "services",
      }),
    )

    expect(productProfile.some((item) => item.href === "/sales")).toBe(true)
    expect(productProfile.some((item) => item.href === "/services")).toBe(false)
    expect(serviceProfile.some((item) => item.href === "/sales")).toBe(false)
    expect(serviceProfile.some((item) => item.href === "/services")).toBe(true)
    expect(serviceProfile.some((item) => item.href === "/customers")).toBe(true)
    expect(explicitServices.some((item) => item.href === "/sales")).toBe(false)
    expect(explicitServices.some((item) => item.href === "/services")).toBe(
      true,
    )
    expect(pharmacyProfile.some((item) => item.href === "/prescriptions")).toBe(
      true,
    )
    expect(
      pharmacyProfile
        .find((item) => item.href === "/analytics")
        ?.children?.some((item) => item.href === "/prescriptions/reports"),
    ).toBe(true)
    expect(
      pharmacyProfile
        .find((item) => item.href === "/settings")
        ?.children?.some((item) => item.href === "/settings/compliance"),
    ).toBe(true)
    expect(
      canAccessDashboardPath(
        "/prescriptions/reports",
        "OWNER",
        context({
          businessProfileKey: "general-retail-groceries",
        }),
      ),
    ).toBe(true)
    expect(
      canAccessDashboardPath(
        "/settings/compliance",
        "OWNER",
        context({
          businessProfileKey: "general-retail-groceries",
        }),
      ),
    ).toBe(true)
  })

  test("preserves attendant and limited-role access", () => {
    expect(getDashboardNavigation("CASHIER").map((item) => item.href)).toEqual([
      "/assistant",
      "/",
      "/conversations",
      "/sales",
      "/services",
      "/website-requests",
      "/customers",
      "/activity",
    ])
    expect(getDashboardNavigation("OPERATOR").map((item) => item.href)).toEqual(
      getDashboardNavigation("CASHIER").map((item) => item.href),
    )
    expect(getDashboardNavigation("SUPPORT").map((item) => item.href)).toEqual([
      "/",
    ])
    expect(getDashboardNavigation("MEMBER").map((item) => item.href)).toEqual([
      "/",
    ])
  })

  test("General new and exact saved chats follow canonical operational roles in either staff mode", () => {
    for (const staffAccessMode of ["LEGACY", "SCOPED"] as const) {
      const scope = context({ staffAccessMode, catalogEditor: false })
      for (const role of ["OWNER", "ADMIN", "MANAGER", "CASHIER", "OPERATOR"]) {
        expect(canAccessDashboardPath("/assistant", role, scope)).toBe(true)
        expect(
          canAccessDashboardPath("/assistant/c/saved-chat", role, scope),
        ).toBe(true)
        expect(
          getDashboardNavigation(role, scope).some(
            (item) => item.href === "/assistant",
          ),
        ).toBe(true)
        expect(
          getDashboardNavItem("/assistant/c/saved-chat", role, scope)?.href,
        ).toBe("/assistant")
      }
      for (const role of ["SUPPORT", "MEMBER", "unknown", null]) {
        expect(canAccessDashboardPath("/assistant", role, scope)).toBe(false)
        expect(
          canAccessDashboardPath("/assistant/c/saved-chat", role, scope),
        ).toBe(false)
        expect(
          getDashboardNavigation(role, scope).some(
            (item) => item.href === "/assistant",
          ),
        ).toBe(false)
      }
      for (const role of ["MANAGER", "CASHIER", "OPERATOR"]) {
        for (const path of [
          "/assistant/setup",
          "/assistant/product",
          "/assistant/c",
          "/assistant/c/",
          "/assistant/c/saved-chat/extra",
          "/assistant/admin",
          "/settings",
          "/finance",
        ]) {
          expect(canAccessDashboardPath(path, role, scope)).toBe(false)
        }
        if (staffAccessMode === "SCOPED")
          expect(canAccessDashboardPath("/staff", role, scope)).toBe(false)
      }
    }
    expect(canAccessDashboardPath("/assistant/setup", "OWNER")).toBe(true)
    expect(canAccessDashboardPath("/assistant/product", "ADMIN")).toBe(true)
  })

  test("requires the platform-admin context for QA maintenance", () => {
    expect(
      getDashboardNavigation("OWNER").some(
        (item) => item.href === "/platform/qa-maintenance",
      ),
    ).toBe(false)
    expect(
      getDashboardNavigation("MEMBER", {
        isPlatformAdmin: true,
        qaMaintenanceAvailable: true,
      }).some((item) => item.href === "/platform/qa-maintenance"),
    ).toBe(true)
    expect(canAccessDashboardPath("/platform/qa-maintenance", "OWNER")).toBe(
      false,
    )
    expect(
      canAccessDashboardPath("/platform/qa-maintenance", "MEMBER", {
        isPlatformAdmin: true,
      }),
    ).toBe(true)
  })

  test("matches the most specific permitted child route", () => {
    expect(getDashboardNavItem("/finance/accounts", "OWNER")?.label).toBe(
      "Money accounts",
    )
    expect(canAccessDashboardPath("/finance/reports/export", "OWNER")).toBe(
      true,
    )
    expect(canAccessDashboardPath("/inventory/stock", "OPERATOR")).toBe(false)
    expect(canAccessDashboardPath("/staff", "MEMBER")).toBe(false)
    expect(canAccessDashboardPath("/unknown-future-page", "MEMBER")).toBe(true)
  })

  test("formats role labels for the dashboard shell", () => {
    expect(getDashboardRoleLabel("OWNER")).toBe("Owner")
    expect(getDashboardRoleLabel(null)).toBe("Guest")
    expect(getDashboardRoleLabel("OPERATOR")).toBe("Sales rep")
  })
})

test("Inventory exposes permitted Operations and Stock transfers children", () => {
  const inventory = getDashboardNavigation("OWNER", context()).find(
    (item) => item.href === "/inventory",
  )
  expect(inventory?.children?.map((item) => item.href)).toEqual([
    "/inventory/operations",
    "/inventory/transfers",
  ])
  expect(
    canAccessDashboardPath("/inventory/operations", "OPERATOR", context()),
  ).toBe(false)
  expect(
    canAccessDashboardPath("/inventory/transfers", "OWNER", context()),
  ).toBe(true)
})

test("scoped roles expose orders and stock without catalog or staff administration", () => {
  const scope = context({ staffAccessMode: "SCOPED", catalogEditor: false })
  expect(canAccessDashboardPath("/inventory", "OPERATOR", scope)).toBe(true)
  expect(canAccessDashboardPath("/inventory", "CASHIER", scope)).toBe(false)
  expect(canAccessDashboardPath("/staff", "MANAGER", scope)).toBe(false)
  expect(canAccessDashboardPath("/catalog", "MANAGER", scope)).toBe(false)
  expect(
    canAccessDashboardPath("/catalog", "MANAGER", {
      ...scope,
      catalogEditor: true,
    }),
  ).toBe(true)
  // Editing items never opens Staff for a scoped manager.
  expect(
    canAccessDashboardPath("/staff", "MANAGER", {
      ...scope,
      catalogEditor: true,
    }),
  ).toBe(false)
  expect(canAccessDashboardPath("/finance", "MANAGER", scope)).toBe(false)
  expect(
    canAccessDashboardPath("/sales/orders/order-1", "CASHIER", scope),
  ).toBe(true)
  // Payment claims open for staff who take payments; the rest of Finance doesn't.
  expect(canAccessDashboardPath("/finance/payments", "CASHIER", scope)).toBe(
    true,
  )
  expect(canAccessDashboardPath("/finance/payments", "MANAGER")).toBe(true)
  expect(canAccessDashboardPath("/finance/accounts", "MANAGER")).toBe(false)
})

test("Free plan hides and blocks finance, staff, suppliers and receipt settings", () => {
  const free = context({ planFeatures: [] })
  const hrefs = flatten(getDashboardNavigation("OWNER", free)).map(
    (item) => item.href,
  )
  for (const href of [
    "/finance",
    "/finance/suppliers",
    "/customer-ledger",
    "/staff",
    "/settings/receipts",
  ]) {
    expect(hrefs).not.toContain(href)
    expect(canAccessDashboardPath(href, "OWNER", free)).toBe(false)
  }
  // Unlisted pages under a gated section stay blocked too.
  expect(canAccessDashboardPath("/finance/bank", "OWNER", free)).toBe(false)
  expect(canAccessDashboardPath("/settings/billing", "OWNER", free)).toBe(true)
  expect(hrefs).toContain("/settings/billing")

  const paid = context({
    planFeatures: ["finance", "invoices", "staff", "suppliers"],
  })
  expect(canAccessDashboardPath("/finance/bank", "OWNER", paid)).toBe(true)
  expect(canAccessDashboardPath("/settings/receipts", "OWNER", paid)).toBe(true)
  // An unknown plan (read failed) leaves navigation to the API's enforcement.
  expect(canAccessDashboardPath("/finance", "OWNER", context())).toBe(true)
})

test("the top bar title names the deepest sidebar row for the path", () => {
  const items = getDashboardNavigation("OWNER", {
    staffAccessMode: "LEGACY",
  })
  const title = (path: string) => getDashboardPageTitle(path, items)
  expect(title("/")).toBe("Overview")
  expect(title("/sales")).toBe("Sales")
  expect(title("/sales/orders/ord_1")).toBe("Order")
  expect(title("/inventory/operations")).toBe("Stock history")
  expect(title("/finance")).toBe("Finance")
  expect(title("/finance/spending")).toBe("Spending")
  expect(title("/analytics")).toBe("Reports")
  expect(title("/settings/receipts")).toBe("Settings")
  expect(title("/customers/c_1/statement")).toBe("Statement")
  expect(title("/assistant/c/abc")).toBe("Assistant")
})

test("Settings pages leave the sidebar; other areas keep theirs", () => {
  const items = getSidebarNavItems(
    getDashboardNavigation("OWNER", { staffAccessMode: "LEGACY" }),
  )
  expect(items.find((item) => item.href === "/settings")?.children).toBe(
    undefined,
  )
  expect(
    items.find((item) => item.href === "/inventory")?.children?.length,
  ).toBeGreaterThan(0)
})

test("a section hidden from this role's sidebar keeps its own title", () => {
  const items = getDashboardNavigation("OWNER", {
    staffAccessMode: "LEGACY",
    businessProfileKey: "poultry-farm",
  })
  expect(getDashboardPageTitle("/prescriptions", items)).toBe("Prescriptions")
  expect(getDashboardPageTitle("/services", items)).toBe("Service jobs")
})
