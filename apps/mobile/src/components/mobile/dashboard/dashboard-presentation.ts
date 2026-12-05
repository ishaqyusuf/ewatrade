import type { MobileAppShell } from "@/components/mobile/app-shell"
import type { ComponentProps } from "react"

export type DashboardScreenProps = Pick<
  ComponentProps<typeof MobileAppShell>,
  | "businessName"
  | "centralAction"
  | "children"
  | "hero"
  | "navItems"
  | "onBottomTabVisibilityChange"
  | "refreshControl"
  | "role"
  | "showBottomTabs"
  | "title"
>

export type DashboardHeroProps = {
  businessName: string
  /** Live logo mark path; shown before the business name when it loads. */
  businessLogoPath?: string | null
  greetingName: string
  hasNotification?: boolean
  onBusinessPress: () => void
  onNotificationPress: () => void
  onProfilePress?: () => void
  onSearchPress?: () => void
  cue?: string
  /** Shown after the business name, such as "Sales rep". */
  roleLabel?: string
  /** Sales reps have no global search on Home. */
  hideSearch?: boolean
  /** Unread storefront and stock alerts; the bell shows only with a handler. */
  alertCount?: number
  onAlertsPress?: () => void
}

export type DashboardSyncProps = {
  syncLabel?: string
  syncTone?: "attention" | "ready"
}

export type DashboardSetupProps = DashboardSyncProps & {
  catalogReady: boolean
  itemValue: string
  onAddItemPress: () => void
  onCreateOrderPress: () => void
  onInviteStaffPress: () => void
  orderValue: string
  revenueValue: string
}

export type DashboardOverviewProps = DashboardSyncProps & {
  primaryDetail: string
  primaryLabel: string
  primaryValue: string
  recentOrderDetail: string
  recentOrderValue: string
  revenueDetail: string
  revenueValue: string
}

export type DashboardSectionProps = {
  actionLabel?: string
  onActionPress?: () => void
  title: string
}
