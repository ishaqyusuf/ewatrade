import { ActionButton } from "@/components/mobile/action-button"
import { EmptyState } from "@/components/mobile/empty-state"
import { FinanceFormBody } from "@/components/mobile/finance/finance-form-body"
import { FormField } from "@/components/mobile/form-field"
import { SectionHeader } from "@/components/mobile/green-till/kit"
import { MoneyField } from "@/components/mobile/money-field"
import {
  FactCard,
  InfoNote,
} from "@/components/mobile/payment-links/payment-link-parts"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { Textarea } from "@/components/ui/textarea"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { useMutation } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useRef, useState } from "react"
import { Alert } from "react-native"
import {
  type OrderRequestDetail,
  type ServiceRequestItem,
  useRefreshWebsiteRequests,
  useWebsiteRequest,
} from "./use-website-requests"
import { currentSubtotalMinor } from "./website-request-detail-screen"
import { errorText } from "./website-request-parts"
import {
  hasDestination,
  money,
  parseMoneyInput,
  quantityText,
} from "./website-requests-model"

export type RequestAction = "approve" | "decline" | "ask" | "quote" | "cancel"

export const REQUEST_ACTION_TITLES: Record<RequestAction, string> = {
  approve: "Approve order",
  decline: "Decline request",
  ask: "Ask for info",
  quote: "Send quote",
  cancel: "Cancel order",
}

/** Full-screen forms for the steps that need typing. */
export function WebsiteRequestActionScreen({
  id,
  kind,
  action,
}: {
  id: string
  kind?: string
  action: RequestAction
}) {
  const request = useWebsiteRequest(id, kind)
  if (!request.detail)
    return (
      <View className="px-[18px] pt-4">
        <EmptyState
          title={request.pending ? "Loading" : "Couldn’t load"}
          icon={request.pending ? "Clock" : "TriangleAlert"}
          message={
            request.pending
              ? "Loading request…"
              : request.offline
                ? "Connect to the internet to handle this request."
                : "Couldn’t load this request."
          }
        />
      </View>
    )
  const detail = request.detail
  if (detail.kind === "order") {
    if (action === "approve") return <ApproveOrderForm data={detail.order} />
    if (action === "cancel")
      return (
        <CancelForm
          kind="order"
          name={detail.order.customerName}
          reference={detail.order.reference}
          requestId={detail.order.id}
          title="cancel"
        />
      )
    if (action === "decline" || action === "ask")
      return <RespondForm action={action} order={detail.order} />
  } else {
    const service = detail.service
    const open = ["SUBMITTED", "NEEDS_INFORMATION"].includes(
      service.serviceRequest.status,
    )
    if (action === "quote") return <QuoteForm item={service} />
    // A quoted request (or an approved one) is closed through cancel, which
    // declines before approval and cancels after.
    if (action === "cancel" || (action === "decline" && !open))
      return (
        <CancelForm
          kind="service"
          name={service.serviceRequest.customerName}
          reference={service.reference}
          requestId={service.serviceRequest.id}
          title={action === "cancel" ? "cancel" : "decline"}
        />
      )
    if (action === "decline" || action === "ask")
      return <RespondForm action={action} service={service} />
  }
  return (
    <View className="px-[18px] pt-4">
      <EmptyState
        title="Not available"
        icon="Info"
        message="This step isn’t available here."
      />
    </View>
  )
}

function useDone() {
  const router = useRouter()
  const refresh = useRefreshWebsiteRequests()
  return () => {
    void refresh()
    if (router.canGoBack()) router.back()
  }
}

/* --------------------------------------------------------------- Approve */

function ApproveOrderForm({ data }: { data: OrderRequestDetail }) {
  const trpc = useTRPC()
  const done = useDone()
  const lock = useRef(false)
  const [address, setAddress] = useState(data.deliveryAddress ?? "")
  const [fee, setFee] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const confirm = useMutation(
    trpc.storefrontRequests.confirmOrder.mutationOptions({
      onSuccess: done,
      onError: (cause) =>
        setProblem(errorText(cause, "The order couldn’t be approved.")),
      onSettled: () => {
        lock.current = false
      },
    }),
  )
  const delivery = data.fulfilment === "delivery"
  const addressReady = hasDestination(address)
  const feeMinor = !delivery ? 0 : parseMoneyInput(fee)
  const subtotal = currentSubtotalMinor(data)
  const priceChanged = data.current.some((line) => line.priceChanged)
  const total =
    subtotal !== null && feeMinor !== null ? subtotal + feeMinor : null
  const blocked =
    confirm.isPending ||
    total === null ||
    (delivery && !addressReady) ||
    data.current.some(
      (line) =>
        !line.available || line.priceMinor === null || !line.enoughStock,
    )
  const submit = () => {
    if (blocked || total === null) return
    Alert.alert(
      `Approve ${money(total, data.currencyCode)} for ${data.customerName}?`,
      `This creates the order and holds the stock${delivery ? " for delivery" : " for pickup"}. Nothing is charged yet.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Approve",
          onPress: () => {
            if (lock.current) return
            lock.current = true
            setProblem(null)
            confirm.mutate({
              requestId: data.id,
              expectedRevision: data.revision,
              ...(delivery && feeMinor !== null
                ? {
                    deliveryFeeMinor: feeMinor,
                    deliveryAddress: address.trim(),
                  }
                : {}),
              ...(priceChanged ? { acceptCurrentPrices: true } : {}),
            })
          },
        },
      ],
    )
  }
  return (
    <FinanceFormBody>
      <Text className="pt-2 text-base font-bold [-rn-line-height:22] text-foreground">
        {data.customerName} · {data.reference}
      </Text>
      {delivery ? (
        <>
          <FormField
            error={
              address.trim() && !addressReady
                ? "Add a street or landmark (8 to 300 characters)."
                : undefined
            }
            label="Delivery address"
            multiline
            onChangeText={setAddress}
            placeholder="Street address or a landmark"
            testID="website-request-address"
            value={address}
          />
          <MoneyField
            currencyCode={data.currencyCode}
            error={
              fee && feeMinor === null
                ? "Enter an amount like 1500."
                : undefined
            }
            helper="Use 0 for free delivery. Added to the order total."
            label="Delivery fee"
            onChangeValue={setFee}
            testID="website-request-fee"
            value={fee}
          />
        </>
      ) : null}
      <FactCard
        facts={[
          {
            label: "Items",
            value: subtotal === null ? "—" : money(subtotal, data.currencyCode),
            numeric: true,
          },
          ...(delivery
            ? [
                {
                  label: "Delivery",
                  value:
                    feeMinor === null
                      ? "—"
                      : feeMinor === 0
                        ? "Free"
                        : money(feeMinor, data.currencyCode),
                  numeric: true,
                },
              ]
            : []),
          {
            label: "Total",
            value: total === null ? "—" : money(total, data.currencyCode),
            numeric: true,
            strong: true,
          },
        ]}
      />
      {priceChanged ? (
        <InfoNote>
          Prices changed since the customer sent this. Approving uses today’s
          prices; tell the customer.
        </InfoNote>
      ) : null}
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      <ActionButton
        disabled={blocked}
        icon="Check"
        isLoading={confirm.isPending}
        loadingLabel="Approving…"
        testID="website-request-approve-submit"
        onPress={submit}
      >
        {total === null
          ? "Approve"
          : `Approve · ${money(total, data.currencyCode)}`}
      </ActionButton>
    </FinanceFormBody>
  )
}

/* ------------------------------------------------------- Decline / ask */

function RespondForm({
  action,
  order,
  service,
}: {
  action: "decline" | "ask"
  order?: OrderRequestDetail
  service?: ServiceRequestItem
}) {
  const trpc = useTRPC()
  const done = useDone()
  const [clientMessageId] = useState(() => Crypto.randomUUID())
  const delivery = order?.fulfilment === "delivery"
  const [message, setMessage] = useState(() =>
    action === "ask" &&
    order &&
    delivery &&
    !hasDestination(order.deliveryAddress)
      ? `Please share the delivery address or a landmark for your order ${order.reference}.`
      : "",
  )
  const [problem, setProblem] = useState<string | null>(null)
  const options = {
    onSuccess: done,
    onError: (cause: unknown) =>
      setProblem(errorText(cause, "Your reply couldn’t be sent.")),
  }
  const respondOrder = useMutation(
    trpc.storefrontRequests.respondOrder.mutationOptions(options),
  )
  const respondService = useMutation(
    trpc.storefrontRequests.respondService.mutationOptions(options),
  )
  const pending = respondOrder.isPending || respondService.isPending
  const text = message.trim()
  const valid = text.length >= 3 && text.length <= 800
  const name = order?.customerName ?? service?.serviceRequest.customerName ?? ""
  const submit = () => {
    if (!valid || pending) return
    setProblem(null)
    const apiAction = action === "decline" ? "decline" : "request_information"
    if (order)
      respondOrder.mutate({
        requestId: order.id,
        expectedRevision: order.revision,
        action: apiAction,
        message: text,
        clientMessageId,
      })
    else if (service)
      respondService.mutate({
        requestId: service.serviceRequest.id,
        storeId: service.serviceRequest.storeId,
        expectedRevision: service.serviceRequest.revision,
        action: apiAction,
        message: text,
        clientMessageId,
      })
  }
  return (
    <FinanceFormBody>
      <Text className="pt-2 text-base font-bold [-rn-line-height:22] text-foreground">
        {name} · {order?.reference ?? service?.reference}
      </Text>
      <View className="gap-2">
        <Text className="text-sm font-bold text-foreground">
          {action === "decline" ? "Reason" : "Your question"}
        </Text>
        <Textarea
          accessibilityLabel={action === "decline" ? "Reason" : "Your question"}
          autoFocus
          className="min-h-32 rounded-2xl border-0 bg-card px-3.5 py-3 text-base"
          maxLength={800}
          numberOfLines={6}
          onChangeText={setMessage}
          placeholder={
            action === "decline"
              ? "For example: sold out until next week"
              : "What do you need to know?"
          }
          testID="website-request-message"
          value={message}
        />
      </View>
      <InfoNote>
        {action === "decline"
          ? `${name} sees this on their receipt. The request closes.`
          : `${name} sees this on their receipt and can reply there.`}
      </InfoNote>
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      <ActionButton
        disabled={!valid || pending}
        icon={action === "decline" ? "Ban" : "HelpCircle"}
        isLoading={pending}
        loadingLabel="Sending…"
        testID="website-request-respond-submit"
        variant={action === "decline" ? "destructive" : undefined}
        onPress={submit}
      >
        {action === "decline" ? "Decline request" : "Send question"}
      </ActionButton>
    </FinanceFormBody>
  )
}

/* ---------------------------------------------------------------- Cancel */

function CancelForm({
  kind,
  requestId,
  name,
  reference,
  title,
}: {
  kind: "order" | "service"
  requestId: string
  name: string
  reference: string
  title: "cancel" | "decline"
}) {
  const trpc = useTRPC()
  const done = useDone()
  const [clientMessageId] = useState(() => Crypto.randomUUID())
  const [reason, setReason] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const cancel = useMutation(
    trpc.storefrontRequests.cancel.mutationOptions({
      onSuccess: done,
      onError: (cause) =>
        setProblem(errorText(cause, "It couldn’t be cancelled. Try again.")),
    }),
  )
  const text = reason.trim()
  const valid = text.length >= 3 && text.length <= 500
  const submit = () => {
    if (!valid || cancel.isPending) return
    Alert.alert(
      title === "cancel"
        ? `Cancel ${name}’s order?`
        : `Decline ${name}’s request?`,
      title === "cancel"
        ? "The stock held for it is released. Refund any payment yourself."
        : "The request closes and the customer sees your reason.",
      [
        { text: "Keep it", style: "cancel" },
        {
          text: title === "cancel" ? "Cancel order" : "Decline",
          style: "destructive",
          onPress: () => {
            setProblem(null)
            cancel.mutate({ kind, requestId, reason: text, clientMessageId })
          },
        },
      ],
    )
  }
  return (
    <FinanceFormBody>
      <Text className="pt-2 text-base font-bold [-rn-line-height:22] text-foreground">
        {name} · {reference}
      </Text>
      <View className="gap-2">
        <Text className="text-sm font-bold text-foreground">Reason</Text>
        <Textarea
          accessibilityLabel="Reason"
          autoFocus
          className="min-h-32 rounded-2xl border-0 bg-card px-3.5 py-3 text-base"
          maxLength={500}
          numberOfLines={6}
          onChangeText={setReason}
          placeholder="For example: out of stock until next month"
          testID="website-request-cancel-reason"
          value={reason}
        />
      </View>
      <InfoNote>{`${name} sees this on their order page.`}</InfoNote>
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      <ActionButton
        disabled={!valid || cancel.isPending}
        icon="Ban"
        isLoading={cancel.isPending}
        loadingLabel="Saving…"
        testID="website-request-cancel-submit"
        variant="destructive"
        onPress={submit}
      >
        {title === "cancel" ? "Cancel order" : "Decline request"}
      </ActionButton>
    </FinanceFormBody>
  )
}

/* ----------------------------------------------------------------- Quote */

function QuoteForm({ item }: { item: ServiceRequestItem }) {
  const trpc = useTRPC()
  const done = useDone()
  const request = item.serviceRequest
  const currency = request.lines[0]?.offering.currencyCode ?? "NGN"
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      request.lines.map((line) => [
        line.offeringId,
        line.offering.pricingPolicy === "FIXED" &&
        line.offering.fixedPriceMinor !== null
          ? String(line.offering.fixedPriceMinor / 100)
          : "",
      ]),
    ),
  )
  const [fee, setFee] = useState("0")
  const [note, setNote] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const [clientQuoteId] = useState(() => `sfq-${Crypto.randomUUID()}`)
  const issue = useMutation(
    trpc.storefrontRequests.issueServiceQuote.mutationOptions({
      onSuccess: done,
      onError: (cause) =>
        setProblem(errorText(cause, "The quote couldn’t be sent.")),
    }),
  )
  const lines = request.lines.map((line) => ({
    offeringId: line.offeringId,
    quantity: quantityText(String(line.requestedQuantity)),
    unitPriceMinor: parseMoneyInput(prices[line.offeringId] ?? ""),
  }))
  const feeMinor = parseMoneyInput(fee || "0")
  const ready =
    lines.every((line) => line.unitPriceMinor !== null) && feeMinor !== null
  const total = Math.round(
    lines.reduce(
      (sum, line) => sum + (line.unitPriceMinor ?? 0) * Number(line.quantity),
      0,
    ) + (feeMinor ?? 0),
  )
  const submit = () => {
    if (!ready || issue.isPending) return
    Alert.alert(
      `Send a ${money(total, currency)} quote to ${request.customerName}?`,
      `${request.customerName} sees it on their receipt and can accept it for 7 days. Nothing is charged now.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Send quote",
          onPress: () => {
            setProblem(null)
            issue.mutate({
              requestId: request.id,
              storeId: request.storeId,
              clientQuoteId,
              lines: lines.map((line) => ({
                offeringId: line.offeringId,
                quantity: line.quantity,
                unitPriceMinor: line.unitPriceMinor ?? 0,
              })),
              ...(feeMinor ? { feeMinor } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
              expiresInDays: 7,
            })
          },
        },
      ],
    )
  }
  return (
    <FinanceFormBody>
      <Text className="pt-2 text-base font-bold [-rn-line-height:22] text-foreground">
        {request.customerName} · {item.reference}
      </Text>
      <SectionHeader title="Price each" />
      {request.lines.map((line) => (
        <MoneyField
          key={line.offeringId}
          currencyCode={currency}
          helper={`× ${quantityText(String(line.requestedQuantity))}`}
          label={line.offering.catalogItem.name}
          onChangeValue={(value) =>
            setPrices((current) => ({ ...current, [line.offeringId]: value }))
          }
          testID={`website-request-price-${line.offeringId}`}
          value={prices[line.offeringId] ?? ""}
        />
      ))}
      <MoneyField
        currencyCode={currency}
        label="Collection or delivery fee"
        onChangeValue={setFee}
        value={fee}
      />
      <FormField
        label="Note for the customer (optional)"
        maxLength={500}
        multiline
        onChangeText={setNote}
        value={note}
      />
      <FactCard
        facts={[
          {
            label: "Quote total",
            value: ready ? money(total, currency) : "—",
            numeric: true,
            strong: true,
          },
        ]}
      />
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      <ActionButton
        disabled={!ready || issue.isPending}
        icon="ReceiptText"
        isLoading={issue.isPending}
        loadingLabel="Sending…"
        testID="website-request-quote-submit"
        onPress={submit}
      >
        {ready ? `Send quote · ${money(total, currency)}` : "Send quote"}
      </ActionButton>
    </FinanceFormBody>
  )
}
