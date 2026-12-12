import { RecordSummary } from "@/components/mobile/appearances/classic/catalog-summary"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAttachmentEntitlement } from "@/hooks/use-attachment-entitlement"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { LAGOON } from "@/lib/brand-theme"
import { GREEN_TILL_THEME, type GreenTillTint } from "@/lib/green-till-theme"
import { trackMobileActivity } from "@/runtime/analytics-runtime"
import { formatMinorMoney } from "@ewatrade/utils"
import { useRouter } from "expo-router"
import { useEffect, useRef } from "react"
import { Text as NativeText } from "react-native"
import { ActionButton } from "../action-button"
import { workDueLabel } from "../appearances/classic/service-jobs"
import { AttachmentLockSheet } from "../attachment-lock-sheet"
import { StatusBanner } from "../status-banner"
import { useSetServiceChromeHeader } from "./service-chrome-context"
import { textLabel } from "./service-jobs-model"
import { ServiceWorkLines } from "./service-work-lines"
import { overdueWork } from "./service-work-summary"
import type { ServiceJobsModel } from "./use-service-jobs"

const TRACK = ["Received", "Working", "Ready", "Handed over"] as const

/** How far along the Received → Working → Ready → Collected track a job is. */
function trackStep(summary: string, handedOff: boolean) {
  if (handedOff) return 4
  // Completed work waits at Ready until the customer has it.
  if (summary === "ready_for_handoff" || summary === "completed") return 3
  if (["in_progress", "partially_ready", "blocked"].includes(summary)) return 2
  return 1
}

function dueLine(due: Date | string, late: boolean) {
  const label = workDueLabel(due) ?? ""
  const today = /^\d{2}:\d{2}$/.test(label)
  if (late) return `Overdue · was due ${today ? `today ${label}` : label}`
  return `Due ${today ? `today ${label}` : label}`
}

export function ClassicServiceJobWorkspace({
  model,
  onLinesLayout,
  onPageChange,
}: {
  model: ServiceJobsModel
  onLinesLayout: (y: number) => void
  onPageChange: () => void
}) {
  const { colorScheme } = useColorScheme()
  const colors = useColors()
  const palette = LAGOON[colorScheme]
  const job = model.selectedJob
  const setHeader = useSetServiceChromeHeader()
  const router = useRouter()
  const access = useAttachmentEntitlement({
    surface: "service",
    track: trackMobileActivity,
  })
  const latest = useRef({
    back: () => {},
    history: () => {},
  })
  latest.current = {
    back: () => {
      model.setAmountPaid("")
      model.setPaymentReference("")
      model.setSelectedJobId(null)
    },
    history: () => model.openHistory("notes"),
  }
  const title = job?.orderNumber
  // The modal bar becomes "‹ ORD-013 🕘" while a job is open.
  useEffect(() => {
    if (!title) return
    setHeader({
      onBack: () => latest.current.back(),
      onHistory: () => latest.current.history(),
      title,
    })
    return () => setHeader(null)
  }, [setHeader, title])
  if (!job) return null
  const canAct = model.command.canAct()
  const media = access.entitlement.status
  const mediaLocked = media === "locked"
  // A locked tile stays pressable so it can explain the plan; checking or
  // unconfirmed never opens the camera.
  const mediaDisabled =
    !canAct || (!mediaLocked && (model.captureBusy || media !== "allowed"))
  const late = overdueWork(job, Date.now())
  const handedOff = Boolean(job.handedOffAt)
  // Cancelled work has no due date, progress or assignee left to act on.
  const cancelled = job.summary === "cancelled"
  // Ready or completed work still has to reach the customer.
  const ready =
    (job.summary === "ready_for_handoff" || job.summary === "completed") &&
    !handedOff
  const step = trackStep(job.summary, handedOff)
  const money = (minor: number) => formatMinorMoney(minor, job.currencyCode)
  const mine = model.profile?.id
    ? job.currentAssigneeUserId === model.profile.id
    : false
  return (
    <View className="gap-4">
      <RecordSummary
        label={job.customerName || "Walk-in customer"}
        pill={{
          label:
            job.summary === "cancelled"
              ? "Cancelled"
              : job.balanceDueMinor <= 0
                ? "Paid"
                : job.amountPaidMinor > 0
                  ? "Part paid"
                  : "Unpaid",
          tone: job.balanceDueMinor > 0 ? "draft" : "synced",
        }}
        title={
          job.balanceDueMinor > 0
            ? `${money(job.balanceDueMinor)} ${handedOff ? "still owed" : "due"}`
            : job.summary === "cancelled"
              ? job.refundableMinor > 0
                ? `${money(job.refundableMinor)} to give back`
                : "Nothing owed"
              : handedOff
                ? job.handoff?.method === "delivered"
                  ? "Delivered"
                  : "Collected"
                : "Paid in full"
        }
        sub={
          cancelled
            ? job.amountPaidMinor > 0
              ? `${money(job.amountPaidMinor)} paid · work no longer charged`
              : "Work no longer charged"
            : `${money(job.amountPaidMinor)} of ${money(job.orderTotalMinor)} paid`
        }
      >
        {job.dueCommitmentAt && !handedOff && !cancelled ? (
          <View className="mt-1.5 flex-row items-center gap-1.5">
            <Icon
              className="size-[14px]"
              color={late ? palette.due : palette.muted}
              name="Clock"
            />
            <NativeText
              style={{
                color: late ? palette.due : palette.muted,
                fontSize: 16,
                fontWeight: late ? "700" : "400",
              }}
            >
              {dueLine(job.dueCommitmentAt, late)}
            </NativeText>
          </View>
        ) : null}
        {cancelled ? null : (
          <View
            accessibilityLabel={`Progress: ${TRACK[step - 1]}`}
            className="mt-4"
          >
            <Text
              accessibilityRole="header"
              className="pb-2 text-xl font-bold tracking-tight text-foreground"
            >
              Progress
            </Text>
            {TRACK.map((label, index) => (
              <View
                key={label}
                className="min-h-[52px] flex-row items-center gap-3 border-b border-border py-3"
              >
                {index < step ? (
                  <Icon
                    className="size-5 text-primary"
                    name={
                      index === step - 1 && !handedOff
                        ? "Clock"
                        : "CheckCircle2"
                    }
                  />
                ) : (
                  <View className="size-5 rounded-full border border-muted-foreground" />
                )}
                <Text
                  className={
                    index < step
                      ? "flex-1 font-semibold text-foreground"
                      : "flex-1 text-muted-foreground"
                  }
                >
                  {label}
                </Text>
              </View>
            ))}
          </View>
        )}
        {ready || (job.balanceDueMinor > 0 && !handedOff) ? (
          <View className="mt-4 gap-2">
            <ActionButton
              icon={ready ? "Wallet" : "CreditCard"}
              disabled={!canAct}
              onPress={() =>
                model.openPaymentEditor(
                  job,
                  ready ? "handoff" : "payment",
                  "collected",
                )
              }
            >
              {ready ? "Mark collected" : "Record payment"}
            </ActionButton>
            {ready && job.deliveryApplies ? (
              <ActionButton
                tone="soft"
                icon="Truck"
                disabled={!canAct}
                onPress={() =>
                  model.openPaymentEditor(job, "handoff", "delivered")
                }
              >
                Mark delivered
              </ActionButton>
            ) : null}
          </View>
        ) : null}
      </RecordSummary>
      {job.refundableMinor > 0 ? (
        <JobDetailRow
          icon="Wallet"
          tint="amber"
          title={`${money(job.refundableMinor)} to give back`}
          detail="The cancelled work is no longer charged"
          actionLabel="Refund"
          actionDisabled={!canAct}
          onAction={() =>
            router.push({
              pathname: "/order/[orderId]",
              params: { orderId: job.commercialOrderId, action: "refund" },
            } as never)
          }
        />
      ) : null}
      {job.balanceDueMinor > 0 && job.currencyCode === "NGN" ? (
        <JobDetailRow
          icon="Link"
          tint="amber"
          title="Payment link"
          detail="Customer pays by bank transfer · you confirm"
          actionLabel="Create"
          actionDisabled={!canAct}
          onAction={() =>
            router.push({
              pathname: "/payment-link/[orderId]",
              params: { orderId: job.commercialOrderId },
            } as never)
          }
        />
      ) : null}
      {job.summary === "blocked" ? (
        <StatusBanner
          tone="destructive"
          title="Work is blocked"
          message={
            job.exceptions.at(-1)?.description ??
            "Review the work lines before continuing."
          }
        />
      ) : null}
      {cancelled ? null : (
        <JobDetailRow
          icon="UserPlus"
          tint="lilac"
          title={
            mine
              ? "Assigned to you"
              : job.currentAssigneeUserId
                ? "Assigned to a teammate"
                : "Not assigned yet"
          }
          detail={
            mine ? "You are working on this job" : "Take this job to work on it"
          }
          actionLabel={mine || !model.profile?.id ? undefined : "Assign to me"}
          actionDisabled={!canAct || model.assignMutation.isPending}
          onAction={() => model.assignToMe(job)}
        />
      )}
      <ServiceWorkLines
        key={job.id}
        job={job}
        disabled={!canAct}
        onTransition={model.transition}
        onLayout={onLinesLayout}
        onPageChange={onPageChange}
      />
      {model.canManage ? (
        <JobDetailRow
          icon="MessageCircle"
          tint="sky"
          title="Customer update"
          detail="WhatsApp or SMS · managers only"
          actionLabel="Send"
          actionDisabled={!model.command.canAct(true)}
          onAction={() => model.openTextEditor(job, "message")}
        />
      ) : null}
      <View className="gap-2">
        <View className="mt-1 flex-row items-baseline justify-between px-0.5">
          <Text
            accessibilityRole="header"
            className="text-base font-extrabold tracking-tight text-foreground"
          >
            Private record
          </Text>
          {job.notes.length || job.evidence.length ? (
            <Pressable
              accessibilityRole="button"
              className="min-h-9 justify-end"
              haptic
              hitSlop={8}
              onPress={() =>
                model.openHistory(job.notes.length ? "notes" : "evidence")
              }
            >
              <Text className="text-xs font-bold text-primary">See all</Text>
            </Pressable>
          ) : null}
        </View>
        {job.notes.length || job.evidence.length ? (
          <View className="gap-2.5 border-t border-border pt-3">
            {job.notes.slice(-2).map((entry) => (
              <View key={entry.id} className="rounded-xl bg-muted px-3 py-2.5">
                <Text className="text-xs text-foreground">{entry.body}</Text>
                <Text className="mt-0.5 text-xs text-muted-foreground">
                  {new Date(entry.createdAt).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </Text>
              </View>
            ))}
            {job.evidence.length ? (
              <View className="flex-row flex-wrap gap-2">
                {job.evidence.slice(-4).map((entry) => (
                  <Pressable
                    key={entry.id}
                    accessibilityRole="button"
                    className="min-h-11 flex-row items-center gap-1.5 rounded-xl bg-muted px-3"
                    haptic
                    onPress={() => model.openHistory("evidence")}
                  >
                    <Icon
                      className="size-[13px]"
                      color={
                        entry.uploadStatus === "FAILED"
                          ? colors.destructive
                          : colors.mutedForeground
                      }
                      name={entry.mediaType === "VIDEO" ? "Video" : "Camera"}
                    />
                    <Text className="text-xs font-bold text-foreground">
                      {entry.label || textLabel(entry.purpose)} ·{" "}
                      {textLabel(entry.uploadStatus)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
        <View className="flex-row gap-2">
          <RecordTile
            icon="Camera"
            label="Photo"
            tint="sky"
            disabled={mediaDisabled}
            locked={mediaLocked}
            onPress={() =>
              void access.attempt(
                () => model.addJobPhoto(job, "camera"),
                "camera",
              )
            }
          />
          <RecordTile
            icon="Image"
            label="Gallery"
            tint="sky"
            disabled={mediaDisabled}
            locked={mediaLocked}
            onPress={() =>
              void access.attempt(
                () => model.addJobPhoto(job, "library"),
                "gallery",
              )
            }
          />
          <RecordTile
            icon="Video"
            label="Video"
            tint="sky"
            disabled={mediaDisabled}
            locked={mediaLocked}
            onPress={() =>
              void access.attempt(
                () => model.captureEvidence(job, "video"),
                "video",
              )
            }
          />
          <RecordTile
            icon="FileText"
            label="Note"
            tint="mint"
            disabled={!canAct}
            onPress={() => model.openTextEditor(job, "note")}
          />
        </View>
        {canAct && (media === "checking" || media === "unknown") ? (
          <Text className="px-0.5 text-xs text-muted-foreground">
            {media === "checking"
              ? "Checking your plan… Photo and video open once it's confirmed."
              : "Couldn't confirm your plan, so photo and video are off for now. Notes still save."}
          </Text>
        ) : null}
        <Text className="px-0.5 text-xs text-muted-foreground">
          Notes and photos stay private to your team unless a manager shares a
          safety-reviewed photo.
        </Text>
      </View>
      <AttachmentLockSheet
        canSeePlans={access.sheet?.canSeePlans ?? false}
        onClose={access.closeSheet}
        onPromptAction={access.promptAction}
        onSeePlans={access.seePlans}
        open={access.sheet !== null}
        surface="service"
      />
    </View>
  )
}

function TintTile({ icon, tint }: { icon: IconKeys; tint: GreenTillTint }) {
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: palette[tint],
        borderRadius: 11,
        height: 34,
        justifyContent: "center",
        width: 34,
      }}
    >
      <Icon
        className="size-[17px]"
        color={palette[`${tint}Foreground`]}
        name={icon}
      />
    </View>
  )
}

function JobDetailRow({
  icon,
  tint,
  title,
  detail,
  actionLabel,
  actionDisabled,
  onAction,
}: {
  icon: IconKeys
  tint: GreenTillTint
  title: string
  detail: string
  actionLabel?: string
  actionDisabled?: boolean
  onAction: () => void
}) {
  return (
    <View className="min-h-[62px] flex-row items-center gap-3 border-b border-border py-3">
      <TintTile icon={icon} tint={tint} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-semibold text-foreground">{title}</Text>
        <Text className="text-xs text-muted-foreground">{detail}</Text>
      </View>
      {actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: actionDisabled }}
          className="min-h-11 justify-center px-1"
          disabled={actionDisabled}
          haptic
          hitSlop={6}
          onPress={onAction}
        >
          <Text
            className={
              actionDisabled
                ? "text-xs font-bold text-muted-foreground"
                : "text-xs font-bold text-primary"
            }
          >
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function RecordTile({
  icon,
  label,
  tint,
  disabled,
  locked,
  onPress,
}: {
  icon: IconKeys
  label: string
  tint: GreenTillTint
  disabled?: boolean
  locked?: boolean
  onPress: () => void
}) {
  return (
    <View className={disabled ? "flex-1 opacity-50" : "flex-1"}>
      <Pressable
        accessibilityHint={
          locked ? "Explains why this isn't on the Free plan" : undefined
        }
        accessibilityLabel={
          locked
            ? `Add ${label.toLowerCase()}, locked on the Free plan`
            : `Add ${label.toLowerCase()}`
        }
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        className="items-center gap-1.5 py-3.5 active:bg-muted"
        disabled={disabled}
        haptic
        onPress={onPress}
        transition
      >
        <View>
          <TintTile icon={icon} tint={tint} />
          {locked ? (
            <View
              pointerEvents="none"
              className="absolute -right-1.5 -top-1.5 size-[18px] items-center justify-center rounded-full bg-tint-amber"
            >
              <Icon
                className="size-[11px] text-tint-amber-foreground"
                name="Lock"
              />
            </View>
          ) : null}
        </View>
        <Text
          className={
            locked
              ? "text-xs font-bold text-muted-foreground"
              : "text-xs font-bold text-foreground"
          }
        >
          {label}
        </Text>
      </Pressable>
    </View>
  )
}
