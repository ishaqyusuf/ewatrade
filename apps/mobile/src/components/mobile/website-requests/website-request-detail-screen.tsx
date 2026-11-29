import { ActionButton } from "@/components/mobile/action-button"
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
import { useTRPC } from "@/trpc/client"
import { useMutation } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Alert, ScrollView } from "react-native"
import {
  type OrderRequestDetail,
  type RequestLifecycleView,
  type ServiceRequestItem,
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
  canCancelAfterApproval,
  exactLineTotalMinor,
  hasDestination,
  money,
  quantityText,
  requestAge,
  requestStatus,
} from "./website-requests-model"

type ActionName = "approve" | "decline" | "ask" | "quote" | "cancel"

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
          icon="WifiOff"
          message="Connect to the internet to handle this request."
          title="You’re offline"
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
          icon="TriangleAlert"
          message={
            request.error === "missing"
              ? "This request isn’t in your stores any more."
              : errorText(request.error, "Couldn’t load this request.")
          }
          title="Something went wrong"
        />
        <ActionButton variant="outline" onPress={() => void request.refetch()}>
          Try again
        </ActionButton>
      </View>
    )
  return request.detail.kind === "order" ? (
    <OrderRequestView data={request.detail.order} />
  ) : (
    <ServiceRequestView
      item={request.detail.service}
      view={request.detail.view}
    />
  )
}

function useGoAction(kind: "order" | "service", id: string) {
  const router = useRouter()
  return (action: ActionName) =>
    router.push({
      pathname: "/website-requests/action",
      params: { id, kind, action },
    })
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
  view,
}: {
  reference: string
  createdAt: string
  view: Pick<RequestLifecycleView, "lifecycle"> | undefined
}) {
  const status = view ? requestStatus(view.lifecycle) : null
  return (
    <View className="flex-row items-center justify-between gap-3">
      <Text className="min-w-0 flex-1 text-sm font-bold [-rn-line-height:20] text-muted-foreground">
        {reference} · {requestAge(createdAt)}
      </Text>
      {status ? <StatusPill label={status.label} tone={status.tone} /> : null}
    </View>
  )
}

function NextStepButtons({
  disabled,
  onAsk,
  onDecline,
}: {
  disabled?: boolean
  onAsk: () => void
  onDecline: () => void
}) {
  return (
    <View className="flex-row gap-3">
      <View className="flex-1">
        <ActionButton
          disabled={disabled}
          icon="HelpCircle"
          variant="outline"
          onPress={onAsk}
        >
          Ask for info
        </ActionButton>
      </View>
      <View className="flex-1">
        <ActionButton
          disabled={disabled}
          icon="Ban"
          variant="outline"
          onPress={onDecline}
        >
          Decline
        </ActionButton>
      </View>
    </View>
  )
}

/* ---------------------------------------------------------------- Orders */

function OrderRequestView({ data }: { data: OrderRequestDetail }) {
  const trpc = useTRPC()
  const refresh = useRefreshWebsiteRequests()
  const goAction = useGoAction("order", data.id)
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
  const delivery = data.fulfilment === "delivery"
  const open =
    data.lifecycle === "submitted" || data.lifecycle === "needs_information"
  const priceChanged = data.current.some((line) => line.priceChanged)
  const unavailable = data.current.some(
    (line) => !line.available || line.priceMinor === null,
  )
  const short = data.current.some((line) => !line.enoughStock)
  const subtotal = currentSubtotalMinor(data)
  const blocked = unavailable || short || subtotal === null

  const approvePickup = () => {
    if (subtotal === null) return
    Alert.alert(
      `Approve ${money(subtotal, data.currencyCode)} for ${data.customerName}?`,
      `${priceChanged ? "Prices changed since the customer sent this. It will be approved at today’s prices; tell the customer. " : ""}This creates the order, holds the stock for pickup and makes a payment link.`,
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

  return (
    <Screen>
      <Header
        createdAt={data.createdAt}
        reference={data.reference}
        view={data}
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
            const warning = data.order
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
                    line.optionName &&
                    line.optionName !== line.itemName &&
                    line.optionName !== line.unitLabel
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

      {data.order ? (
        <Lifecycle
          delivery={delivery}
          kind="order"
          onCancel={() => goAction("cancel")}
          requestId={data.id}
          view={data}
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
            <NextStepButtons
              disabled={confirm.isPending}
              onAsk={() => goAction("ask")}
              onDecline={() => goAction("decline")}
            />
          </View>
        </View>
      ) : (data.cancelReason ?? data.staffResponse) ? (
        <NoteCard
          label="Your reply"
          text={data.cancelReason ?? data.staffResponse ?? ""}
        />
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
        key={`${data.lifecycle}:${data.revision}`}
        customerName={data.customerName}
        email={data}
        kind="order"
        requestId={data.id}
        share={data.share}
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

/* --------------------------------------- Payment, hand-over and cancelling */

const BLOCKED_TEXT: Record<string, string> = {
  no_bank_details: "Add bank details to send a payment link.",
  nothing_due: "Nothing is left to pay.",
  not_ngn: "Payment links work for naira orders only.",
  order_closed: "This order is closed.",
  unavailable: "The payment link couldn’t be created. Try again.",
}

function shortDate(value: string | Date) {
  return new Date(value).toLocaleString("en-NG", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  })
}

function Lifecycle({
  view,
  kind,
  requestId,
  delivery,
  onCancel,
}: {
  view: Pick<
    RequestLifecycleView,
    | "lifecycle"
    | "order"
    | "payment"
    | "bankDetailsMissing"
    | "linkBlocked"
    | "claimRejected"
  >
  kind: "order" | "service"
  requestId: string
  delivery: boolean
  onCancel: () => void
}) {
  const router = useRouter()
  const trpc = useTRPC()
  const refresh = useRefreshWebsiteRequests()
  const [problem, setProblem] = useState<string | null>(null)
  const options = (fallback: string) => ({
    onSuccess: () => {
      setProblem(null)
      void refresh()
    },
    onError: (cause: unknown) => setProblem(errorText(cause, fallback)),
  })
  const createLink = useMutation(
    trpc.storefrontRequests.createPaymentLink.mutationOptions(
      options("The payment link couldn’t be created."),
    ),
  )
  const markReady = useMutation(
    trpc.storefrontRequests.markReady.mutationOptions(
      options("Couldn’t mark it ready."),
    ),
  )
  const complete = useMutation(
    trpc.storefrontRequests.complete.mutationOptions(
      options("Couldn’t complete the order."),
    ),
  )
  const order = view.order
  if (!order) return null
  const payment = view.payment
  const lifecycle = view.lifecycle
  const busy = createLink.isPending || markReady.isPending || complete.isPending
  const closed = ["completed", "cancelled", "declined", "withdrawn"].includes(
    lifecycle,
  )
  const facts: Fact[] = [
    { label: "Order", value: order.orderNumber },
    {
      label: "Total",
      value: money(order.totalMinor, order.currencyCode),
      numeric: true,
    },
    {
      label: "Paid",
      value: money(order.paidMinor, order.currencyCode),
      numeric: true,
    },
    {
      label: "Balance",
      value: money(order.balanceMinor, order.currencyCode),
      numeric: true,
      strong: true,
    },
  ]
  const linkUsable = payment && !payment.expired && payment.linkUrl
  const blockedText = view.bankDetailsMissing
    ? BLOCKED_TEXT.no_bank_details
    : view.linkBlocked
      ? (BLOCKED_TEXT[view.linkBlocked] ?? BLOCKED_TEXT.unavailable)
      : null
  const needsLink =
    !closed && order.balanceMinor > 0 && !linkUsable && lifecycle !== "paid"
  const claimToCheck =
    payment?.reportId && payment.reportStatus === "SUBMITTED"
      ? payment.reportId
      : null
  const claimed = payment?.claimedAmountMinor ?? null

  return (
    <View className="gap-4">
      <View>
        <SectionHeader title="Payment" />
        <View className="gap-3">
          <FactCard facts={facts} />
          {claimToCheck ? (
            <ListCard>
              <RecordRow
                avatar={{ icon: "ReceiptText", tint: "amber" }}
                meta={[
                  claimed !== null
                    ? `Says they paid ${money(claimed, order.currencyCode)}`
                    : "Says they paid",
                  payment?.receiptAvailable
                    ? "View the receipt, then confirm or reject"
                    : "Check your bank, then confirm or reject",
                ]}
                onPress={() =>
                  router.push({
                    pathname: "/payment-report/[reportId]",
                    params: { reportId: claimToCheck },
                  })
                }
                testID="website-request-check-payment"
                title="Check the customer’s payment"
              />
            </ListCard>
          ) : null}
          {view.claimRejected && !claimToCheck ? (
            <InfoNote>
              You said the last payment wasn’t received. The customer can try
              again with the same link.
            </InfoNote>
          ) : null}
          {linkUsable && payment && !closed && order.balanceMinor > 0 ? (
            <FactCard
              facts={[
                {
                  label: "Payment link",
                  value: `${money(payment.amountMinor, order.currencyCode)} · until ${shortDate(payment.expiresAt)}`,
                },
                ...(payment.bankName
                  ? [
                      {
                        label: "Pays into",
                        value: [payment.bankName, payment.accountNumber]
                          .filter(Boolean)
                          .join(" · "),
                      },
                    ]
                  : []),
              ]}
            />
          ) : null}
          {needsLink ? (
            <View className="gap-2">
              {blockedText ? (
                <StatusBanner icon="Info" message={blockedText} tone="muted" />
              ) : payment?.expired ? (
                <InfoNote>The payment link expired.</InfoNote>
              ) : null}
              <ActionButton
                disabled={busy}
                icon="Link"
                isLoading={createLink.isPending}
                loadingLabel="Creating link…"
                testID="website-request-create-link"
                variant="outline"
                onPress={() => createLink.mutate({ kind, requestId })}
              >
                {payment?.expired
                  ? "Make a new payment link"
                  : "Make payment link"}
              </ActionButton>
            </View>
          ) : null}
        </View>
      </View>

      {!closed ? (
        <View>
          <SectionHeader title="Hand over" />
          <View className="gap-3">
            {lifecycle === "ready" ? (
              <ActionButton
                disabled={busy}
                icon="CircleCheck"
                isLoading={complete.isPending}
                loadingLabel="Completing…"
                testID="website-request-complete"
                onPress={() =>
                  Alert.alert(
                    "Complete this order?",
                    `${order.balanceMinor > 0 ? `${money(order.balanceMinor, order.currencyCode)} is still unpaid. ` : ""}This marks it handed over and takes the items out of stock.`,
                    [
                      { text: "Not now", style: "cancel" },
                      {
                        text: "Complete",
                        onPress: () => complete.mutate({ kind, requestId }),
                      },
                    ],
                  )
                }
              >
                Completed
              </ActionButton>
            ) : (
              <ActionButton
                disabled={busy}
                icon={delivery ? "Truck" : "Package"}
                isLoading={markReady.isPending}
                loadingLabel="Saving…"
                testID="website-request-ready"
                variant={lifecycle === "paid" ? undefined : "outline"}
                onPress={() =>
                  Alert.alert(
                    delivery
                      ? "Mark it out for delivery?"
                      : "Mark it ready for pickup?",
                    `${order.balanceMinor > 0 ? `${money(order.balanceMinor, order.currencyCode)} is still unpaid. ` : ""}The customer’s order page shows the new status.`,
                    [
                      { text: "Not now", style: "cancel" },
                      {
                        text: delivery ? "Out for delivery" : "Ready",
                        onPress: () => markReady.mutate({ kind, requestId }),
                      },
                    ],
                  )
                }
              >
                {delivery ? "Mark out for delivery" : "Mark ready"}
              </ActionButton>
            )}
            {canCancelAfterApproval(lifecycle) ? (
              <ActionButton
                disabled={busy}
                icon="Ban"
                testID="website-request-cancel"
                variant="ghost"
                onPress={onCancel}
              >
                Cancel order
              </ActionButton>
            ) : null}
          </View>
        </View>
      ) : null}

      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}

      <ListCard>
        <RecordRow
          avatar={{ icon: "ReceiptText", tint: "muted" }}
          meta={order.orderNumber}
          onPress={() =>
            router.push({
              pathname: "/order/[orderId]",
              params: { orderId: order.id },
            })
          }
          title="Open the order"
        />
      </ListCard>
    </View>
  )
}

/* -------------------------------------------------------------- Services */

function ServiceRequestView({
  item,
  view,
}: {
  item: ServiceRequestItem
  view: RequestLifecycleView | undefined
}) {
  const trpc = useTRPC()
  const refresh = useRefreshWebsiteRequests()
  const request = item.serviceRequest
  const goAction = useGoAction("service", request.id)
  const quote = item.quote
  const lifecycle = view?.lifecycle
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
  const open = lifecycle === "submitted" || lifecycle === "needs_information"
  const preferred = request.requestedAt
    ? `${new Date(request.requestedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}${item.preferredTime ? `, ${item.preferredTime}` : ""}`
    : null

  return (
    <Screen>
      <Header
        createdAt={new Date(item.createdAt).toISOString()}
        reference={item.reference}
        view={view}
      />
      <CustomerCard
        email={view?.customerEmail ?? null}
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

      {view?.order ? (
        <Lifecycle
          delivery={quote?.fulfilmentType === "DELIVERY"}
          kind="service"
          onCancel={() => goAction("cancel")}
          requestId={request.id}
          view={view}
        />
      ) : lifecycle === "quoted" && quote ? (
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
              The customer can accept on their order page. If they accepted on
              WhatsApp, record it here; that creates the order and its payment
              link.
            </InfoNote>
            <ActionButton
              disabled={accept.isPending}
              icon="Check"
              isLoading={accept.isPending}
              loadingLabel="Recording…"
              testID="website-request-accept-quote"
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
            <ActionButton
              icon="Ban"
              variant="ghost"
              onPress={() => goAction("decline")}
            >
              Decline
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
            <NextStepButtons
              onAsk={() => goAction("ask")}
              onDecline={() => goAction("decline")}
            />
          </View>
        </View>
      ) : (view?.cancelReason ?? request.staffResponse) ? (
        <NoteCard
          label="Your reply"
          text={view?.cancelReason ?? request.staffResponse ?? ""}
        />
      ) : null}

      <MessageThread
        customerName={request.customerName}
        messages={item.messages.map((message) => ({
          id: message.id,
          fromBusiness: message.author === "STAFF",
          body: message.body,
        }))}
      />

      {view ? (
        <MessageCustomerCard
          key={`${view.lifecycle}:${request.revision}`}
          customerName={request.customerName}
          email={view}
          kind="service"
          requestId={request.id}
          share={view.share}
        />
      ) : null}
    </Screen>
  )
}
