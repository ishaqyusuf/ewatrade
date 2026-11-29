import { ActionButton } from "@/components/mobile/action-button"
import { AuthMethodButton } from "@/components/mobile/auth-header"
import { EmptyState } from "@/components/mobile/empty-state"
import {
  ListCard,
  RecordRow,
  SectionHeader,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import {
  type Fact,
  FactCard,
  InfoNote,
} from "@/components/mobile/payment-links/payment-link-parts"
import { QueryRefreshControl } from "@/components/mobile/query-refresh-control"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Alert, ScrollView } from "react-native"
import {
  type OrderRequestDetail,
  type ServiceRequestItem,
  usePendingPaymentReports,
  useRefreshWebsiteRequests,
  useWebsiteRequest,
} from "./use-website-requests"
import {
  CustomerCard,
  MessageCustomerCard,
  MessageThread,
  NoteCard,
  errorText,
} from "./website-request-parts"
import {
  exactLineTotalMinor,
  hasDestination,
  money,
  quantityText,
  requestAge,
  requestDraftText,
  requestStatus,
} from "./website-requests-model"

/** One website request, full screen: facts, the next step and the message. */
export function WebsiteRequestDetailScreen({
  id,
  kind,
}: {
  id: string
  kind?: string
}) {
  const request = useWebsiteRequest(id, kind)
  if (request.offline)
    return (
      <View className="px-[18px] pt-4">
        <EmptyState
          title="You’re offline"
          icon="WifiOff"
          message="Connect to the internet to handle this request."
        />
      </View>
    )
  if (request.pending)
    return (
      <View className="px-[18px] pt-4">
        <ListSkeleton count={3} label="Loading request" />
      </View>
    )
  if (!request.detail)
    return (
      <View className="gap-3 px-[18px] pt-4">
        <EmptyState
          title="Something went wrong"
          icon="TriangleAlert"
          message={
            request.error === "missing"
              ? "This request isn’t in your stores any more."
              : errorText(request.error, "Couldn’t load this request.")
          }
        />
        <AuthMethodButton
          label="Try again"
          onPress={() => void request.refetch()}
        />
      </View>
    )
  return request.detail.kind === "order" ? (
    <OrderRequestView data={request.detail.order} />
  ) : (
    <ServiceRequestView item={request.detail.service} />
  )
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView
      contentContainerClassName="gap-4 px-[18px] pb-14 pt-2"
      refreshControl={<QueryRefreshControl />}
      testID="website-request-detail"
    >
      {children}
    </ScrollView>
  )
}

function Header({
  reference,
  createdAt,
  status,
}: {
  reference: string
  createdAt: string
  status: { label: string; tone: Parameters<typeof StatusPill>[0]["tone"] }
}) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="min-w-0 flex-1 text-sm font-bold [-rn-line-height:20] text-muted-foreground">
        {reference} · {requestAge(createdAt)}
      </Text>
      <StatusPill label={status.label} tone={status.tone} />
    </View>
  )
}

/* ---------------------------------------------------------------- Orders */

function OrderRequestView({ data }: { data: OrderRequestDetail }) {
  const router = useRouter()
  const trpc = useTRPC()
  const refresh = useRefreshWebsiteRequests()
  const reports = usePendingPaymentReports(Boolean(data.orderId))
  const reportId = data.orderId ? reports.byOrder.get(data.orderId) : undefined
  const [problem, setProblem] = useState<string | null>(null)
  const lock = useRef(false)
  const confirm = useMutation(
    trpc.storefrontRequests.confirmOrder.mutationOptions({
      onSuccess: () => {
        setProblem(null)
        void refresh()
      },
      onError: (cause) => {
        setProblem(errorText(cause, "The order couldn’t be approved."))
        void refresh()
      },
      onSettled: () => {
        lock.current = false
      },
    }),
  )
  const order = data.order
  const delivery = data.fulfilment === "delivery"
  const open =
    data.status === "SUBMITTED" || data.status === "NEEDS_INFORMATION"
  const status = requestStatus({
    stage: data.stage,
    paymentStatus: order?.paymentStatus ?? null,
    paymentToCheck: Boolean(reportId),
  })
  const priceChanged = data.current.some((line) => line.priceChanged)
  const unavailable = data.current.some(
    (line) => !line.available || line.priceMinor === null,
  )
  const short = data.current.some((line) => !line.enoughStock)
  const subtotal = currentSubtotalMinor(data)
  const blocked = unavailable || short || subtotal === null
  const draft = requestDraftText({
    businessName: data.businessName,
    customerName: data.customerName,
    reference: data.reference,
    kind: "order",
    stage: data.stage,
    fulfilment: data.fulfilment,
    staffResponse: data.staffResponse,
    lines: data.lines.map((line) => ({
      name: line.itemName,
      quantity: quantityText(line.quantity),
      unitLabel: line.unitLabel,
    })),
    order: order
      ? {
          orderNumber: order.orderNumber,
          totalMinor: order.totalMinor,
          deliveryFeeMinor: order.deliveryFeeMinor,
          balanceMinor: order.balanceMinor,
          currencyCode: order.currencyCode,
          paymentStatus: order.paymentStatus,
        }
      : null,
    preferredDate: data.preferredDate,
  })

  const approvePickup = () => {
    if (subtotal === null) return
    Alert.alert(
      `Approve ${money(subtotal, data.currencyCode)} for ${data.customerName}?`,
      `${priceChanged ? "Prices changed since the customer sent this. It will be approved at today’s prices; tell the customer. " : ""}This creates the order and holds the stock for pickup. Nothing is charged yet.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Approve",
          onPress: () => {
            if (lock.current) return
            lock.current = true
            confirm.mutate({
              requestId: data.id,
              expectedRevision: data.revision,
              ...(priceChanged ? { acceptCurrentPrices: true } : {}),
            })
          },
        },
      ],
    )
  }
  const goAction = (action: "approve" | "decline" | "ask") =>
    router.push({
      pathname: "/website-requests/action",
      params: { id: data.id, kind: "order", action },
    })

  return (
    <Screen>
      <Header
        createdAt={data.createdAt}
        reference={data.reference}
        status={status}
      />
      <CustomerCard
        email={data.customerEmail}
        lines={[
          !delivery
            ? "Pickup"
            : hasDestination(data.deliveryAddress)
              ? `Delivery to ${data.deliveryAddress.trim()}`
              : "Delivery · address needed",
          ...(data.preferredDate
            ? [`Preferred date ${data.preferredDate}`]
            : []),
        ]}
        name={data.customerName}
        phone={data.customerPhone}
      />
      {data.notes ? <NoteCard label="Customer note" text={data.notes} /> : null}

      <View>
        <SectionHeader title="Items" />
        <ListCard>
          {data.lines.map((line) => {
            const current = data.current.find(
              (entry) => entry.offeringId === line.offeringId,
            )
            const warning = order
              ? null
              : !current?.available
                ? "Not for sale now"
                : current.priceMinor === null
                  ? "No fixed price now"
                  : !current.enoughStock
                    ? "Not enough stock recorded"
                    : current.priceChanged
                      ? `Now ${money(current.priceMinor, data.currencyCode)}`
                      : null
            return (
              <RecordRow
                key={line.offeringId}
                amount={money(line.observedUnitPriceMinor, data.currencyCode)}
                avatar={{ icon: "Package", tint: warning ? "amber" : "muted" }}
                meta={[
                  [
                    line.optionName && line.optionName !== line.itemName
                      ? line.optionName
                      : null,
                    `× ${quantityText(line.quantity)}${line.unitLabel ? ` ${line.unitLabel}` : ""}`,
                    line.preorder ? "Requested ahead" : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  ...(warning ? [warning] : []),
                ]}
                title={line.itemName}
              />
            )
          })}
        </ListCard>
      </View>

      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}

      {order && data.orderId ? (
        <PaymentAndHandover
          currencyCode={order.currencyCode}
          delivery={delivery}
          deliveryFeeMinor={order.deliveryFeeMinor}
          orderId={data.orderId}
          orderNumber={order.orderNumber}
          orderStatus={order.status}
          paidMinor={order.paidMinor}
          paymentLinkUntil={order.paymentLink?.expiresAt ?? null}
          paymentStatus={order.paymentStatus}
          reportId={reportId}
          totalMinor={order.totalMinor}
        />
      ) : open ? (
        <View>
          <SectionHeader title="Next step" />
          <View className="gap-3">
            <FactCard
              facts={[
                {
                  label: "Items subtotal",
                  value:
                    subtotal === null
                      ? "—"
                      : money(subtotal, data.currencyCode),
                  numeric: true,
                },
                ...(delivery
                  ? [{ label: "Delivery fee", value: "Set when you approve" }]
                  : []),
              ]}
            />
            {blocked ? (
              <InfoNote>
                {unavailable
                  ? "Some items can’t be sold now. Ask the customer or decline."
                  : short
                    ? "Recorded stock isn’t enough for some items. Update stock or ask the customer."
                    : "A quantity doesn’t come to a whole price. Ask the customer."}
              </InfoNote>
            ) : priceChanged ? (
              <InfoNote>
                Prices changed since the customer sent this. Approving uses
                today’s prices.
              </InfoNote>
            ) : null}
            <ActionButton
              disabled={blocked || confirm.isPending}
              icon="Check"
              isLoading={confirm.isPending}
              loadingLabel="Approving…"
              testID="website-request-approve"
              onPress={() => (delivery ? goAction("approve") : approvePickup())}
            >
              {delivery
                ? "Approve and set delivery fee"
                : subtotal === null
                  ? "Approve"
                  : `Approve · ${money(subtotal, data.currencyCode)}`}
            </ActionButton>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <ActionButton
                  disabled={confirm.isPending}
                  icon="HelpCircle"
                  variant="outline"
                  onPress={() => goAction("ask")}
                >
                  Ask for info
                </ActionButton>
              </View>
              <View className="flex-1">
                <ActionButton
                  disabled={confirm.isPending}
                  icon="Ban"
                  variant="outline"
                  onPress={() => goAction("decline")}
                >
                  Decline
                </ActionButton>
              </View>
            </View>
          </View>
        </View>
      ) : data.staffResponse ? (
        <NoteCard label="Your reply" text={data.staffResponse} />
      ) : null}

      <MessageThread
        customerName={data.customerName}
        messages={data.messages.map((message) => ({
          id: message.id,
          fromBusiness: message.author === "business",
          body: message.body,
        }))}
      />

      <MessageCustomerCard
        key={`${data.stage}:${data.revision}:${order?.paymentStatus ?? ""}`}
        customerName={data.customerName}
        email={data.customerEmail}
        phone={data.customerPhone}
        text={draft}
      />
    </Screen>
  )
}

/** Items subtotal at today's prices, or null when any line can't be priced. */
export function currentSubtotalMinor(data: OrderRequestDetail) {
  let subtotal = 0
  for (const line of data.lines) {
    const price = data.current.find(
      (entry) => entry.offeringId === line.offeringId,
    )?.priceMinor
    const total =
      price === null || price === undefined
        ? null
        : exactLineTotalMinor(price, line.quantity)
    if (total === null) return null
    subtotal += total
  }
  return Number.isSafeInteger(subtotal) ? subtotal : null
}

/* ------------------------------------------------- Payment and hand-over */

function PaymentAndHandover({
  currencyCode,
  delivery,
  deliveryFeeMinor,
  orderId,
  orderNumber,
  orderStatus,
  paidMinor,
  paymentLinkUntil,
  paymentStatus,
  reportId,
  totalMinor,
}: {
  currencyCode: string
  delivery: boolean
  deliveryFeeMinor: number | null
  orderId: string
  orderNumber: string
  orderStatus: string
  paidMinor: number
  paymentLinkUntil: Date | string | null
  paymentStatus: string
  reportId: string | undefined
  totalMinor: number
}) {
  const router = useRouter()
  const balance = Math.max(0, totalMinor - paidMinor)
  const closed = ["COMPLETED", "CANCELLED", "REFUNDED"].includes(orderStatus)
  const facts: Fact[] = [
    { label: "Order", value: orderNumber },
    ...(delivery && deliveryFeeMinor !== null
      ? [
          {
            label: "Delivery fee",
            value:
              deliveryFeeMinor === 0
                ? "Free"
                : money(deliveryFeeMinor, currencyCode),
            numeric: true,
          },
        ]
      : []),
    { label: "Total", value: money(totalMinor, currencyCode), numeric: true },
    { label: "Paid", value: money(paidMinor, currencyCode), numeric: true },
    {
      label: "Balance",
      value: money(balance, currencyCode),
      numeric: true,
      strong: true,
    },
  ]
  return (
    <View>
      <SectionHeader
        title="Payment"
        trailing={
          <StatusPill
            label={
              paymentStatus === "PAID"
                ? "Paid"
                : reportId
                  ? "Payment to check"
                  : paidMinor > 0
                    ? "Part paid"
                    : "Not paid"
            }
            tone={paymentStatus === "PAID" ? "ok" : reportId ? "warn" : "info"}
          />
        }
      />
      <View className="gap-3">
        <FactCard facts={facts} />
        <ListCard>
          {reportId ? (
            <RecordRow
              avatar={{ icon: "ReceiptText", tint: "amber" }}
              meta="View the receipt, then confirm or reject"
              onPress={() =>
                router.push({
                  pathname: "/payment-report/[reportId]",
                  params: { reportId },
                })
              }
              testID="website-request-check-payment"
              title="Customer says they paid"
            />
          ) : null}
          {balance > 0 && !closed ? (
            <RecordRow
              avatar={{ icon: "Link", tint: "sky" }}
              meta={
                paymentLinkUntil
                  ? `Link open until ${new Date(paymentLinkUntil).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
                  : "Send the customer a bank transfer link"
              }
              onPress={() =>
                router.push({
                  pathname: "/payment-link/[orderId]",
                  params: { orderId },
                })
              }
              testID="website-request-payment-link"
              title={paymentLinkUntil ? "New payment link" : "Request payment"}
            />
          ) : null}
          {!closed ? (
            <RecordRow
              avatar={{ icon: delivery ? "Truck" : "Package", tint: "mint" }}
              meta={
                orderStatus === "READY_FOR_PICKUP" ||
                orderStatus === "OUT_FOR_DELIVERY"
                  ? "Mark it completed once handed over"
                  : `Mark it ready${delivery ? " or out for delivery" : " for pickup"}, then completed`
              }
              onPress={() =>
                router.push({
                  pathname: "/order/[orderId]",
                  params: { orderId },
                })
              }
              testID="website-request-open-order"
              title={
                orderStatus === "READY_FOR_PICKUP" ||
                orderStatus === "OUT_FOR_DELIVERY"
                  ? "Complete the order"
                  : "Mark ready"
              }
            />
          ) : (
            <RecordRow
              avatar={{ icon: "CircleCheck", tint: "muted" }}
              meta={orderNumber}
              onPress={() =>
                router.push({
                  pathname: "/order/[orderId]",
                  params: { orderId },
                })
              }
              title="Open order"
            />
          )}
        </ListCard>
      </View>
    </View>
  )
}

/* -------------------------------------------------------------- Services */

function ServiceRequestView({ item }: { item: ServiceRequestItem }) {
  const router = useRouter()
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const refresh = useRefreshWebsiteRequests()
  const tenant = useQuery(
    trpc.tenant.current.queryOptions(undefined, { enabled: !offline }),
  )
  const request = item.serviceRequest
  const quote = item.quote
  const orderId = quote?.acceptedOrderId ?? null
  const order = useQuery(
    trpc.orders.get.queryOptions(
      { orderId: orderId ?? "" },
      { enabled: !offline && Boolean(orderId), retry: false },
    ),
  )
  const reports = usePendingPaymentReports(Boolean(orderId))
  const reportId = orderId ? reports.byOrder.get(orderId) : undefined
  const [problem, setProblem] = useState<string | null>(null)
  const [acceptanceId] = useState(() => `sfa-${Crypto.randomUUID()}`)
  const accept = useMutation(
    trpc.storefrontRequests.recordServiceQuoteAcceptance.mutationOptions({
      onSuccess: () => {
        setProblem(null)
        void refresh()
      },
      onError: (cause) =>
        setProblem(errorText(cause, "The acceptance couldn’t be recorded.")),
    }),
  )
  const open =
    request.status === "SUBMITTED" || request.status === "NEEDS_INFORMATION"
  const orderData = order.data
  const status = requestStatus({
    stage: orderData ? orderStage(orderData.status) : item.stage,
    paymentStatus: orderData?.paymentStatus ?? null,
    paymentToCheck: Boolean(reportId),
  })
  const preferred = request.requestedAt
    ? `${new Date(request.requestedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}${item.preferredTime ? `, ${item.preferredTime}` : ""}`
    : null
  const draft = requestDraftText({
    businessName: tenant.data?.tenant?.name ?? "",
    customerName: request.customerName,
    reference: item.reference,
    kind: "service",
    stage: orderData ? orderStage(orderData.status) : item.stage,
    staffResponse: request.staffResponse,
    lines: request.lines.map((line) => ({
      name: line.offering.catalogItem.name,
      quantity: quantityText(String(line.requestedQuantity)),
    })),
    quote: quote
      ? {
          totalMinor: quote.totalMinor,
          currencyCode: quote.currencyCode,
          expiresAt: quote.expiresAt
            ? new Date(quote.expiresAt).toISOString()
            : null,
        }
      : null,
    order: orderData
      ? {
          orderNumber: orderData.orderNumber,
          totalMinor: orderData.totalMinor,
          balanceMinor: Math.max(
            0,
            orderData.totalMinor - orderData.amountPaidMinor,
          ),
          currencyCode: orderData.currencyCode,
          paymentStatus: orderData.paymentStatus,
        }
      : null,
    preferredDate: preferred,
  })
  const goAction = (action: "quote" | "decline" | "ask") =>
    router.push({
      pathname: "/website-requests/action",
      params: { id: request.id, kind: "service", action },
    })

  return (
    <Screen>
      <Header
        createdAt={new Date(item.createdAt).toISOString()}
        reference={item.reference}
        status={status}
      />
      <CustomerCard
        email={null}
        lines={[
          ...(preferred ? [`Preferred ${preferred} (not booked)`] : []),
          ...(item.collectionAddress
            ? [`Collect from ${item.collectionAddress}`]
            : []),
        ]}
        name={request.customerName}
        phone={item.customerPhoneE164 ?? request.customerPhone}
      />
      {request.details ? (
        <NoteCard label="What they need" text={request.details} />
      ) : null}
      <View>
        <SectionHeader title="Services" />
        <ListCard>
          {request.lines.map((line) => (
            <RecordRow
              key={line.offeringId}
              amount={
                line.offering.pricingPolicy === "FIXED" &&
                line.offering.fixedPriceMinor !== null
                  ? money(
                      line.offering.fixedPriceMinor,
                      line.offering.currencyCode,
                    )
                  : undefined
              }
              avatar={{ icon: "Clock", tint: "muted" }}
              meta={[
                (line.variantName || line.offeringName) !==
                line.offering.catalogItem.name
                  ? line.variantName || line.offeringName
                  : null,
                `× ${quantityText(String(line.requestedQuantity))}`,
              ]
                .filter(Boolean)
                .join(" · ")}
              title={line.offering.catalogItem.name}
            />
          ))}
        </ListCard>
      </View>

      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}

      {orderData && orderId ? (
        <PaymentAndHandover
          currencyCode={orderData.currencyCode}
          delivery={quote?.fulfilmentType === "DELIVERY"}
          deliveryFeeMinor={quote?.fulfilmentFeeMinor ?? null}
          orderId={orderId}
          orderNumber={orderData.orderNumber}
          orderStatus={orderData.status}
          paidMinor={orderData.amountPaidMinor}
          paymentLinkUntil={null}
          paymentStatus={orderData.paymentStatus}
          reportId={reportId}
          totalMinor={orderData.totalMinor}
        />
      ) : quote && quote.status === "ISSUED" ? (
        <View>
          <SectionHeader title="Quote sent" />
          <View className="gap-3">
            <FactCard
              facts={[
                {
                  label: "Total",
                  value: money(quote.totalMinor, quote.currencyCode),
                  numeric: true,
                  strong: true,
                },
                ...(quote.expiresAt
                  ? [
                      {
                        label: "Valid until",
                        value: new Date(quote.expiresAt).toLocaleDateString(
                          "en-NG",
                          { day: "numeric", month: "short" },
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            <InfoNote>
              The customer can accept on their receipt. If they accepted on
              WhatsApp, record it here; that creates the order.
            </InfoNote>
            <ActionButton
              disabled={accept.isPending}
              icon="Check"
              isLoading={accept.isPending}
              loadingLabel="Recording…"
              onPress={() =>
                Alert.alert(
                  `Record ${request.customerName}’s acceptance?`,
                  `This creates a ${money(quote.totalMinor, quote.currencyCode)} order. Nothing is charged yet.`,
                  [
                    { text: "Not now", style: "cancel" },
                    {
                      text: "Record",
                      onPress: () =>
                        accept.mutate({
                          requestId: request.id,
                          clientAcceptanceId: acceptanceId,
                        }),
                    },
                  ],
                )
              }
            >
              Customer accepted on WhatsApp
            </ActionButton>
          </View>
        </View>
      ) : open ? (
        <View>
          <SectionHeader title="Next step" />
          <View className="gap-3">
            <ActionButton
              icon="ReceiptText"
              testID="website-request-quote"
              onPress={() => goAction("quote")}
            >
              Send quote
            </ActionButton>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <ActionButton
                  icon="HelpCircle"
                  variant="outline"
                  onPress={() => goAction("ask")}
                >
                  Ask for info
                </ActionButton>
              </View>
              <View className="flex-1">
                <ActionButton
                  icon="Ban"
                  variant="outline"
                  onPress={() => goAction("decline")}
                >
                  Decline
                </ActionButton>
              </View>
            </View>
          </View>
        </View>
      ) : request.staffResponse ? (
        <NoteCard label="Your reply" text={request.staffResponse} />
      ) : null}

      <MessageThread
        customerName={request.customerName}
        messages={item.messages.map((message) => ({
          id: message.id,
          fromBusiness: message.author === "STAFF",
          body: message.body,
        }))}
      />

      <MessageCustomerCard
        key={`${item.stage}:${request.revision}:${orderData?.paymentStatus ?? ""}`}
        customerName={request.customerName}
        email={null}
        phone={item.customerPhoneE164}
        text={draft}
      />
    </Screen>
  )
}

function orderStage(status: string) {
  if (status === "COMPLETED") return "completed"
  if (status === "CANCELLED" || status === "REFUNDED") return "cancelled"
  if (status === "READY_FOR_PICKUP" || status === "OUT_FOR_DELIVERY")
    return "ready"
  return "confirmed"
}
