import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { cn } from "@/lib/utils"
import { ActionButton } from "../../action-button"
import { EmptyState } from "../../empty-state"
import { RecordRow, StatusPill } from "../../green-till/kit"
import { SettingsScreen } from "../../settings-screen"
import type { StaffRow } from "../../staff/staff-model"

export function ClassicStaffHeader({
  activeCount = 0,
  pendingCount = 0,
  used,
  limit,
  planName,
  loading,
  offline,
  updatedAt,
  onInvite,
  inviteDisabled,
  onSeePlans,
}: {
  activeCount?: number
  pendingCount?: number
  /** At the limit the primary action becomes See plans. */
  onSeePlans?: () => void
  used?: number
  /** `null` means the plan has no staff limit. */
  limit?: number | null
  planName?: string
  loading?: boolean
  offline?: boolean
  updatedAt?: number
  onInvite?: () => void
  inviteDisabled?: boolean
}) {
  const full = used !== undefined && typeof limit === "number" && used >= limit
  const team = [
    `${activeCount} active`,
    ...(pendingCount ? [`${pendingCount} waiting to accept`] : []),
  ].join(" · ")
  return (
    <SettingsScreen
      label={
        used === undefined
          ? "Your team"
          : `${planName ?? "Your plan"} · staff places`
      }
      title={
        loading
          ? ""
          : used === undefined || limit === undefined
            ? `${activeCount + pendingCount} staff`
            : limit === null
              ? `${used} staff · no limit`
              : `${used} of ${limit} used`
      }
      sub={
        offline && updatedAt
          ? `${team} · as of ${new Date(updatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`
          : team
      }
      pill={
        offline
          ? { label: "Offline", tone: "offline" }
          : full
            ? { label: "Full", tone: "draft" }
            : undefined
      }
    >
      {loading ? <Skeleton className="h-9 w-2/3 rounded-lg" /> : null}
      {used !== undefined && typeof limit === "number" && limit > 0 ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel="Staff places used"
          accessibilityValue={{
            min: 0,
            max: limit,
            now: Math.min(used, limit),
            text: `${used} of ${limit} used`,
          }}
          className="h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <View
            className="h-full rounded-full bg-primary"
            style={{ width: `${Math.min(100, (100 * used) / limit)}%` }}
          />
        </View>
      ) : null}
      {full && onSeePlans ? (
        <ActionButton icon="Sparkles" onPress={onSeePlans}>
          See plans for more places
        </ActionButton>
      ) : onInvite ? (
        <ActionButton
          icon="UserPlus"
          onPress={onInvite}
          disabled={inviteDisabled}
        >
          Invite sales rep
        </ActionButton>
      ) : null}
    </SettingsScreen>
  )
}
export function ClassicStaffRow({
  staff,
  onPress,
  last = true,
}: {
  staff: StaffRow
  onPress?: () => void
  /** Group boundaries supplied by the directory. */
  first?: boolean
  last?: boolean
}) {
  return (
    <View>
      <RecordRow
        stackDetails
        onPress={onPress}
        title={staff.name}
        meta={[
          ...[staff.email, staff.phone].filter(
            (contact) => contact && contact !== staff.name,
          ),
          staff.detail,
        ]}
        avatar={{
          initials: staff.initials,
          tint: staff.statusLabel === "Pending" ? "amber" : "lilac",
        }}
        status={
          <StatusPill
            label={staff.statusLabel}
            tone={
              staff.statusLabel === "Active"
                ? "ok"
                : staff.statusLabel === "Suspended"
                  ? "danger"
                  : "warn"
            }
          />
        }
      />
      {staff.whatsapp ? <WhatsAppDeliveryChip state={staff.whatsapp} /> : null}
      {last ? null : <View className="ml-14 h-px bg-border" />}
    </View>
  )
}

/** Workshop staff-invite-channels 01: WhatsApp state of a pending invite. */
function WhatsAppDeliveryChip({
  state,
}: { state: NonNullable<StaffRow["whatsapp"]> }) {
  const failed = state === "failed"
  return (
    <View className="flex-row pb-3 pl-14">
      <View className="flex-row items-center gap-1">
        <Icon
          className={cn(
            "size-[17px]",
            failed ? "text-destructive" : "text-primary",
          )}
          name={failed ? "TriangleAlert" : state === "sent" ? "Check" : "Clock"}
        />
        <Text
          className={cn(
            "text-sm font-medium",
            failed ? "text-destructive" : "text-foreground",
          )}
        >
          {failed
            ? "WhatsApp not delivered"
            : state === "sent"
              ? "WhatsApp sent"
              : "WhatsApp not confirmed"}
        </Text>
      </View>
    </View>
  )
}

export function ClassicStaffEmpty({
  title,
  message,
  onInvite,
}: { title: string; message: string; onInvite?: () => void }) {
  return (
    <EmptyState
      title={title}
      message={message}
      icon="Users"
      variant="flat"
      className="flex-1 justify-center px-6 pb-16"
      actionLabel={onInvite ? "Invite first sales rep" : undefined}
      actionProps={{
        icon: "Plus",
        onPress: onInvite,
        testID: "staff-add-first-action",
      }}
    />
  )
}
