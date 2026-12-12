import { Icon } from "@/components/ui/icon"
import { View } from "@/components/ui/view"
import { BusinessLogoMark } from "../../business-logo/business-logo-mark"
import { getBusinessSwitchRowPresentation } from "../../business-switch-presentation"
import type {
  WorkspaceHeaderProps,
  WorkspaceRowProps,
} from "../../business-switch/business-switch-view"
import { StatusPill } from "../../green-till/kit"
import { SecondaryOperationalRow } from "../../secondary-operations"
import { SettingsScreen } from "../../settings-screen"

export function ClassicWorkspaceHeader({
  count,
  currentName,
}: WorkspaceHeaderProps) {
  return (
    <SettingsScreen
      title={currentName}
      sub={`${count} available ${count === 1 ? "business" : "businesses"} · choose where to work`}
    />
  )
}
export function ClassicWorkspaceRow({
  business,
  currentBusinessId,
  onPress,
  disabled,
  busy,
}: WorkspaceRowProps) {
  const row = getBusinessSwitchRowPresentation(business, currentBusinessId)
  return (
    <View className="border-b border-border">
      <SecondaryOperationalRow
        className="border-t-0 py-3"
        title={business.name}
        detail={row.detail}
        metadata={row.metadata}
        icon="Building2"
        leading={
          business.logoMarkPath ? (
            <BusinessLogoMark
              path={business.logoMarkPath}
              size={40}
              fallback={
                <View className="size-10 items-center justify-center rounded-full bg-muted">
                  <Icon className="size-[24px] text-primary" name="Building2" />
                </View>
              }
            />
          ) : undefined
        }
        selected={row.selected}
        disabled={disabled}
        onPress={row.canActivate ? onPress : undefined}
        trailing={
          <StatusPill
            icon={row.selected ? "CircleCheck" : "Building2"}
            label={busy ? "Checking…" : row.badgeLabel}
            tone={row.selected ? "info" : "muted"}
          />
        }
      />
    </View>
  )
}
