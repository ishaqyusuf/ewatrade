import { MOBILE_CATALOG_LABELS } from "./catalog-wording"

import type { IconKeys } from "@/components/ui/icon"
import type { LinkProps } from "expo-router"

import { normalizeMobileRole } from "./mobile-roles"
import type { RetailOpsPlanFeature } from "./retail-ops-subscription"
import type { MobileWorkspaceFeatureAvailability } from "./workspace-feature-availability"

export type AdminTabKey = "home" | "orders" | "catalog" | "more"
export type AdminCatalogTabLabel =
  (typeof MOBILE_CATALOG_LABELS)[keyof typeof MOBILE_CATALOG_LABELS]
export type AdminManagementRole = "OWNER" | "ADMIN" | "MANAGER"

export type AdminTabDefinition = {
  href: LinkProps["href"]
  icon: IconKeys
  key: AdminTabKey
  label: string
  routeName: "admin-home" | "orders" | "catalog" | "more"
  testID: string
}

export type AdminMoreItemId =
  | "inventory"
  | "shopping-trips"
  | "shopping-access"
  | "analytics"
  | "payments-received"
  | "finance"
  | "shipments"
  | "order-reminders"
  | "receipt-settings"
  | "returns-refunds"
  | "whatsapp-messages"
  | "team"
  | "customers"
  | "service-work"
  | "website-domain"
  | "plan-billing"
  | "app-theme"
  | "app-lock"
  | "sync-offline"
  | "app-updates"
  | "assistant-whatsapp"
  | "alerts"
  | "shops"
  | "account"
  | "about"
  | "sign-out"

export type AdminMoreItem = {
  action:
    | { href: LinkProps["href"]; kind: "route" }
    | { kind: "theme" }
    | { kind: "sign-out" }
  disabled?: boolean
  icon: IconKeys
  id: AdminMoreItemId
  label: string
}

export type AdminMoreSection = {
  id: "store-tools" | "storefront-plan" | "offline" | "account-settings"
  items: AdminMoreItem[]
  title:
    | "Store tools"
    | "Storefront & plan"
    | "Offline & sync"
    | "Account settings"
}

export function canAccessAdminTabs(role: string | undefined) {
  const normalizedRole = normalizeMobileRole(role)
  return (
    normalizedRole === "OWNER" ||
    normalizedRole === "ADMIN" ||
    normalizedRole === "MANAGER"
  )
}

export function getAdminCatalogTabLabel(
  availability: MobileWorkspaceFeatureAvailability,
): AdminCatalogTabLabel {
  if (availability.hasProductItems && !availability.hasServiceItems) {
    return MOBILE_CATALOG_LABELS.product
  }
  if (availability.hasServiceItems && !availability.hasProductItems) {
    return MOBILE_CATALOG_LABELS.service
  }
  return MOBILE_CATALOG_LABELS.mixed
}

export function getAdminTabDefinitions(
  catalogLabel: AdminCatalogTabLabel,
): AdminTabDefinition[] {
  return [
    {
      href: "/admin-home",
      icon: "House",
      key: "home",
      label: "Home",
      routeName: "admin-home",
      testID: "admin-tab-home",
    },
    {
      href: "/orders" as LinkProps["href"],
      icon: "ReceiptText",
      key: "orders",
      label: "Orders",
      routeName: "orders",
      testID: "admin-tab-orders",
    },
    {
      href: "/catalog" as LinkProps["href"],
      icon: catalogLabel === "Services" ? "Wrench" : "Warehouse",
      key: "catalog",
      label: catalogLabel,
      routeName: "catalog",
      testID: "admin-tab-catalog",
    },
    {
      href: "/more" as LinkProps["href"],
      icon: "more",
      key: "more",
      label: "More",
      routeName: "more",
      testID: "admin-tab-more",
    },
  ]
}

export function getAdminDockLabels(catalogLabel: AdminCatalogTabLabel) {
  const tabs = getAdminTabDefinitions(catalogLabel)
  return [tabs[0]?.label, tabs[1]?.label, "+", tabs[2]?.label, tabs[3]?.label]
}

// More-menu entries the plan must include; the API enforces the same gates.
const PLAN_FEATURE_BY_ITEM: Partial<
  Record<AdminMoreItemId, RetailOpsPlanFeature>
> = {
  finance: "finance",
  shipments: "finance",
  "order-reminders": "orderReminders",
  "receipt-settings": "invoices",
  team: "staff",
}

export function buildAdminMoreSections({
  availability,
  planFeatures,
  role,
  shoppingAccessEnabled = false,
  shopsFollowed = false,
  staffAccessMode,
  websiteDomainsEnabled = false,
}: {
  /** Shopping errand app flag (isShoppingErrandEnabled). */
  shoppingAccessEnabled?: boolean
  /** The person follows shops as a shopper (shop codes H5). */
  shopsFollowed?: boolean
  availability: MobileWorkspaceFeatureAvailability
  /** Unknown (offline or unread) plans are not gated here. */
  planFeatures?: readonly RetailOpsPlanFeature[]
  role: AdminManagementRole
  staffAccessMode?: "LEGACY" | "SCOPED"
  /** Website & domain launch gate from the API; hidden unless true. */
  websiteDomainsEnabled?: boolean
}): AdminMoreSection[] {
  const storeItems: AdminMoreItem[] = [
    {
      action: { href: "/stock-intake-modal", kind: "route" },
      disabled: !availability.hasProductItems,
      icon: "Warehouse",
      id: "inventory",
      label: "Inventory",
    },
    {
      action: { href: "/reports-modal", kind: "route" },
      icon: "analytics",
      id: "analytics",
      label: "Reports",
    },
    {
      action: {
        href: "/payments-received-modal" as LinkProps["href"],
        kind: "route",
      },
      icon: "CreditCard",
      id: "payments-received",
      label: "Payments received",
    },
    {
      action: { href: "/staff-invite-modal", kind: "route" },
      icon: "Users",
      id: "team",
      label: "Team",
    },
    {
      action: { href: "/customer-book-modal", kind: "route" },
      icon: "User",
      id: "customers",
      label: "Customers",
    },
  ]

  if (availability.hasServiceItems || availability.hasServiceJobs) {
    storeItems.push({
      action: { href: "/service-jobs-modal", kind: "route" },
      icon: "Wrench",
      id: "service-work",
      label: "Service work",
    })
  }

  if (staffAccessMode === "SCOPED" && role === "MANAGER") {
    const allowed = new Set(["inventory", "payments-received"])
    for (let index = storeItems.length - 1; index >= 0; index--) {
      const item = storeItems[index]
      if (item && !allowed.has(item.id)) storeItems.splice(index, 1)
    }
  }
  const storefrontItems: AdminMoreItem[] = []
  if (role === "OWNER" || role === "ADMIN") {
    storeItems.push({
      action: { href: "/finance-modal" as LinkProps["href"], kind: "route" },
      icon: "ReceiptText",
      id: "finance",
      label: "Spending & finance",
    })
    storeItems.push({
      action: { href: "/shipments-modal" as LinkProps["href"], kind: "route" },
      disabled: !availability.hasProductItems,
      icon: "Truck",
      id: "shipments",
      label: "Shipments",
    })
    storeItems.push({
      action: {
        href: "/order-reminder-settings-modal" as LinkProps["href"],
        kind: "route",
      },
      icon: "Bell",
      id: "order-reminders",
      label: "Order reminders",
    })
    storeItems.push({
      action: {
        href: "/receipt-settings-modal" as LinkProps["href"],
        kind: "route",
      },
      icon: "ReceiptText",
      id: "receipt-settings",
      label: "Receipt settings",
    })
    storeItems.push({
      action: {
        href: "/return-refund-settings-modal" as LinkProps["href"],
        kind: "route",
      },
      icon: "Undo2",
      id: "returns-refunds",
      label: "Returns and refunds",
    })
    storeItems.push({
      action: {
        href: "/whatsapp-messages-settings-modal" as LinkProps["href"],
        kind: "route",
      },
      icon: "WhatsApp",
      id: "whatsapp-messages",
      label: "WhatsApp messages",
    })
    if (shopsFollowed)
      storeItems.push({
        action: { href: "/shop/shops" as LinkProps["href"], kind: "route" },
        icon: "Store",
        id: "shops",
        label: "Shops you follow",
      })
    if (shoppingAccessEnabled)
      storeItems.push(
        {
          action: {
            href: "/shopping" as LinkProps["href"],
            kind: "route",
          },
          icon: "ShoppingCart",
          id: "shopping-trips",
          label: "Shopping",
        },
        {
          action: {
            href: "/shopping-access" as LinkProps["href"],
            kind: "route",
          },
          icon: "ShoppingBag",
          id: "shopping-access",
          label: "Shopping access",
        },
      )
    if (websiteDomainsEnabled)
      storefrontItems.push({
        action: {
          href: "/domain-management-modal" as LinkProps["href"],
          kind: "route",
        },
        icon: "Globe",
        id: "website-domain",
        label: "Website & domain",
      })
    storefrontItems.push({
      action: { href: "/subscription-modal", kind: "route" },
      icon: "CreditCard",
      id: "plan-billing",
      label: "Plan & billing",
    })
  }

  if (planFeatures) {
    for (let index = storeItems.length - 1; index >= 0; index--) {
      const feature = PLAN_FEATURE_BY_ITEM[storeItems[index]?.id ?? "inventory"]
      if (feature && !planFeatures.includes(feature))
        storeItems.splice(index, 1)
    }
  }

  const sections: AdminMoreSection[] = [
    {
      id: "store-tools",
      items: storeItems,
      title: "Store tools",
    },
  ]

  if (storefrontItems.length > 0) {
    sections.push({
      id: "storefront-plan",
      items: storefrontItems,
      title: "Storefront & plan",
    })
  }

  sections.push(
    {
      id: "offline",
      items: [
        {
          action: { href: "/sync-status-modal", kind: "route" },
          icon: "RefreshCw",
          id: "sync-offline",
          label: "Sync & offline settings",
        },
      ],
      title: "Offline & sync",
    },
    ...buildAccountSections({ alerts: true }),
  )

  return staffAccessMode === "SCOPED" && role === "MANAGER"
    ? sections.filter((section) => section.id !== "offline")
    : sections
}

/** Device/account actions are also available outside the management tabs. */
export function buildAccountSections({
  alerts = false,
}: {
  /** Owners, admins and managers get business alerts on this phone. */
  alerts?: boolean
} = {}): AdminMoreSection[] {
  const alertItems: AdminMoreItem[] = alerts
    ? [
        {
          action: { href: "/business-alerts", kind: "route" },
          icon: "Bell",
          id: "alerts",
          label: "Alerts",
        },
      ]
    : []
  return [
    {
      id: "account-settings",
      items: [
        ...alertItems,
        {
          action: { href: "/assistant-whatsapp", kind: "route" },
          icon: "WhatsApp",
          id: "assistant-whatsapp",
          label: "Assistant on WhatsApp",
        },
        {
          action: { kind: "theme" },
          icon: "AppWindow",
          id: "app-theme",
          label: "App theme",
        },
        {
          action: { href: "/app-lock-modal", kind: "route" },
          icon: "Lock",
          id: "app-lock",
          label: "App lock",
        },
        {
          action: { href: "/updates", kind: "route" },
          icon: "Download",
          id: "app-updates",
          label: "App updates",
        },
        {
          action: { href: "/account-privacy", kind: "route" },
          icon: "User",
          id: "account",
          label: "Account",
        },
        {
          action: { href: "/about", kind: "route" },
          icon: "Info",
          id: "about",
          label: "About ẸwáTrade",
        },
        {
          action: { kind: "sign-out" },
          icon: "LogOut",
          id: "sign-out",
          label: "Sign out",
        },
      ],
      title: "Account settings",
    },
  ]
}
