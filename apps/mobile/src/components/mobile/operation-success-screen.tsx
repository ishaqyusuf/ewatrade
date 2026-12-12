import { ActionButton } from "@/components/mobile/action-button"
import {
  GhostPreview,
  QuickActionRow,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { MobileScreen } from "@/components/mobile/screen"
import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { isSalesRepRole } from "@/lib/mobile-roles"
import {
  type OperationSuccessParams,
  type OutcomeExit,
  exitOutcome,
  rebaseOutcomeOnHome,
} from "@/lib/operation-success-navigation"
import { cn } from "@/lib/utils"
import { useRoute } from "@react-navigation/native"
import { useNavigation, useRouter } from "expo-router"
import { useEffect, useRef } from "react"
import { View } from "react-native"

import { WhatsAppFollowUp } from "./customer-messages/whatsapp-action"

function paymentLabel(paymentState: OperationSuccessParams["paymentState"]) {
  if (paymentState === "paid") return "Paid in full"
  if (paymentState === "partially_paid") return "Part payment"
  if (paymentState === "pending") return "Payment pending"

  return undefined
}

function OutcomeHeading({
  queued = false,
  title,
  subtitle,
}: { queued?: boolean; title: string; subtitle?: string }) {
  return (
    <View className="items-center gap-2 py-4">
      <View
        accessible
        accessibilityLabel={queued ? "Pending sync" : "Done"}
        className={cn(
          "size-[44px] items-center justify-center rounded-full",
          queued ? "bg-warn" : "bg-success",
        )}
      >
        <Icon
          name={queued ? "Clock" : "Check"}
          className="size-6 text-background"
        />
      </View>
      <Text
        accessibilityRole="header"
        className="text-center text-[21px] font-bold leading-[26px] tracking-tight"
      >
        {title}
      </Text>
      {subtitle ? (
        <Text className="text-center text-base leading-[22px] text-muted-foreground">
          {subtitle}
        </Text>
      ) : null}
    </View>
  )
}

function SuccessDetailRow({
  label,
  value,
}: {
  label: string
  value: string
}) {
  const stacked = useLargeTextLayout()
  return (
    <View
      className={cn(
        "min-h-[52px] border-b border-border py-3 last:border-b-0",
        stacked ? "gap-1" : "flex-row items-center justify-between gap-4",
      )}
    >
      <Text className="text-base">{label}</Text>
      <Text
        className={cn(
          "min-w-0 text-base font-semibold tabular-nums",
          !stacked && "flex-1 text-right",
        )}
        selectable
      >
        {value}
      </Text>
    </View>
  )
}

export function OperationSuccessScreen({
  params,
}: {
  params: OperationSuccessParams
}) {
  const router = useRouter()

  const kind =
    params.kind === "order" ||
    params.kind === "product" ||
    params.kind === "service"
      ? params.kind
      : "order"

  if (kind === "order") return <SaleSuccess params={params} />
  const returnable = kind === "product" && params.usage === "RETURNABLE"
  const internalUse =
    returnable || (kind === "product" && params.usage === "INTERNAL_USE")
  const action: {
    icon: "Package" | "Receipt"
    onPress: () => void
    label: string
    testID: string
  } = returnable
    ? {
        icon: "Package",
        label: "Open Returnables",
        onPress: () => router.replace("/returnables-modal" as never),
        testID: "item-success-returnables",
      }
    : internalUse
      ? {
          icon: "Package",
          label: "Open catalog",
          onPress: () => router.replace("/catalog-items-modal" as never),
          testID: "item-success-catalog",
        }
      : {
          icon: "Receipt",
          label: "Take your first order",
          onPress: () => router.replace("/create-sale-modal" as never),
          testID: "item-success-first-order",
        }
  return (
    <MobileScreen contentClassName="gap-4">
      <View testID="item-success-hero" className="gap-4">
        <OutcomeHeading
          subtitle={
            returnable
              ? "Add it at checkout when it goes out with an order. Never sold."
              : internalUse
                ? "Hidden from customer orders. Record its stock with Stock in."
                : "Available in your catalog. You can change it any time."
          }
          title={
            returnable
              ? `${params.name || "Your item"} is saved as a returnable`
              : internalUse
                ? `${params.name || "Your item"} is saved for business use`
                : `${params.name || "Your item"} is ready to sell`
          }
        />
        <ActionButton
          icon={action.icon}
          testID={action.testID}
          onPress={action.onPress}
        >
          {action.label}
        </ActionButton>
      </View>
      <QuickActionRow
        actions={[
          {
            icon: "Plus",
            label: "Add another",
            onPress: () =>
              router.replace("/first-product-setup-modal" as never),
          },
          {
            icon: "Package",
            label: "Catalog",
            onPress: () => router.replace("/catalog-items-modal" as never),
          },
          {
            icon: "House",
            label: "Home",
            onPress: () => router.replace("/dashboard"),
          },
        ]}
      />
      {internalUse ? null : (
        <GhostPreview message="Today’s sales appear on Home after your first order." />
      )}
    </MobileScreen>
  )
}

function SaleSuccess({ params }: { params: OperationSuccessParams }) {
  const navigation = useNavigation()
  const route = useRoute()
  const { profile } = useAuthContext()
  const salesRep = isSalesRepRole(profile?.role)
  // Cold or direct entry: guarantee Home under this outcome (same route key),
  // so system back and swipe reach Home. Every action then leaves the outcome.
  const rebased = useRef(false)
  useEffect(() => {
    if (rebased.current) return
    rebased.current = true
    rebaseOutcomeOnHome(
      navigation,
      { key: route.key, name: route.name, params: route.params },
      { salesRep },
    )
  }, [navigation, route.key, route.name, route.params, salesRep])
  const leave = (exit: OutcomeExit) =>
    exitOutcome(navigation, exit, { salesRep })
  const queued = params.status === "queued"
  const method =
    params.paymentMethod === "cash"
      ? "Cash"
      : params.paymentMethod === "bank_transfer"
        ? "Transfer"
        : params.paymentMethod === "pos"
          ? "POS"
          : undefined
  return (
    <MobileScreen contentClassName="gap-4">
      <OutcomeHeading
        title={queued ? "Order queued" : "Sale recorded"}
        subtitle={
          queued
            ? "Saved on this device. It will sync when you reconnect."
            : params.reference
        }
      />
      <View className="items-center gap-2">
        {params.amount ? (
          <Text
            accessibilityRole="header"
            className="text-center text-[36px] font-bold leading-[42px] tracking-tight tabular-nums"
          >
            {params.amount}
          </Text>
        ) : null}
        <StatusPill
          label={queued ? "Pending sync" : "Recorded"}
          tone={queued ? "warn" : "ok"}
        />
      </View>
      <View className="border-t border-border">
        <SuccessDetailRow
          label="Customer"
          value={params.customer || "Walk-in"}
        />
        <SuccessDetailRow
          label="In this sale"
          value={`${params.itemCount ?? "0"} items${params.unitCount ? ` · ${params.unitCount} units` : ""}`}
        />
        <View className="min-h-[52px] justify-center">
          <StatusPill
            label={paymentLabel(params.paymentState) ?? "Payment pending"}
            tone={params.paymentState === "paid" ? "ok" : "warn"}
          />
        </View>
        {method ? (
          <SuccessDetailRow label="Payment method" value={method} />
        ) : null}
        {params.moneyAccount && params.paymentState !== "pending" ? (
          <SuccessDetailRow
            label={queued ? "Into, once synced" : "Into"}
            value={params.moneyAccount}
          />
        ) : null}
        {params.balance && params.paymentState !== "paid" ? (
          <SuccessDetailRow label="Balance due" value={params.balance} />
        ) : null}
      </View>
      {/* Only a recorded Order; a queued sale has no server Order yet. The
          server hides it when the Order has no customer phone. */}
      {!queued && params.orderId ? (
        <WhatsAppFollowUp
          done="Sale recorded."
          hasPhone
          // Leave the outcome first: history becomes Home → composer.
          onOpen={() => {
            if (params.orderId)
              leave({
                to: "customer-message",
                orderId: params.orderId,
                eventKey: "order.recorded",
              })
          }}
          target={{ orderId: params.orderId, eventKey: "order.recorded" }}
        />
      ) : null}
      <ActionButton
        icon="Plus"
        onPress={() =>
          leave({ to: "new-sale", service: params.saleKind === "service" })
        }
      >
        New sale
      </ActionButton>
      <ActionButton
        tone="soft"
        icon="Receipt"
        disabled={queued || !params.orderId}
        onPress={() => {
          if (params.orderId && !queued)
            leave({ to: "receipt", orderId: params.orderId })
        }}
      >
        {queued ? "Receipt available after sync" : "Receipt"}
      </ActionButton>
      {queued ? (
        <ActionButton
          variant="outline"
          onPress={() => leave({ to: "sync-status" })}
        >
          View sync status
        </ActionButton>
      ) : params.orderId ? (
        <ActionButton
          variant="outline"
          onPress={() => {
            if (params.orderId) leave({ to: "order", orderId: params.orderId })
          }}
        >
          View order
        </ActionButton>
      ) : null}
      <ActionButton
        variant="ghost"
        accessibilityLabel="Go to home"
        onPress={() => leave({ to: "home" })}
      >
        Go to home
      </ActionButton>
    </MobileScreen>
  )
}
