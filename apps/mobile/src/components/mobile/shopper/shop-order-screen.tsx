import { ActionButton } from "@/components/mobile/action-button"
import {
  FLAT_GUTTER,
  FlatBanner,
  FlatEmpty,
  FlatRow,
  FlatRows,
  FlatTopBar,
  FlatTotal,
  FlatWaiting,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { isShoppingOffline } from "@/components/mobile/shopping/shopping-errors"
import {
  UndoBar,
  type UndoNotice,
} from "@/components/mobile/shopping/trip/cart-parts"
import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import { useTRPCClient } from "@/trpc/client"
import { Redirect, useRouter } from "expo-router"
import { Suspense, lazy, useCallback, useRef, useState } from "react"
import { Text as NativeText, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  type LocalOrderLine,
  type ScanOutcome,
  activeOrderLines,
  applyLineChange,
  applyScan,
  orderLineName,
  summarizeOrder,
} from "./order-model"
import {
  newShopperId,
  useShopperOrderStore,
  writeLocalOrder,
} from "./order-store"
import { tillHref } from "./shop-orders-body"
import {
  itemsLabel,
  orderNumber,
  plural,
  shopMoney,
  shopperErrorMessage,
} from "./shopper-format"
import { QuantityStepper, ShopperSheet, TextButton } from "./shopper-parts"
import { useOrderSync } from "./use-order-sync"
import { shopHref, useFollowedShop } from "./use-shopper"

const DockedBarcodeScanner = lazy(() =>
  import("@/components/mobile/barcode-camera-screen").then((module) => ({
    default: module.DockedBarcodeScanner,
  })),
)

const LOOKUP_TIMEOUT_MS = 5_000

/**
 * In-store order (Workshop shopper-app 01, group 4): lines over a docked
 * camera. Each scan shows its price (or "Ask the cashier for the price"),
 * a repeat scan grows the line, and an item the shop doesn't list can be
 * added for the cashier to price. Works offline: scans queue on this phone.
 * "Pay at the till" locks the order and shows its code.
 */
export function ShopOrderScreen({
  shopId,
  clientOrderId,
}: {
  shopId: string
  clientOrderId: string
}) {
  const router = useRouter()
  const client = useTRPCClient()
  const auth = useAuthContext()
  const colors = useFlatColors()
  const insets = useSafeAreaInsets()
  const userId = auth.profile?.id ?? null
  const { entry } = useFollowedShop(shopId)
  const order = useShopperOrderStore((store) =>
    userId ? store.byUser[userId]?.[clientOrderId] : undefined,
  )
  const hydrated = useShopperOrderStore((store) => store.hasHydrated)
  const { status, waiting, sync } = useOrderSync(userId, clientOrderId)
  const [scanning, setScanning] = useState(true)
  const [looking, setLooking] = useState(false)
  const [unknown, setUnknown] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [notice, setNotice] = useState<UndoNotice | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const offlineHint = useRef(false)
  const dismissNotice = useCallback(() => setNotice(null), [])

  const shopName = entry?.business.name ?? "the shop"
  const offline = status === "offline"

  const write = useCallback(
    (update: Parameters<typeof writeLocalOrder>[2]) => {
      if (userId) writeLocalOrder(userId, clientOrderId, update)
    },
    [clientOrderId, userId],
  )

  const undoChange = useCallback(
    (undo: ScanOutcome["undo"]) =>
      write((current) => applyLineChange(current, undo, newShopperId())),
    [write],
  )

  const scanned = useCallback(
    (input: Parameters<typeof applyScan>[1], label: string) => {
      let outcome: ScanOutcome | null = null
      write((current) => {
        outcome = applyScan(current, input, {
          commandId: newShopperId(),
          clientLineId: newShopperId(),
          now: Date.now(),
        })
        return outcome.order
      })
      const done = outcome as ScanOutcome | null
      if (!done) return
      setHighlight(done.clientLineId)
      setNotice({
        id: Date.now(),
        text: done.kind === "again" ? `One more ${label}` : `Added ${label}`,
        undo: () => undoChange(done.undo),
      })
    },
    [undoChange, write],
  )

  const read = useCallback(
    async (barcode: string) => {
      if (looking || unknown) return
      if (offline || offlineHint.current) {
        scanned({ kind: "offline", barcode }, "item")
        return
      }
      setLooking(true)
      try {
        const result = await Promise.race([
          client.shop.orders.lookup.query({ businessId: shopId, barcode }),
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error("Network request failed")),
              LOOKUP_TIMEOUT_MS,
            ),
          ),
        ])
        if (result.status === "found")
          scanned({ kind: "item", item: result.item }, result.item.name)
        else setUnknown(result.barcode)
      } catch (error) {
        if (
          isShoppingOffline(error) ||
          /network|timed? ?out/i.test(String(error))
        ) {
          // Keep scanning: the server fills the item in when back online.
          offlineHint.current = true
          scanned({ kind: "offline", barcode }, "item")
          void sync().finally(() => {
            offlineHint.current = false
          })
        } else
          setNotice({
            id: Date.now(),
            text: shopperErrorMessage(
              error,
              "That scan didn’t work. Try again.",
            ),
            undo: null,
          })
      } finally {
        setLooking(false)
      }
    },
    [client, looking, offline, scanned, shopId, sync, unknown],
  )

  if (!auth.isAuthenticated)
    return <Redirect href={"/shop/continue" as never} />
  if (!hydrated) return <FlatWaiting />
  if (!order) return <Redirect href={shopHref(shopId) as never} />
  if (order.status === "SUBMITTED")
    return <Redirect href={tillHref(shopId, clientOrderId) as never} />

  const lines = activeOrderLines(order)
  const summary = summarizeOrder(order)
  const editingLine = lines.find((line) => line.clientLineId === editing)
  const closed = order.status !== "OPEN"
  const back = () => {
    if (router.canGoBack()) router.back()
    else router.replace(shopHref(shopId) as never)
  }

  const submit = async () => {
    setSubmitError(null)
    setSubmitting(true)
    try {
      await sync()
      const current =
        useShopperOrderStore.getState().byUser[userId ?? ""]?.[clientOrderId]
      if (!current?.serverOrderId || current.queue.length) {
        setSubmitError(
          "You’re offline. Your scans are saved; show the code when you’re back online.",
        )
        return
      }
      const { order: submitted } = await client.shop.orders.submit.mutate({
        orderId: current.serverOrderId,
      })
      write((value) => ({
        ...value,
        status: submitted.status,
        till: submitted.till,
      }))
      setConfirm(false)
      router.replace(tillHref(shopId, clientOrderId) as never)
    } catch (error) {
      setSubmitError(
        shopperErrorMessage(error, "We couldn’t lock the order. Try again."),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const totalSub = summary.itemCount
    ? [
        itemsLabel(summary.itemCount),
        summary.missingPriceLineCount
          ? `${plural(summary.missingPriceLineCount, "price")} at the till`
          : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "Nothing scanned yet"

  return (
    <View
      style={{
        backgroundColor: colors.surface,
        flex: 1,
        paddingTop: insets.top + 6,
      }}
      testID="shop-order"
    >
      <FlatTopBar
        closeLabel="Back to the shop"
        onClose={back}
        sub={offline ? `Offline · ${waiting} waiting` : shopName}
        title={`Order #${orderNumber(clientOrderId)}`}
      />
      <View style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          {offline ? (
            <View style={{ paddingHorizontal: FLAT_GUTTER, paddingBottom: 8 }}>
              <FlatBanner icon="WifiOff" tone="warn">
                You’re offline. Scans save on this phone and send when you’re
                back.
              </FlatBanner>
            </View>
          ) : null}
          {closed ? (
            <View style={{ paddingHorizontal: FLAT_GUTTER, paddingBottom: 8 }}>
              <FlatBanner icon="Info" tone="info">
                This order was cancelled.
              </FlatBanner>
            </View>
          ) : null}
          <FlatTotal
            amount={shopMoney(summary.pricedTotalMinor, order.currencyCode)}
            label="Total so far"
            sub={totalSub}
            testID="shop-order-total"
          />
          {lines.length ? (
            <FlatRows>
              {lines.map((line) => (
                <OrderLineRow
                  currencyCode={order.currencyCode}
                  highlighted={line.clientLineId === highlight}
                  key={line.clientLineId}
                  line={line}
                  onPress={
                    closed ? undefined : () => setEditing(line.clientLineId)
                  }
                />
              ))}
            </FlatRows>
          ) : (
            <FlatEmpty
              icon="BarcodeScan"
              message="Its price shows here. Pay at the till when you’re done."
              title="Scan your first item"
            />
          )}
        </ScrollView>
        {unknown ? (
          <UnknownStrip
            onAdd={() => {
              const barcode = unknown
              setUnknown(null)
              scanned({ kind: "unlisted", barcode }, "the item")
            }}
            onDismiss={() => setUnknown(null)}
            shopName={shopName}
          />
        ) : null}
      </View>
      {scanning && !closed ? (
        <View style={{ height: "42%" }}>
          <Suspense
            fallback={
              <View className="flex-1 items-center justify-center">
                <Text className="text-[15px] text-muted-foreground">
                  Opening camera…
                </Text>
              </View>
            }
          >
            <DockedBarcodeScanner
              onClose={() => setScanning(false)}
              onRead={(code) => void read(code)}
              paused={Boolean(looking || unknown || editing || confirm)}
            />
          </Suspense>
          <UndoBar notice={notice} onDone={dismissNotice} top={8} />
        </View>
      ) : (
        <UndoBar
          bottom={insets.bottom + 92}
          notice={notice}
          onDone={dismissNotice}
        />
      )}
      {closed ? null : (
        <View
          style={{
            flexDirection: "row",
            gap: 10,
            paddingBottom: insets.bottom + 12,
            paddingHorizontal: FLAT_GUTTER,
            paddingTop: 12,
          }}
        >
          {scanning ? null : (
            <View style={{ flex: 1 }}>
              <ActionButton
                icon="BarcodeScan"
                onPress={() => setScanning(true)}
                variant="outline"
              >
                Scan
              </ActionButton>
            </View>
          )}
          <View style={{ flex: 1.4 }}>
            <ActionButton
              disabled={!lines.length}
              icon="QrCodeScan"
              onPress={() => {
                setSubmitError(null)
                setConfirm(true)
              }}
              testID="shop-order-pay"
              tone="gold"
            >
              Pay at the till
            </ActionButton>
          </View>
        </View>
      )}
      <ShopperSheet
        onClose={() => setEditing(null)}
        open={Boolean(editingLine)}
        title="Quantity"
      >
        {(choose) =>
          editingLine ? (
            <View style={{ gap: 14, paddingHorizontal: 20 }}>
              <Text
                className="text-center text-[16px] font-bold text-foreground"
                numberOfLines={2}
              >
                {orderLineName(editingLine)}
              </Text>
              <View style={{ alignItems: "center" }}>
                <QuantityStepper
                  label={orderLineName(editingLine)}
                  onChange={(quantity) =>
                    write((current) =>
                      applyLineChange(
                        current,
                        {
                          kind: "setQuantity",
                          clientLineId: editingLine.clientLineId,
                          quantity,
                        },
                        newShopperId(),
                      ),
                    )
                  }
                  size={48}
                  value={editingLine.quantity}
                />
              </View>
              <ActionButton onPress={() => choose(() => undefined)} tone="gold">
                Done
              </ActionButton>
              <TextButton
                icon="Trash"
                label="Remove from order"
                onPress={() =>
                  choose(() => {
                    const line = editingLine
                    write((current) =>
                      applyLineChange(
                        current,
                        { kind: "remove", clientLineId: line.clientLineId },
                        newShopperId(),
                      ),
                    )
                    setNotice({
                      id: Date.now(),
                      text: `Removed ${orderLineName(line)}`,
                      undo: () =>
                        write((current) =>
                          applyLineChange(
                            current,
                            {
                              kind: "restore",
                              clientLineId: line.clientLineId,
                            },
                            newShopperId(),
                          ),
                        ),
                    })
                  })
                }
                tone="danger"
              />
            </View>
          ) : null
        }
      </ShopperSheet>
      <ShopperSheet onClose={() => setConfirm(false)} open={confirm}>
        {(choose) => (
          <View style={{ gap: 12, paddingHorizontal: 20, paddingTop: 6 }}>
            <Text
              accessibilityRole="header"
              className="text-[22px] font-extrabold [-rn-line-height:28] text-foreground"
            >
              Ready to pay?
            </Text>
            <Text className="text-[15px] [-rn-line-height:21] text-muted-foreground">
              Your order locks while the cashier checks it. You can unlock it to
              add more.
            </Text>
            <View
              style={{
                alignItems: "baseline",
                flexDirection: "row",
                justifyContent: "space-between",
                paddingVertical: 6,
              }}
            >
              <Text className="text-[15px] text-muted-foreground">
                {totalSub}
              </Text>
              <NativeText
                style={{
                  color: colors.foreground,
                  fontSize: 22,
                  fontVariant: ["tabular-nums"],
                  fontWeight: "800",
                }}
              >
                {shopMoney(summary.pricedTotalMinor, order.currencyCode)}
              </NativeText>
            </View>
            {submitError ? (
              <Text
                accessibilityLiveRegion="polite"
                className="text-[15px] [-rn-line-height:21] text-destructive"
              >
                {submitError}
              </Text>
            ) : null}
            <ActionButton
              disabled={submitting}
              icon="QrCodeScan"
              isLoading={submitting}
              onPress={() => void submit()}
              testID="shop-order-show-code"
              tone="gold"
            >
              Show my order code
            </ActionButton>
            <TextButton
              label="Keep shopping"
              onPress={() => choose(() => undefined)}
            />
          </View>
        )}
      </ShopperSheet>
    </View>
  )
}

function OrderLineRow({
  line,
  currencyCode,
  highlighted,
  onPress,
}: {
  line: LocalOrderLine
  currencyCode: string
  highlighted: boolean
  onPress?: () => void
}) {
  const colors = useFlatColors()
  const priced = line.unitPriceMinor !== null
  const name = orderLineName(line)
  const sub =
    !line.name && !line.unlisted
      ? "Checking the price…"
      : priced
        ? `${shopMoney(line.unitPriceMinor ?? 0, currencyCode)} each${line.detail ? ` · ${line.detail}` : ""}`
        : "Ask the cashier for the price"
  return (
    <FlatRow
      accessibilityHint="Change the quantity or remove it"
      end={
        <View style={{ alignItems: "flex-end", gap: 2 }}>
          <NativeText
            style={{
              color: colors.foreground,
              fontSize: 16,
              fontVariant: ["tabular-nums"],
              fontWeight: "800",
            }}
          >
            {priced
              ? shopMoney(
                  (line.unitPriceMinor ?? 0) * line.quantity,
                  currencyCode,
                )
              : "—"}
          </NativeText>
          <NativeText
            style={{
              color: colors.mutedForeground,
              fontSize: 13,
              fontVariant: ["tabular-nums"],
            }}
          >
            {`× ${line.quantity}`}
          </NativeText>
        </View>
      }
      highlighted={highlighted}
      lead={
        <View
          style={{
            alignItems: "center",
            height: 40,
            justifyContent: "center",
            width: 40,
          }}
        >
          <Icon
            className="size-[22px]"
            color={priced ? colors.foreground : colors.amberForeground}
            name={priced ? "Package" : "MessageCircle"}
          />
        </View>
      }
      onPress={onPress}
      sub={sub}
      title={name}
    />
  )
}

function UnknownStrip({
  shopName,
  onAdd,
  onDismiss,
}: {
  shopName: string
  onAdd: () => void
  onDismiss: () => void
}) {
  const colors = useFlatColors()
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        alignItems: "center",
        backgroundColor: colors.amber,
        flexDirection: "row",
        gap: 10,
        paddingHorizontal: FLAT_GUTTER,
        paddingVertical: 12,
      }}
      testID="shop-order-unknown"
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <NativeText
          style={{
            color: colors.amberForeground,
            fontSize: 15,
            fontWeight: "800",
          }}
        >
          {`Not on ${shopName}’s list`}
        </NativeText>
        <NativeText style={{ color: colors.amberForeground, fontSize: 14 }}>
          Add it and the cashier will price it
        </NativeText>
      </View>
      <TextButtonSmall label="Skip" onPress={onDismiss} />
      <View style={{ width: 96 }}>
        <ActionButton onPress={onAdd} size="sm" tone="gold">
          Add
        </ActionButton>
      </View>
    </View>
  )
}

function TextButtonSmall({
  label,
  onPress,
}: {
  label: string
  onPress: () => void
}) {
  const colors = useFlatColors()
  return (
    <NativeText
      accessibilityRole="button"
      onPress={onPress}
      style={{
        color: colors.amberForeground,
        fontSize: 15,
        fontWeight: "700",
        paddingHorizontal: 8,
        paddingVertical: 10,
      }}
    >
      {label}
    </NativeText>
  )
}
