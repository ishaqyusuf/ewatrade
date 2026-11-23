import { ActionButton } from "@/components/mobile/action-button"
import { CheckoutMoneyAccountField } from "@/components/mobile/create-sale/checkout-money-account"
import {
  type OrderPaymentMethod,
  OrderPaymentSheet,
} from "@/components/mobile/order-detail/order-action-sheets"
import { StatusBanner } from "@/components/mobile/status-banner"
import { useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { useAttachmentEntitlement } from "@/hooks/use-attachment-entitlement"
import { useDebounce } from "@/hooks/use-debounce"
import { useOrderPaymentAccount } from "@/hooks/use-order-payment-account"
import { canRecordOrderPayment } from "@/lib/order-action-eligibility"
import {
  readOrderAttachmentFile,
  uploadOrderAttachment,
  uploadOrderAttachmentDirect,
} from "@/lib/order-attachment-upload"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import type {
  RouterInputs,
  RouterOutputs,
} from "@ewatrade/api/trpc/routers/_app"
import {
  formatMinorMoney,
  majorToMinor,
  minorToMajorInput,
} from "@ewatrade/utils"
import { ORDER_PAYMENT_METHOD_LABELS } from "@ewatrade/utils/finance-payment-methods"
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useRef, useState } from "react"
import { ActivityIndicator, View } from "react-native"
import {
  SharedDestinationLayout,
  type SharedDestinationProps,
  SharedTargetPicker,
  SharedTargetRow,
  useSharedWrite,
} from "./shared-document-destination"
import { SharedFileLabel } from "./shared-document-ui"

type Order = RouterOutputs["orders"]["get"]
type PaymentInput = RouterInputs["orders"]["recordPayment"]

export function SharedOrderDestination(props: SharedDestinationProps) {
  const { document, storeId, onBack } = props
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const [value, setValue] = useState("")
  const [orderId, setOrderId] = useState<string | null>(null)
  const query = useDebounce(value.trim(), 200)
  const orders = useInfiniteQuery(
    trpc.orders.listPage.infiniteQueryOptions(
      { storeId, limit: 20, query },
      {
        enabled: !offline && !orderId,
        retry: false,
        getNextPageParam: (page) => page.nextCursor,
      },
    ),
  )
  const order = useQuery(
    trpc.orders.get.queryOptions(
      { orderId: orderId ?? "" },
      {
        enabled: !offline && Boolean(orderId),
        retry: false,
        refetchOnMount: "always",
      },
    ),
  )
  if (orderId) {
    if (
      order.data?.storeId === storeId &&
      order.isFetchedAfterMount &&
      !order.isError
    )
      return (
        <PaymentTarget
          key={orderId}
          {...props}
          order={order.data}
          onBack={() => setOrderId(null)}
        />
      )
    return (
      <SharedDestinationLayout
        title="Order payment receipt"
        document={document}
        onBack={() => setOrderId(null)}
      >
        {order.isPending && !offline ? (
          <ActivityIndicator accessibilityLabel="Loading order" />
        ) : (
          <StatusBanner
            message={
              offline
                ? "Reconnect to choose a payment."
                : "This order is unavailable in the active store."
            }
            actionLabel={offline ? undefined : "Try again"}
            onActionPress={() => void order.refetch()}
          />
        )}
      </SharedDestinationLayout>
    )
  }
  const items = offline
    ? []
    : (orders.data?.pages.flatMap((page) => page.items) ?? [])
  return (
    <SharedTargetPicker
      title="Choose an order"
      document={document}
      onBack={onBack}
      value={value}
      setValue={setValue}
      items={items.map((entry) => ({
        id: entry.id,
        title: entry.orderNumber ?? "Order",
        detail: entry.customerName ?? "Walk-in customer",
      }))}
      onSelect={setOrderId}
      empty={
        offline
          ? "Reconnect to choose an order."
          : "No matching orders in this store."
      }
      loading={!offline && orders.isPending}
      error={orders.error?.message}
      retry={() => void orders.refetch()}
      next={
        orders.hasNextPage && !orders.isFetchingNextPage && !offline
          ? () => void orders.fetchNextPage()
          : undefined
      }
    />
  )
}

function PaymentTarget({
  document,
  storeId,
  onBack,
  setBusy,
  onComplete,
  order,
}: SharedDestinationProps & { order: Order }) {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const client = useTRPCClient()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const access = useAttachmentEntitlement()
  const write = useSharedWrite(storeId, setBusy)
  const sheet = useModal()
  const [target, setTarget] = useState<string | null>(null)
  const [savedPayment, setSavedPayment] = useState<string | null>(null)
  const [frozen, setFrozen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [amount, setAmount] = useState(minorToMajorInput(order.balanceDueMinor))
  const [method, setMethod] = useState<OrderPaymentMethod>("bank_transfer")
  const [reference, setReference] = useState("")
  const submitted = useRef<PaymentInput | null>(null)
  const account = useOrderPaymentAccount({
    enabled: !offline && canRecordOrderPayment(order),
    owner: order.id,
    currencyCode: order.currencyCode,
    method,
    receivedMinor: majorToMinor(amount) ?? 0,
  })
  const payments = order.payments.filter(
    (row) => row.type === "PAYMENT" && row.method !== "CUSTOMER_CREDIT",
  )
  const selected = payments.find((row) => row.id === target)
  const canAttach = !offline && access.entitlement.status === "allowed"
  const format = (value: number) => formatMinorMoney(value, order.currencyCode)

  async function attach(paymentId: string, guard: () => void) {
    const bytes = await readOrderAttachmentFile(document.uri)
    guard()
    if (bytes.sizeBytes !== document.size)
      throw new Error("This file changed. Share it again.")
    const entry = await client.orders.activity.add.mutate({
      storeId,
      orderId: order.id,
      paymentId,
      clientActivityId: `share-receipt-${document.id}-${paymentId}`,
      body: "Order payment receipt",
      attachments: [
        {
          contentDigest: bytes.contentDigest,
          contentType: document.contentType,
          fileName: document.fileName,
          sizeBytes: bytes.sizeBytes,
        },
      ],
    })
    guard()
    const attachment = entry.attachments[0]
    if (!attachment)
      throw new Error(
        "The receipt upload expired. Share the file again to attach it to this payment.",
      )
    if (attachment.status !== "READY") {
      const route = await client.orders.activity.uploadTarget.mutate({
        attachmentId: attachment.id,
      })
      guard()
      if (route.mode === "direct") {
        const confirm = () =>
          client.orders.activity.confirmUpload.mutate({
            attachmentId: attachment.id,
          })
        try {
          await uploadOrderAttachmentDirect({
            pathname: route.pathname,
            clientToken: route.clientToken,
            contentType: route.contentType,
            buffer: bytes.buffer,
            onProgress: () => {},
          })
        } catch (failure) {
          guard()
          // A completed direct upload can lose its response. The existing
          // confirmation verifies the exact expected bytes before marking ready.
          try {
            await confirm()
          } catch {
            throw failure
          }
          guard()
          return finish()
        }
        guard()
        await confirm()
      } else {
        await uploadOrderAttachment({
          path: route.path,
          buffer: bytes.buffer,
          contentType: document.contentType,
        })
      }
    }
    guard()
    finish()
  }
  function finish() {
    void queryClient.invalidateQueries({ queryKey: trpc.orders.pathKey() })
    sheet.dismiss()
    onComplete()
  }

  function saveNew() {
    const amountMinor = majorToMinor(amount)
    if (
      !submitted.current &&
      (!amountMinor ||
        amountMinor <= 0 ||
        amountMinor > order.balanceDueMinor ||
        !account.ready)
    ) {
      setFormError(
        "Enter an amount within the balance due and choose the receiving account.",
      )
      return
    }
    if (!canAttach) return
    setFormError(null)
    void write.run(async (guard) => {
      if (!submitted.current) {
        if (!amountMinor) return
        submitted.current = {
          amountMinor,
          clientPaymentId: `share-payment-${document.id}-${order.id}`,
          orderId: order.id,
          storeId,
          method,
          moneyAccountId: account.chosen?.id,
          reference: reference.trim() || undefined,
        }
        setFrozen(true)
      }
      const result = await client.orders.recordPayment.mutate(submitted.current)
      guard()
      setSavedPayment(result.id)
      void queryClient.invalidateQueries({ queryKey: trpc.orders.pathKey() })
      sheet.dismiss()
      await attach(result.id, guard)
    })
  }

  const receiptStatus = !canAttach
    ? offline
      ? "Reconnect to save the receipt."
      : access.entitlement.status === "locked"
        ? "Receipt attachments are available on paid plans."
        : "Checking access to private attachments…"
    : null
  return (
    <SharedDestinationLayout
      title="Order payment receipt"
      document={document}
      onBack={onBack}
      busy={write.busy}
    >
      <Text accessibilityRole="header" className="text-lg font-extrabold">
        {order.orderNumber ?? "Order"}
      </Text>
      {receiptStatus ? <StatusBanner message={receiptStatus} /> : null}
      {write.error ? (
        <StatusBanner tone="destructive" message={write.error} />
      ) : null}
      {savedPayment ? (
        <>
          <StatusBanner
            message={
              write.busy
                ? "Payment recorded. Saving receipt…"
                : "Payment recorded. Finish attaching the receipt to this payment."
            }
          />
          <ActionButton
            disabled={!canAttach}
            isLoading={write.busy}
            onPress={() =>
              void write.run((guard) => attach(savedPayment, guard))
            }
          >
            Retry receipt attachment
          </ActionButton>
        </>
      ) : selected ? (
        <>
          <Text className="text-sm text-muted-foreground">
            Attach to payment · {format(selected.amountMinor)}
          </Text>
          <ActionButton
            disabled={!canAttach}
            isLoading={write.busy}
            onPress={() =>
              void write.run((guard) => attach(selected.id, guard))
            }
          >
            Attach receipt
          </ActionButton>
          <ActionButton
            variant="outline"
            disabled={write.busy}
            onPress={() => setTarget(null)}
          >
            Choose another payment
          </ActionButton>
        </>
      ) : (
        <>
          {!frozen && payments.length > 0 ? (
            <Text className="font-bold">Existing payments</Text>
          ) : null}
          {!frozen
            ? payments.map((payment) => (
                <SharedTargetRow
                  key={payment.id}
                  title={format(payment.amountMinor)}
                  detail={[
                    new Date(payment.recordedAt).toLocaleDateString(),
                    payment.reference,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  disabled={!canAttach || write.busy}
                  onPress={() => setTarget(payment.id)}
                />
              ))
            : null}
          {canRecordOrderPayment(order) || frozen ? (
            <ActionButton
              variant={payments.length ? "outline" : undefined}
              disabled={!canAttach || write.busy}
              onPress={() => sheet.present()}
            >
              {frozen ? "Retry payment" : "Record new payment"}
            </ActionButton>
          ) : null}
          {!payments.length && !canRecordOrderPayment(order) && !frozen ? (
            <StatusBanner message="This order has no eligible payment." />
          ) : null}
        </>
      )}
      <OrderPaymentSheet
        ref={sheet.ref}
        amountPaid={amount}
        balanceMinor={frozen ? undefined : order.balanceDueMinor}
        balanceLabel={format(order.balanceDueMinor)}
        currencyCode={order.currencyCode}
        error={formError ?? write.error}
        isLoading={write.busy}
        isOffline={!canAttach}
        onAmountPaidChange={(value) => {
          if (!frozen) setAmount(value)
        }}
        onCancel={sheet.dismiss}
        onConfirm={saveNew}
        onPaymentMethodChange={(value) => {
          if (!frozen) setMethod(value)
        }}
        onReferenceChange={(value) => {
          if (!frozen) setReference(value)
        }}
        paymentMethod={method}
        reference={reference}
        attachment={
          <View className="gap-2">
            <SharedFileLabel document={document} />
            {frozen ? (
              <Text className="text-xs text-muted-foreground">
                Retrying uses the same payment details.
              </Text>
            ) : null}
          </View>
        }
        accountField={
          <CheckoutMoneyAccountField
            accounts={account.list}
            disabled={write.busy || frozen}
            method={method}
            methodLabel={ORDER_PAYMENT_METHOD_LABELS[method]}
            onChoose={account.choose}
            onRetry={account.retry}
            receivedLabel={format(majorToMinor(amount) ?? 0)}
            state={account.state}
          />
        }
      />
    </SharedDestinationLayout>
  )
}
