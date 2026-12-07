import {
  FlatEmpty,
  FlatRow,
  FlatRows,
  FlatSection,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { Icon } from "@/components/ui/icon"
import { useAuthContext } from "@/hooks/use-auth"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useMemo } from "react"
import { Text as NativeText, View } from "react-native"
import { type LocalOrder, summarizeOrder } from "./order-model"
import {
  adoptListedOrder,
  startLocalOrder,
  useShopperOrderStore,
} from "./order-store"
import { itemsLabel, orderNumber, shopMoney, shortWhen } from "./shopper-format"
import { ShopTag } from "./shopper-parts"
import { shopHref } from "./use-shopper"

export function orderHref(businessId: string, clientOrderId: string) {
  return `${shopHref(businessId)}/order/${encodeURIComponent(clientOrderId)}`
}

export function tillHref(businessId: string, clientOrderId: string) {
  return `${shopHref(businessId)}/till/${encodeURIComponent(clientOrderId)}`
}

const EMPTY: LocalOrder[] = []

/** This shopper's in-store orders at one shop on this phone, newest first. */
export function useShopOrders(userId: string | null, businessId: string) {
  const orders = useShopperOrderStore((store) =>
    userId ? store.byUser[userId] : undefined,
  )
  return useMemo(
    () =>
      orders
        ? Object.values(orders)
            .filter((order) => order.businessId === businessId)
            .sort((a, b) => b.createdAt - a.createdAt)
        : EMPTY,
    [businessId, orders],
  )
}

/**
 * "Create order": goes back to the open order when there is one (one at a
 * time), else starts one on this phone; the sync creates it on the server.
 */
export function useCreateShopOrder(businessId: string, currencyCode: string) {
  const router = useRouter()
  const auth = useAuthContext()
  const userId = auth.profile?.id ?? null
  const orders = useShopOrders(userId, businessId)
  return useCallback(() => {
    if (!userId) return
    const open = orders.find((order) => order.status === "OPEN")
    const order = open ?? startLocalOrder(userId, { businessId, currencyCode })
    router.push(orderHref(businessId, order.clientOrderId) as never)
  }, [businessId, currencyCode, orders, router, userId])
}

/** In store: the open order, then earlier ones; empty → "Create order". */
export function ShopOrdersBody({
  businessId,
  currencyCode,
  onCreate,
}: {
  businessId: string
  currencyCode: string
  onCreate: () => void
}) {
  const router = useRouter()
  const trpc = useTRPC()
  const auth = useAuthContext()
  const userId = auth.profile?.id ?? null
  const orders = useShopOrders(userId, businessId)
  const listed = useQuery(
    trpc.shop.orders.list.queryOptions(
      { businessId },
      { retry: false, staleTime: 15_000 },
    ),
  )

  // Orders made on another phone (after a sign-in) come onto this one.
  useEffect(() => {
    if (!userId || !listed.data) return
    for (const order of listed.data.orders)
      if (order.clientOrderId)
        adoptListedOrder(userId, {
          ...order,
          clientOrderId: order.clientOrderId,
        })
  }, [listed.data, userId])

  const serverSummary = useMemo(
    () =>
      new Map(
        (listed.data?.orders ?? []).map((order) => [
          order.clientOrderId,
          order.summary,
        ]),
      ),
    [listed.data],
  )

  if (!orders.length)
    return (
      <FlatEmpty
        actionIcon="Plus"
        actionLabel="Create order"
        icon="ShoppingBag"
        message="Create an order, scan items as you shop, then pay at the till."
        onAction={onCreate}
        testID="shop-orders-empty"
        title="No orders here yet"
      />
    )

  const active = orders.filter((order) => order.status !== "CANCELLED")
  const earlier = orders.filter((order) => order.status === "CANCELLED")
  const row = (order: LocalOrder) => {
    const local = summarizeOrder(order)
    const server = serverSummary.get(order.clientOrderId)
    const summary =
      local.lineCount || !server
        ? local
        : {
            itemCount: server.itemCount,
            pricedTotalMinor: server.pricedTotalMinor,
          }
    const href =
      order.status === "SUBMITTED"
        ? tillHref(businessId, order.clientOrderId)
        : orderHref(businessId, order.clientOrderId)
    return (
      <FlatRow
        end={
          <OrderEnd
            currencyCode={currencyCode}
            order={order}
            total={summary.pricedTotalMinor}
          />
        }
        key={order.clientOrderId}
        lead={<OrderLead status={order.status} />}
        onPress={
          order.status === "CANCELLED"
            ? undefined
            : () => router.push(href as never)
        }
        sub={`${shortWhen(order.createdAt)} · ${itemsLabel(summary.itemCount)}`}
        testID={`shop-order-${order.clientOrderId}`}
        title={`Order #${orderNumber(order.clientOrderId)}`}
      />
    )
  }
  return (
    <View>
      {active.length ? (
        <>
          <FlatSection
            first
            title={active.length > 1 ? "Your orders" : "Open order"}
          />
          <FlatRows>{active.map(row)}</FlatRows>
        </>
      ) : (
        <FlatEmpty
          actionIcon="Plus"
          actionLabel="Create order"
          icon="ShoppingBag"
          message="Create an order, scan items as you shop, then pay at the till."
          onAction={onCreate}
          title="No open order"
        />
      )}
      {earlier.length ? (
        <>
          <FlatSection title="Earlier here" />
          <FlatRows>{earlier.map(row)}</FlatRows>
        </>
      ) : null}
    </View>
  )
}

function OrderLead({ status }: { status: LocalOrder["status"] }) {
  const colors = useFlatColors()
  return (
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
        color={status === "OPEN" ? colors.goldIcon : colors.mutedForeground}
        name={status === "OPEN" ? "BarcodeScan" : "Receipt"}
      />
    </View>
  )
}

function OrderEnd({
  order,
  total,
  currencyCode,
}: {
  order: LocalOrder
  total: number
  currencyCode: string
}) {
  const colors = useFlatColors()
  return (
    <View style={{ alignItems: "flex-end", gap: 4 }}>
      <NativeText
        style={{
          color: colors.foreground,
          fontSize: 15,
          fontVariant: ["tabular-nums"],
          fontWeight: "800",
        }}
      >
        {shopMoney(total, order.currencyCode || currencyCode)}
      </NativeText>
      <ShopTag
        label={
          order.status === "OPEN"
            ? "Open"
            : order.status === "SUBMITTED"
              ? "At the till"
              : "Cancelled"
        }
        tone={
          order.status === "OPEN"
            ? "amber"
            : order.status === "SUBMITTED"
              ? "sky"
              : "muted"
        }
      />
    </View>
  )
}
