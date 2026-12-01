import { ActionButton } from "@/components/mobile/action-button"
import {
  ClassicOrderDetailContent,
  ClassicOrderDetailPrimaryAction,
  CommercialOrderOverviewHeader,
} from "@/components/mobile/appearances/classic/order-detail-content"
import {
  orderAssistantDraft,
  useAskAssistant,
} from "@/components/mobile/assistant/use-ask-assistant"
import { buildCommercialOrderActivity } from "@/components/mobile/commerce/commercial-order-overview-model"
import { CheckoutMoneyAccountField } from "@/components/mobile/create-sale/checkout-money-account"
import type { MessageFollowUpTarget } from "@/components/mobile/customer-messages/use-order-message"
import {
  OrderWhatsAppButton,
  WhatsAppFollowUp,
} from "@/components/mobile/customer-messages/whatsapp-action"
import { EmptyState } from "@/components/mobile/empty-state"
import { QaQuickFillButton } from "@/components/mobile/qa-quick-fill-button"
import { QueryRefreshControl } from "@/components/mobile/query-refresh-control"
import { OrderReturnablesCard } from "@/components/mobile/returnables/returnables-cards"
import { MobileScreen } from "@/components/mobile/screen"
import { useModal } from "@/components/ui/modal"
import { MotionView } from "@/components/ui/motion"
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useOrderPaymentAccount } from "@/hooks/use-order-payment-account"
import {
  canRecordOrderPayment,
  isClosedOrder,
} from "@/lib/order-action-eligibility"
import { getOrderFulfilmentConfirmation } from "@/lib/order-action-sheet-model"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import {
  formatMinorMoney,
  majorToMinor,
  minorToMajorInput,
} from "@ewatrade/utils"
import { ORDER_PAYMENT_METHOD_LABELS } from "@ewatrade/utils/finance-payment-methods"
import { createQaPaymentFixture } from "@ewatrade/utils/qa-quick-fill"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useEffect, useMemo, useRef, useState } from "react"
import { Linking } from "react-native"
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native"
import {
  OrderFulfilmentConfirmationSheet,
  type OrderPaymentMethod,
  OrderPaymentSheet,
} from "./order-action-sheets"
import { orderApprovalBanners } from "./order-change-approval-model"
import { OrderChangeSheetModal } from "./order-change-sheet"
import { timelineActivity } from "./order-timeline-model"
import { useOrderChanges } from "./use-order-changes"

import { ClassicOrderDetailScreen } from "@/components/mobile/appearances/classic/order-detail-screen"

export function OrderDetailScreen({
  orderId,
  initialAction,
}: {
  orderId: string
  /** From a link such as a cancelled job's Refund: open the Change sheet once. */
  initialAction?: "refund"
}) {
  const router = useRouter()
  const { profile } = useAuthContext()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const paymentModal = useModal()
  const fulfilLineModal = useModal()
  const fulfilAllModal = useModal()
  const isOffline = useOperationalModeStore((state) => state.isOfflineMode)
  const [amountPaid, setAmountPaid] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<OrderPaymentMethod>("cash")
  const [paymentReference, setPaymentReference] = useState("")
  const [mastheadHeight, setMastheadHeight] = useState(116)
  const [mastheadVisible, setMastheadVisible] = useState(true)
  const [selectedFulfilmentLineId, setSelectedFulfilmentLineId] = useState<
    string | null
  >(null)
  const paymentQuickFillSnapshot = useRef<{
    amountPaid: string
    method: OrderPaymentMethod
    reference: string
  } | null>(null)
  const [canUndoPaymentQuickFill, setCanUndoPaymentQuickFill] = useState(false)
  const orderQuery = useQuery(
    trpc.orders.get.queryOptions(
      { orderId },
      { enabled: !isOffline, retry: false },
    ),
  )
  const cachedOrders = useQuery(
    trpc.orders.list.queryOptions(
      { limit: 100 },
      { enabled: false, retry: false },
    ),
  )
  const timelineQuery = useQuery(
    trpc.orders.timeline.queryOptions(
      { orderId },
      { enabled: !isOffline, retry: false },
    ),
  )
  const assistant = useAskAssistant()
  const order =
    orderQuery.data ??
    cachedOrders.data?.find((candidate) => candidate.id === orderId) ??
    null
  const [followUp, setFollowUp] = useState<MessageFollowUpTarget | null>(null)
  const paymentAccount = useOrderPaymentAccount({
    enabled: !isOffline && Boolean(order && canRecordOrderPayment(order)),
    owner: orderId,
    currencyCode: order?.currencyCode ?? "",
    method: paymentMethod,
    receivedMinor: Math.max(0, majorToMinor(amountPaid) ?? 0),
  })
  const changes = useOrderChanges({
    isOffline,
    onChanged: refreshOrderQueries,
    onNotice: (message) => {
      setError(null)
      setNotice(message)
    },
    onRecorded: (record) =>
      setFollowUp({
        ...record,
        done:
          record.eventKey === "order.cancelled"
            ? "Order cancelled."
            : "Refund recorded.",
      }),
    order,
  })
  const openedFromLink = useRef(false)
  useEffect(() => {
    if (openedFromLink.current || initialAction !== "refund") return
    if (!orderQuery.data) return
    openedFromLink.current = true
    changes.open("menu")
  }, [changes, initialAction, orderQuery.data])
  // A change seen to complete the Order offers its message, from the
  // refreshed server status rather than a guess.
  const status = orderQuery.data?.status
  const lastStatus = useRef(status)
  useEffect(() => {
    if (
      status === "COMPLETED" &&
      lastStatus.current &&
      lastStatus.current !== "COMPLETED"
    )
      setFollowUp({ eventKey: "order.completed", done: "Order completed." })
    lastStatus.current = status
  }, [status])
  // Fade the overview in only when it replaces the loading state; a cached
  // Order rides the native push without an extra fade.
  const [orderReadyOnOpen] = useState(() => Boolean(order))

  async function refreshOrderQueries() {
    await Promise.all([
      queryClient.invalidateQueries(trpc.orders.get.queryFilter()),
      queryClient.invalidateQueries(trpc.orders.timeline.queryFilter()),
      // WhatsApp previews quote balances and statuses: never reuse a stale one.
      queryClient.invalidateQueries(trpc.customerMessages.preview.pathFilter()),
      queryClient.invalidateQueries(trpc.orders.changeOptions.queryFilter()),
      queryClient.invalidateQueries(trpc.orders.list.queryFilter()),
      queryClient.invalidateQueries(trpc.orders.listPage.pathFilter()),
      queryClient.invalidateQueries(trpc.orders.listRows.pathFilter()),
      queryClient.invalidateQueries(trpc.orders.customerCount.queryFilter()),
      queryClient.invalidateQueries(trpc.catalog.listItems.queryFilter()),
      queryClient.invalidateQueries(trpc.catalog.listItemsPage.pathFilter()),
      queryClient.invalidateQueries(trpc.inventory.balanceReport.queryFilter()),
    ])
  }

  const paymentMutation = useMutation(
    trpc.orders.recordPayment.mutationOptions({
      onError: (failure) => {
        setNotice(null)
        setError(failure.message)
      },
      onSuccess: async (result) => {
        setAmountPaid("")
        setError(null)
        setNotice("Payment recorded.")
        setFollowUp({
          eventKey: "payment.recorded",
          sourceId: result.id,
          done: "Payment recorded.",
        })
        setPaymentReference("")
        paymentQuickFillSnapshot.current = null
        setCanUndoPaymentQuickFill(false)
        paymentModal.dismiss()
        await refreshOrderQueries()
      },
    }),
  )
  const fulfilmentMutation = useMutation(
    trpc.orders.fulfillProductLine.mutationOptions({
      onError: (failure) => {
        setNotice(null)
        setError(failure.message)
      },
      onSuccess: async () => {
        setError(null)
        setNotice("Item fulfilment recorded.")
        fulfilLineModal.dismiss()
        setSelectedFulfilmentLineId(null)
        await refreshOrderQueries()
      },
    }),
  )
  const fulfilAllMutation = useMutation(
    trpc.orders.fulfillProducts.mutationOptions({
      onError: (failure) => {
        setNotice(null)
        setError(failure.message)
      },
      onSuccess: async (result) => {
        setError(null)
        setNotice(
          result.fulfilledLineCount === 1
            ? "1 line fulfilled."
            : `${result.fulfilledLineCount} lines fulfilled.`,
        )
        fulfilAllModal.dismiss()
        await refreshOrderQueries()
      },
    }),
  )

  // Server history when online; the device builds a shorter one offline.
  const activity = useMemo(
    () =>
      timelineQuery.data && !isOffline
        ? timelineActivity(timelineQuery.data, order?.paymentStatus === "PAID")
        : order
          ? buildCommercialOrderActivity(order)
          : [],
    [order, timelineQuery.data, isOffline],
  )
  const fulfilLinePresentation = useMemo(
    () =>
      order && selectedFulfilmentLineId
        ? getOrderFulfilmentConfirmation(order, {
            kind: "line",
            orderLineId: selectedFulfilmentLineId,
          })
        : null,
    [order, selectedFulfilmentLineId],
  )
  const fulfilAllPresentation = useMemo(
    () =>
      order ? getOrderFulfilmentConfirmation(order, { kind: "all" }) : null,
    [order],
  )

  function goBack() {
    if (router.canGoBack()) router.back()
    else router.replace("/dashboard")
  }

  function openCustomer() {
    if (!order) return
    router.push({
      params: { customerOrderId: order.id },
      pathname: "/customer-book-modal",
    } as never)
  }

  function openPaymentForm() {
    if (
      !order ||
      isOffline ||
      paymentMutation.isPending ||
      !canRecordOrderPayment(order)
    )
      return
    setAmountPaid(minorToMajorInput(order.balanceDueMinor))
    setPaymentMethod("cash")
    setPaymentReference("")
    paymentQuickFillSnapshot.current = null
    setCanUndoPaymentQuickFill(false)
    setError(null)
    paymentModal.present()
  }

  function recordPayment() {
    if (
      !order ||
      isOffline ||
      paymentMutation.isPending ||
      !canRecordOrderPayment(order)
    )
      return
    const amountMinor = majorToMinor(amountPaid)
    if (amountMinor === null || amountMinor <= 0) {
      setError("Enter a valid payment amount.")
      return
    }
    if (amountMinor > order.balanceDueMinor) {
      setError("Payment cannot exceed the balance due.")
      return
    }
    if (!paymentAccount.ready) {
      setError("Choose the account that received the payment.")
      return
    }
    paymentMutation.mutate({
      amountMinor,
      clientPaymentId: `payment-${Crypto.randomUUID()}`,
      method: paymentMethod,
      moneyAccountId: paymentAccount.chosen?.id,
      orderId: order.id,
      reference: paymentReference.trim() || undefined,
    })
  }

  function cancelPayment() {
    setError(null)
    paymentQuickFillSnapshot.current = null
    setCanUndoPaymentQuickFill(false)
    setTimeout(paymentModal.dismiss, 120)
  }

  function openFulfilProductLine(orderLineId: string) {
    if (
      !order ||
      isClosedOrder(order.status) ||
      isOffline ||
      fulfilmentMutation.isPending ||
      fulfilAllMutation.isPending
    )
      return
    if (!getOrderFulfilmentConfirmation(order, { kind: "line", orderLineId }))
      return
    setError(null)
    setSelectedFulfilmentLineId(orderLineId)
    fulfilLineModal.present()
  }

  function confirmFulfilProductLine() {
    if (
      !selectedFulfilmentLineId ||
      !order ||
      isClosedOrder(order.status) ||
      isOffline ||
      fulfilmentMutation.isPending ||
      fulfilAllMutation.isPending
    )
      return
    fulfilmentMutation.mutate({
      clientOperationId: `fulfilment-${Crypto.randomUUID()}`,
      orderLineId: selectedFulfilmentLineId,
      schemaVersion: 1,
    })
  }

  function openFulfilAllProducts() {
    if (
      !order ||
      isClosedOrder(order.status) ||
      isOffline ||
      fulfilmentMutation.isPending ||
      fulfilAllMutation.isPending
    )
      return
    if (!getOrderFulfilmentConfirmation(order, { kind: "all" })) return
    setError(null)
    fulfilAllModal.present()
  }

  function confirmFulfilAllProducts() {
    if (
      !order ||
      isClosedOrder(order.status) ||
      isOffline ||
      fulfilmentMutation.isPending ||
      fulfilAllMutation.isPending
    )
      return
    fulfilAllMutation.mutate({
      clientOperationId: `fulfilment-all-${Crypto.randomUUID()}`,
      orderId: order.id,
      schemaVersion: 1,
    })
  }

  if (!order) {
    return (
      <MobileScreen
        contentClassName="gap-6 pb-12"
        refreshControl={<QueryRefreshControl />}
        scroll
      >
        <CommercialOrderOverviewHeader onBack={goBack} title="Order overview" />
        <View className="flex-1 items-center justify-center py-16">
          {orderQuery.isPending && !isOffline ? (
            <View className="w-full">
              <SkeletonGroup accessibilityLabel="Loading order">
                <View className="gap-4">
                  <Skeleton height={240} radius={26} />
                  <Skeleton height={88} radius={20} />
                  <Skeleton height={160} radius={20} />
                </View>
              </SkeletonGroup>
            </View>
          ) : (
            <EmptyState
              icon="ReceiptText"
              message={
                isOffline
                  ? "This Order is not available in the current device cache. Reconnect to load it."
                  : (orderQuery.error?.message ?? "Commercial Order not found.")
              }
              title={
                isOffline ? "Order unavailable offline" : "Order not found"
              }
            />
          )}
        </View>
        {orderQuery.isPending && !isOffline ? null : (
          <ActionButton onPress={goBack} variant="outline">
            Back to orders
          </ActionButton>
        )}
      </MobileScreen>
    )
  }

  const hasBalanceDue = canRecordOrderPayment(order)

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const nextVisible = event.nativeEvent.contentOffset.y < mastheadHeight - 8
    setMastheadVisible((current) =>
      current === nextVisible ? current : nextVisible,
    )
  }

  return (
    <MotionView animate={!orderReadyOnOpen} fill>
      <ClassicOrderDetailScreen
        hasBalanceDue={hasBalanceDue}
        mastheadVisible={mastheadVisible}
        onScroll={handleScroll}
      >
        <ClassicOrderDetailContent
          activity={activity}
          approvalBanners={orderApprovalBanners(changes.options)}
          onApprovalBanner={(banner) =>
            banner.target.view === "review"
              ? changes.openReview(banner.target.approvalId)
              : changes.openApproval(banner.target.kind)
          }
          onChange={() => changes.open("menu")}
          onPaymentLink={
            hasBalanceDue && order.currencyCode === "NGN"
              ? () =>
                  router.push({
                    pathname: "/payment-link/[orderId]",
                    params: { orderId: order.id },
                  } as never)
              : undefined
          }
          assistant={
            assistant.enabled
              ? {
                  disabled: !assistant.canOpen,
                  onPress: () =>
                    assistant.ask(orderAssistantDraft(order.orderNumber)),
                }
              : undefined
          }
          businessName={profile?.businessName ?? "Business"}
          error={error}
          fulfillingOrderLineId={
            fulfilmentMutation.isPending
              ? fulfilmentMutation.variables?.orderLineId
              : undefined
          }
          isFulfillingAll={fulfilAllMutation.isPending}
          isOffline={isOffline}
          notice={notice}
          onBack={goBack}
          onFulfillAll={openFulfilAllProducts}
          onFulfillLine={openFulfilProductLine}
          onMastheadHeightChange={setMastheadHeight}
          onOpenCustomer={openCustomer}
          cachedAt={
            isOffline &&
            (orderQuery.dataUpdatedAt || cachedOrders.dataUpdatedAt)
              ? new Date(
                  orderQuery.dataUpdatedAt || cachedOrders.dataUpdatedAt,
                ).toLocaleTimeString(undefined, {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : undefined
          }
          onReceipt={() =>
            router.push({
              pathname: "/order-receipts-modal",
              params: { orderIds: order.id },
            })
          }
          onCall={() => {
            const phone = order.customerPhone?.replace(/[^+0-9]/g, "")
            if (phone)
              void Linking.openURL(`tel:${phone}`).catch(() =>
                setError("Calling is unavailable on this device."),
              )
          }}
          onMessage={() => {
            const phone = order.customerPhone?.replace(/[^+0-9]/g, "")
            if (phone)
              void Linking.openURL(`sms:${phone}`).catch(() =>
                setError("Messaging is unavailable on this device."),
              )
          }}
          whatsApp={
            <OrderWhatsAppButton
              hasPhone={Boolean(order.customerPhone)}
              name={order.customerName || "customer"}
              target={{ orderId: order.id }}
            />
          }
          messageFollowUp={
            followUp ? (
              <WhatsAppFollowUp
                key={`${followUp.eventKey}:${followUp.sourceId ?? ""}`}
                done={followUp.done}
                hasPhone={Boolean(order.customerPhone)}
                target={{
                  orderId: order.id,
                  eventKey: followUp.eventKey,
                  sourceId: followUp.sourceId,
                }}
                onDismiss={() => setFollowUp(null)}
              />
            ) : null
          }
          order={order}
          returnables={
            <OrderReturnablesCard isOffline={isOffline} orderId={order.id} />
          }
        />
      </ClassicOrderDetailScreen>

      {hasBalanceDue ? (
        <ClassicOrderDetailPrimaryAction
          disabled={isOffline}
          onPress={openPaymentForm}
          order={order}
        />
      ) : null}

      <OrderPaymentSheet
        amountPaid={amountPaid}
        balanceMinor={order.balanceDueMinor}
        balanceLabel={formatMinorMoney(
          order.balanceDueMinor,
          order.currencyCode,
        )}
        currencyCode={order.currencyCode}
        error={error}
        isLoading={paymentMutation.isPending}
        isOffline={isOffline}
        onAmountPaidChange={setAmountPaid}
        onCancel={cancelPayment}
        onConfirm={recordPayment}
        onPaymentMethodChange={setPaymentMethod}
        onReferenceChange={setPaymentReference}
        paymentMethod={paymentMethod}
        connectedOrder={{
          orderId: order.id,
          storeId: order.storeId,
          onVerified: async (paymentId) => {
            cancelPayment()
            setNotice("Bank payment verified.")
            setFollowUp({
              eventKey: "payment.recorded",
              sourceId: paymentId,
              done: "Bank payment verified.",
            })
            await refreshOrderQueries()
          },
        }}
        accountField={
          <CheckoutMoneyAccountField
            accounts={paymentAccount.list}
            disabled={paymentMutation.isPending}
            method={paymentMethod}
            methodLabel={ORDER_PAYMENT_METHOD_LABELS[paymentMethod]}
            onChoose={paymentAccount.choose}
            onRetry={paymentAccount.retry}
            receivedLabel={formatMinorMoney(
              Math.max(0, majorToMinor(amountPaid) ?? 0),
              order.currencyCode,
            )}
            state={paymentAccount.state}
          />
        }
        quickFill={
          <QaQuickFillButton
            canUndo={canUndoPaymentQuickFill}
            formId="mobile.order.payment"
            isDirty={
              amountPaid !== minorToMajorInput(order.balanceDueMinor) ||
              paymentMethod !== "cash" ||
              Boolean(paymentReference.trim())
            }
            onFill={(context) => {
              const fixture = createQaPaymentFixture(
                context,
                order.balanceDueMinor,
              )
              paymentQuickFillSnapshot.current = {
                amountPaid,
                method: paymentMethod,
                reference: paymentReference,
              }
              setAmountPaid(minorToMajorInput(fixture.amountMinor))
              setPaymentMethod(fixture.method)
              setPaymentReference(fixture.reference)
              setCanUndoPaymentQuickFill(true)
              setError(null)
            }}
            onUndo={() => {
              const snapshot = paymentQuickFillSnapshot.current
              if (!snapshot) return
              setAmountPaid(snapshot.amountPaid)
              setPaymentMethod(snapshot.method)
              setPaymentReference(snapshot.reference)
              paymentQuickFillSnapshot.current = null
              setCanUndoPaymentQuickFill(false)
            }}
          />
        }
        reference={paymentReference}
        ref={paymentModal.ref}
      />

      <OrderChangeSheetModal
        changes={changes}
        isOffline={isOffline}
        onRecordPayment={() => {
          changes.close()
          setTimeout(openPaymentForm, 450)
        }}
        order={order}
      />

      <OrderFulfilmentConfirmationSheet
        error={error}
        isLoading={fulfilmentMutation.isPending}
        onCancel={() => {
          setError(null)
          fulfilLineModal.dismiss()
          setSelectedFulfilmentLineId(null)
        }}
        onConfirm={confirmFulfilProductLine}
        presentation={fulfilLinePresentation}
        ref={fulfilLineModal.ref}
      />

      <OrderFulfilmentConfirmationSheet
        error={error}
        isLoading={fulfilAllMutation.isPending}
        onCancel={() => {
          setError(null)
          fulfilAllModal.dismiss()
        }}
        onConfirm={confirmFulfilAllProducts}
        presentation={fulfilAllPresentation}
        ref={fulfilAllModal.ref}
      />
    </MotionView>
  )
}
