import type { DashboardNavItem } from "@/lib/navigation"
import {
  Analytics01Icon,
  BankIcon,
  BubbleChatIcon,
  Clock01Icon,
  GridViewIcon,
  Home01Icon,
  Package01Icon,
  Settings01Icon,
  ShoppingCart01Icon,
  SparklesIcon,
  Store04Icon,
  UserCircle02Icon,
  UserGroupIcon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

const NAV_ICONS = {
  activity: Clock01Icon,
  assistant: SparklesIcon,
  analytics: Analytics01Icon,
  customers: UserGroupIcon,
  conversations: BubbleChatIcon,
  home: Home01Icon,
  inventory: Package01Icon,
  products: GridViewIcon,
  prescriptions: Store04Icon,
  qa: Wrench01Icon,
  sales: ShoppingCart01Icon,
  services: Store04Icon,
  settings: Settings01Icon,
  staff: UserCircle02Icon,
} satisfies Record<DashboardNavItem["icon"], typeof Home01Icon>

export function NavIcon({
  href,
  name,
  className,
}: {
  href?: string
  name: DashboardNavItem["icon"]
  className?: string
}) {
  return (
    <HugeiconsIcon
      aria-hidden="true"
      icon={
        href === "/finance"
          ? BankIcon
          : href === "/storefront"
            ? Store04Icon
            : NAV_ICONS[name]
      }
      className={className}
    />
  )
}
