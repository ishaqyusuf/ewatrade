import { ActionButton } from "@/components/mobile/action-button"
import { whatsAppActionHint } from "@/components/mobile/customer-messages/message-model"
import { useOrderMessageAction } from "@/components/mobile/customer-messages/use-order-message"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text as NativeText } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { isSalesRepRole } from "@/lib/mobile-roles"
import {
  type OperationSuccessParams,
  type OutcomeExit,
  exitOutcome,
  rebaseOutcomeOnHome,
} from "@/lib/operation-success-navigation"
import { useRoute } from "@react-navigation/native"
import { Image } from "expo-image"
import { useNavigation } from "expo-router"
import { useEffect, useRef } from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import Animated, {
  Easing,
  FadeIn,
  ReduceMotion,
  SlideInDown,
} from "react-native-reanimated"
import { useSafeAreaInsets } from "react-native-safe-area-context"

const whole = (value?: string) => value?.replace(/\.00(?=\D*$)/, "")

const PAYMENT: Record<string, string> = {
  paid: "Paid in full",
  partially_paid: "Part payment",
  pending: "Payment pending",
}
const METHOD: Record<string, string> = {
  bank_transfer: "Transfer",
  cash: "Cash",
  pos: "POS",
}

/**
 * Create sale success (01, owner revision 9 Oct 2026): a bottom sheet that
 * rises over the confirmed checkout instead of replacing the screen.
 */
export function ClassicSaleSuccessSheet({
  params,
}: {
  params: OperationSuccessParams
}) {
  const navigation = useNavigation()
  const route = useRoute()
  const { profile } = useAuthContext()
  const salesRep = isSalesRepRole(profile?.role)
  // Completed sale: history becomes Home + this checkout (same route key), so
  // back, swipe and close reach Home; every action below replaces both.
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
  const insets = useSafeAreaInsets()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const queued = params.status === "queued"
  const colors = useColors()
  const fg = colors.foreground
  const muted = colors.mutedForeground
  const items = Number(params.itemCount ?? "0")
  const itemsLabel = `${items} ${items === 1 ? "item" : "items"}${
    params.unitCount
      ? ` · ${params.unitCount} ${params.unitCount === "1" ? "unit" : "units"}`
      : ""
  }`
  const payment = [
    params.paymentState ? PAYMENT[params.paymentState] : undefined,
    params.paymentState !== "pending" && params.paymentMethod
      ? METHOD[params.paymentMethod]
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ")
  const rows: Array<[string, string, boolean?]> = [
    [
      "Customer",
      params.customer && params.customer !== "Guest customer"
        ? params.customer
        : "Walk-in customer",
    ],
    ["Items", itemsLabel],
    ...(payment ? [["Payment", payment] as [string, string]] : []),
    // Where the money went, so it can be checked against the account.
    ...(params.moneyAccount && params.paymentState !== "pending"
      ? [
          // Queued money isn't recorded yet: it's where it will go.
          [queued ? "Into, once synced" : "Into", params.moneyAccount] as [
            string,
            string,
          ],
        ]
      : []),
    ...(params.balance && params.paymentState !== "paid"
      ? [
          ["Balance due", whole(params.balance) ?? "", true] as [
            string,
            string,
            boolean,
          ],
        ]
      : []),
  ]

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)}
        style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim }]}
      />
      <Animated.View
        accessibilityViewIsModal
        accessibilityLabel={queued ? "Order queued" : "Sale recorded"}
        entering={SlideInDown.duration(320)
          .easing(Easing.out(Easing.cubic))
          .reduceMotion(ReduceMotion.System)}
        style={[
          styles.sheet,
          {
            backgroundColor: colors.background,
            paddingBottom: Math.max(insets.bottom, 16) + 10,
          },
        ]}
        testID="sale-success-sheet"
      >
        <View style={[styles.grab, { backgroundColor: colors.border }]} />
        <ScrollView showsVerticalScrollIndicator={false}>
          <View style={styles.head}>
            <View
              style={[
                styles.check,
                { backgroundColor: queued ? palette.amber : palette.sky },
              ]}
            >
              <Icon
                className="size-[28px]"
                color={queued ? colors.warn : colors.primary}
                name={queued ? "Clock" : "Check"}
                strokeWidth={2.6}
              />
            </View>
            <View style={styles.headText}>
              <NativeText style={[styles.kicker, { color: muted }]}>
                {queued
                  ? "Saved on this device · waiting to sync"
                  : `${params.reference ? `${params.reference} · ` : ""}just now`}
              </NativeText>
              <NativeText
                accessibilityRole="header"
                style={[styles.title, { color: fg }]}
              >
                {queued ? "Order queued" : "Sale recorded"}
              </NativeText>
            </View>
          </View>
          <NativeText
            maxFontSizeMultiplier={1.4}
            style={[styles.amount, { color: fg }]}
          >
            {whole(params.amount)}
          </NativeText>
          <View style={[styles.rows, { borderColor: colors.border }]}>
            {rows.map(([label, value, gold]) => (
              <View
                key={label}
                style={[styles.row, { borderColor: colors.border }]}
              >
                <NativeText style={[styles.rowLabel, { color: muted }]}>
                  {label}
                </NativeText>
                <NativeText
                  style={[styles.rowValue, { color: gold ? colors.warn : fg }]}
                >
                  {value}
                </NativeText>
              </View>
            ))}
          </View>
          {!queued ? (
            <Image
              accessible={false}
              source={
                colorScheme === "dark"
                  ? require("../../../../../assets/images/lagoon-night.png")
                  : require("../../../../../assets/images/lagoon-day.png")
              }
              style={styles.shore}
              contentFit="cover"
              contentPosition="bottom"
            />
          ) : null}
          <View style={styles.newSale}>
            <ActionButton
              icon="Plus"
              onPress={() =>
                leave({
                  to: "new-sale",
                  service: params.saleKind === "service",
                })
              }
            >
              New sale
            </ActionButton>
          </View>
          <View style={styles.actions}>
            <Pressable
              accessibilityLabel={
                queued ? "Receipt available after sync" : "Receipt"
              }
              accessibilityRole="button"
              accessibilityState={{ disabled: queued || !params.orderId }}
              disabled={queued || !params.orderId}
              haptic
              onPress={() => {
                if (params.orderId && !queued)
                  leave({ to: "receipt", orderId: params.orderId })
              }}
              style={[
                styles.ghost,
                {
                  backgroundColor: colors.muted,
                  opacity: queued ? 0.5 : 1,
                },
              ]}
            >
              <Icon className="size-[17px]" color={fg} name="Share" />
              <NativeText style={[styles.ghostLabel, { color: fg }]}>
                {queued ? "After sync" : "Receipt"}
              </NativeText>
            </Pressable>
            <Pressable
              accessibilityLabel={queued ? "Sync status" : "View order"}
              accessibilityRole="button"
              haptic
              onPress={() => {
                if (queued) leave({ to: "sync-status" })
                else if (params.orderId)
                  leave({ to: "order", orderId: params.orderId })
              }}
              style={[styles.ghost, { backgroundColor: colors.muted }]}
            >
              <Icon
                className="size-[17px]"
                color={fg}
                name={queued ? "RefreshCw" : "ReceiptText"}
              />
              <NativeText style={[styles.ghostLabel, { color: fg }]}>
                {queued ? "Sync status" : "View order"}
              </NativeText>
            </Pressable>
            {!queued && params.orderId ? (
              <WhatsAppPill
                onOpen={() => {
                  if (params.orderId)
                    leave({
                      to: "customer-message",
                      orderId: params.orderId,
                      eventKey: "order.recorded",
                    })
                }}
                orderId={params.orderId}
              />
            ) : null}
          </View>
          <Pressable
            accessibilityLabel="Go to home"
            accessibilityRole="button"
            haptic
            onPress={() => leave({ to: "home" })}
            style={styles.home}
          >
            <NativeText style={[styles.homeLabel, { color: muted }]}>
              Go to home
            </NativeText>
          </Pressable>
        </ScrollView>
      </Animated.View>
    </View>
  )
}

/**
 * Tell the customer: only for a recorded Order (never a queued sale). The
 * server hides it without a phone; bright icon means wording is ready.
 */
function WhatsAppPill({
  orderId,
  onOpen,
}: {
  orderId: string
  /** Leave the outcome for the composer (history Home → message). */
  onOpen: () => void
}) {
  const colors = useColors()
  const fg = colors.foreground
  const action = useOrderMessageAction({
    target: { orderId, eventKey: "order.recorded" },
    hasPhone: true,
  })
  if (action.state.kind === "hidden") return null
  const ready = action.state.kind === "ready"
  return (
    <Pressable
      accessibilityLabel={`WhatsApp: ${whatsAppActionHint(action.state)}`}
      accessibilityRole="button"
      accessibilityState={{ disabled: action.state.kind === "loading" }}
      disabled={action.state.kind === "loading"}
      haptic
      // A failed preview only retries and loading is inert; every other
      // state opens the protected composer (which explains blocked, invalid
      // phone and similar), leaving Sales recorded first.
      onPress={
        action.state.kind === "error"
          ? action.retry
          : action.state.kind === "loading"
            ? undefined
            : onOpen
      }
      style={[styles.ghost, { backgroundColor: colors.muted }]}
    >
      <Icon
        className="size-[17px]"
        color={ready ? colors.success : colors.mutedForeground}
        name="WhatsApp"
      />
      <NativeText style={[styles.ghostLabel, { color: fg }]}>
        WhatsApp
      </NativeText>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  actions: { flexWrap: "wrap", flexDirection: "row", gap: 10, marginTop: 10 },
  amount: {
    textAlign: "center",
    fontSize: 34,
    fontVariant: ["tabular-nums"],
    fontWeight: "800",
    letterSpacing: -1.2,
    marginTop: 12,
  },
  check: {
    alignItems: "center",
    borderRadius: 999,
    height: 56,
    justifyContent: "center",
    width: 56,
  },
  shore: { height: 88, width: "100%", marginTop: 16 },
  ghost: {
    alignItems: "center",
    borderRadius: 14,
    flexGrow: 1,
    flexDirection: "row",
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 8,
    justifyContent: "center",
  },
  ghostLabel: { flexShrink: 1, fontSize: 14, fontWeight: "800" },
  grab: {
    alignSelf: "center",
    borderRadius: 5,
    height: 5,
    marginBottom: 12,
    width: 40,
  },
  head: { alignItems: "center", gap: 8 },
  headText: { alignItems: "center", gap: 4 },
  home: { alignItems: "center", minHeight: 48, justifyContent: "center" },
  homeLabel: { fontSize: 16, fontWeight: "700" },
  kicker: { textAlign: "center", fontSize: 14, fontWeight: "700" },
  newSale: { marginTop: 14 },
  row: {
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 12,
    justifyContent: "space-between",
    paddingVertical: 9,
  },
  rowLabel: { fontSize: 16 },
  rowValue: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "right",
  },
  rows: { borderTopWidth: 1, marginTop: 10 },
  sheet: {
    maxHeight: "92%",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    bottom: 0,
    left: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    position: "absolute",
    right: 0,
  },
  title: { fontSize: 22, fontWeight: "800", letterSpacing: -0.6 },
})
