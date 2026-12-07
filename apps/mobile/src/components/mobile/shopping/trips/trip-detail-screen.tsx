import { ActionButton } from "@/components/mobile/action-button"
import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { HeroCard } from "@/components/mobile/green-till/hero-card"
import { SectionHeader, StatusPill } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Image } from "expo-image"
import { useRouter } from "expo-router"
import { Fragment, useEffect, useState } from "react"
import { Modal as NativeModal, ScrollView } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { shoppingReceiptHref } from "../receipt/finish-shopping-sheet"
import { formatShoppingMoney } from "../receipt/receipt-math"
import { ShoppingThumb } from "../receipt/receipt-parts"
import { shoppingPhotoSource } from "../receipt/receipt-photo-upload"
import { ShoppingExportSheet } from "./shopping-export-sheet"
import {
  describeTripEvent,
  formatTripWhen,
  tripStatusPill,
} from "./trip-presentation"

type Detail = RouterOutputs["shopping"]["trips"]["detail"]
type Line = Detail["lines"][number]

const SOURCE_PILL: Record<
  string,
  { label: string; tone: "info" | "muted" | "ok" | "warn" }
> = {
  RECEIPT: { label: "Receipt", tone: "ok" },
  SHELF: { label: "Shelf", tone: "info" },
  KNOWN: { label: "Remembered", tone: "muted" },
  MISSING: { label: "Price not listed", tone: "warn" },
}

/**
 * Workshop shopping-trip 01 owner "Trip": hero with the trip's total and
 * status, a banner for a missing receipt or a difference, the receipt photo,
 * every line with its photo, price and where the price came from, the
 * history, and Reopen / Export CSV.
 */
export function TripDetailScreen({ tripId }: { tripId: string }) {
  const trpc = useTRPC()
  const router = useRouter()
  const colors = useColors()
  const queryClient = useQueryClient()
  const [exportOpen, setExportOpen] = useState(false)
  const [reopenOpen, setReopenOpen] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const access = useQuery(trpc.shopping.access.queryOptions())
  const detail = useQuery(trpc.shopping.trips.detail.queryOptions({ tripId }))
  const canManage = access.data?.canManage === true
  const trip = detail.data?.trip
  const currency = trip?.currencyCode ?? "NGN"
  const lines = (detail.data?.lines ?? []).filter((line) => !line.removedAt)
  const summary = detail.data?.summary
  const close = () =>
    router.canGoBack()
      ? router.back()
      : router.replace("/shopping/trips" as never)

  const reopen = useMutation(
    trpc.shopping.trips.reopen.mutationOptions({
      onSuccess: () => {
        setReopenOpen(false)
        void queryClient.invalidateQueries({
          queryKey: trpc.shopping.trips.pathKey(),
        })
      },
    }),
  )

  const pill = trip ? tripStatusPill(trip, currency) : null
  const awaiting = trip?.status === "AWAITING_RECEIPT"
  const open = trip?.status === "OPEN"
  const reconciled = trip?.status === "RECONCILED"
  const difference = trip?.differenceMinor ?? 0
  const history = (detail.data?.events ?? [])
    .map((event) => ({
      id: event.id,
      at: event.createdAt,
      text: describeTripEvent(event, currency),
    }))
    .filter((event) => event.text !== null)
    .reverse()

  return (
    <MobileWorkflowChrome
      backLabel="Back to trips"
      closeLabel="Close trip"
      hideHeader={false}
      keyboardBottomOffset={0}
      onBack={close}
      onClose={close}
      title="Trip"
      trailing={
        canManage && trip ? (
          <View className="rounded-full bg-card shadow-sm">
            <Pressable
              accessibilityLabel="Export CSV"
              accessibilityRole="button"
              className="size-11 items-center justify-center rounded-full"
              haptic
              onPress={() => setExportOpen(true)}
            >
              <Icon
                className="size-[18px]"
                color={colors.foreground}
                name="Download"
              />
            </Pressable>
          </View>
        ) : undefined
      }
    >
      <ScrollView contentContainerClassName="px-4 pb-44 pt-1">
        {detail.isPending ? (
          <View className="gap-3">
            <Skeleton className="h-48 rounded-[26px]" />
            <Skeleton className="h-40 rounded-[20px]" />
          </View>
        ) : detail.isError || !trip || !summary ? (
          <StatusBanner
            actionLabel="Try again"
            message={detail.error?.message ?? "Trip not found."}
            onActionPress={() => void detail.refetch()}
            title="The trip could not load"
            tone="warning"
          />
        ) : (
          <>
            <HeroCard
              amount={formatShoppingMoney(
                reconciled
                  ? (trip.receiptTotalMinor ?? 0)
                  : summary.pricedTotalMinor,
                currency,
              )}
              label={trip.mall.name}
              pill={
                pill
                  ? {
                      label: reconciled ? "Saved" : pill.label,
                      tone: reconciled ? "synced" : "draft",
                    }
                  : undefined
              }
              stats={
                reconciled
                  ? [
                      { label: "Items", value: String(summary.itemCount) },
                      {
                        label: "Cart",
                        value: formatShoppingMoney(
                          trip.cartTotalMinor ?? summary.pricedTotalMinor,
                          currency,
                        ),
                      },
                      {
                        label: "Difference",
                        value:
                          difference === 0
                            ? "None"
                            : `${difference > 0 ? "+" : "−"}${formatShoppingMoney(Math.abs(difference), currency)}`,
                        accent: difference !== 0,
                      },
                    ]
                  : [
                      { label: "Items", value: String(summary.itemCount) },
                      {
                        label: "No price",
                        value: String(summary.missingPriceLineCount),
                      },
                      {
                        label: "Started",
                        value: new Date(trip.startedAt).toLocaleTimeString(
                          "en-GB",
                          { hour: "numeric", minute: "2-digit", hour12: true },
                        ),
                      },
                    ]
              }
              sub={`${trip.shopper.name} · ${formatTripWhen(trip.reconciledAt ?? trip.finishedAt ?? trip.startedAt)}`}
            />

            {awaiting || open ? (
              <StatusBanner
                className="mt-4"
                icon="Clock"
                message={
                  open
                    ? `${trip.shopper.name} is still shopping.`
                    : trip.reopenedAt
                      ? "Reopened. The receipt can be entered again; the old totals stay in the history."
                      : `${trip.shopper.name} finished shopping but hasn’t entered the receipt yet.`
                }
                title={open ? "Shopping now" : "Waiting for the receipt"}
                tone="muted"
              />
            ) : reconciled && difference !== 0 ? (
              <StatusBanner
                className="mt-4"
                icon="TriangleAlert"
                message={`Cart came to ${formatShoppingMoney(trip.cartTotalMinor ?? 0, currency)}; the receipt says ${formatShoppingMoney(trip.receiptTotalMinor ?? 0, currency)}.`}
                title={`Saved with a ${formatShoppingMoney(Math.abs(difference), currency)} difference`}
                tone="warning"
              />
            ) : null}

            {trip.receiptPhotoId ? (
              <>
                <SectionHeader title="Receipt" />
                <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
                  <Pressable
                    accessibilityLabel="Open the receipt photo"
                    accessibilityRole="button"
                    className="flex-row items-center gap-3 px-3.5 py-3"
                    haptic
                    onPress={() => setPhotoOpen(true)}
                    testID="shopping-trip-receipt-photo"
                  >
                    <ShoppingThumb
                      icon="Receipt"
                      label="Receipt photo"
                      photoId={trip.receiptPhotoId}
                    />
                    <View className="min-w-0 flex-1">
                      <Text className="text-base font-bold text-foreground">
                        Receipt photo
                      </Text>
                      <Text className="text-xs text-muted-foreground">
                        {trip.reconciledAt
                          ? formatTripWhen(trip.reconciledAt)
                          : "Saved with the trip"}
                      </Text>
                    </View>
                    <Icon
                      className="size-[16px]"
                      color={colors.mutedForeground}
                      name="ChevronRight"
                    />
                  </Pressable>
                </View>
              </>
            ) : null}

            <SectionHeader title={`Items (${lines.length})`} />
            {lines.length ? (
              <View className="rounded-[20px] bg-card shadow-sm">
                {lines.map((line, index) => (
                  <Fragment key={line.id}>
                    {index ? <View className="mx-3.5 h-px bg-border" /> : null}
                    <DetailLine currency={currency} line={line} />
                  </Fragment>
                ))}
              </View>
            ) : (
              <Text className="text-base text-muted-foreground">
                Nothing was added to this cart.
              </Text>
            )}

            {history.length ? (
              <>
                <SectionHeader title="History" />
                <View className="rounded-[20px] bg-card px-3.5 py-1 shadow-sm">
                  {history.map((event, index) => (
                    <View
                      className={
                        index
                          ? "gap-0.5 border-t border-border py-3"
                          : "gap-0.5 py-3"
                      }
                      key={event.id}
                    >
                      <View className="flex-row items-baseline justify-between gap-3">
                        <Text className="min-w-0 flex-1 text-sm font-bold text-foreground">
                          {event.text?.title}
                        </Text>
                        <Text className="text-xs text-muted-foreground">
                          {formatTripWhen(event.at)}
                        </Text>
                      </View>
                      {event.text?.sub ? (
                        <Text className="text-xs [-rn-line-height:18] text-muted-foreground">
                          {event.text.sub}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      {trip && canManage && (reconciled || awaiting) ? (
        <BottomSearchFooter
          accessibilityLabel="Trip actions"
          onChangeText={() => undefined}
          placeholder=""
          searchVisible={false}
          totalCount={0}
          value=""
        >
          <View className="flex-row gap-2">
            <View className="flex-1">
              {reconciled ? (
                <ActionButton
                  icon="RotateCw"
                  onPress={() => setReopenOpen(true)}
                  testID="shopping-trip-reopen"
                  variant="outline"
                >
                  Reopen trip
                </ActionButton>
              ) : (
                <ActionButton
                  icon="Receipt"
                  onPress={() =>
                    router.push(shoppingReceiptHref(trip.id, false) as never)
                  }
                  testID="shopping-trip-enter-receipt"
                  variant="outline"
                >
                  Enter receipt
                </ActionButton>
              )}
            </View>
            <View className="flex-1">
              <ActionButton
                icon="Download"
                onPress={() => setExportOpen(true)}
                tone="soft"
              >
                Export CSV
              </ActionButton>
            </View>
          </View>
        </BottomSearchFooter>
      ) : null}

      {canManage && trip ? (
        <ShoppingExportSheet
          mall={trip.mall}
          onClose={() => setExportOpen(false)}
          open={exportOpen}
        />
      ) : null}
      {trip ? (
        <ReopenSheet
          error={reopen.error?.message}
          onClose={() => {
            setReopenOpen(false)
            reopen.reset()
          }}
          onConfirm={() => reopen.mutate({ tripId: trip.id })}
          open={reopenOpen}
          pending={reopen.isPending}
          shopperName={trip.shopper.name}
        />
      ) : null}
      {trip?.receiptPhotoId ? (
        <ReceiptPhotoViewer
          onClose={() => setPhotoOpen(false)}
          open={photoOpen}
          photoId={trip.receiptPhotoId}
        />
      ) : null}
    </MobileWorkflowChrome>
  )
}

function DetailLine({ line, currency }: { line: Line; currency: string }) {
  const name = line.product.name?.trim() || "Unnamed item"
  const source =
    SOURCE_PILL[line.unitPriceMinor === null ? "MISSING" : line.priceSource]
  return (
    <View className="flex-row items-center gap-3 px-3.5 py-3">
      <ShoppingThumb label={name} photoId={line.product.photoId} />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-foreground" numberOfLines={2}>
          {name}
        </Text>
        <Text className="text-xs font-semibold tabular-nums text-muted-foreground">
          {`${line.quantity} × ${line.unitPriceMinor === null ? "—" : formatShoppingMoney(line.unitPriceMinor, currency)}`}
        </Text>
        {source ? (
          <View className="flex-row">
            <StatusPill label={source.label} tone={source.tone} />
          </View>
        ) : null}
      </View>
      <Text
        className={
          line.unitPriceMinor === null
            ? "text-base font-bold tabular-nums text-muted-foreground"
            : "text-base font-bold tabular-nums text-foreground"
        }
      >
        {line.unitPriceMinor === null
          ? "—"
          : formatShoppingMoney(line.unitPriceMinor * line.quantity, currency)}
      </Text>
    </View>
  )
}

function ReopenSheet({
  open,
  onClose,
  onConfirm,
  pending,
  error,
  shopperName,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  pending: boolean
  error?: string
  shopperName: string
}) {
  const modal = useModal()
  useEffect(() => {
    if (open) modal.present()
    else modal.dismiss()
  }, [open, modal.present, modal.dismiss])
  return (
    <Modal
      enableDynamicSizing
      onDismiss={onClose}
      ref={modal.ref}
      title="Reopen this trip?"
    >
      <BottomSheetView
        style={{ gap: 12, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        <Text className="text-base [-rn-line-height:22] text-muted-foreground">
          {`${shopperName} or you can enter the receipt prices, quantities and total again. Every change is recorded on the trip.`}
        </Text>
        {error ? (
          <StatusBanner message={error} title="Not reopened" tone="warning" />
        ) : null}
        <View className="gap-2">
          <ActionButton
            icon="RotateCw"
            isLoading={pending}
            loadingLabel="Reopening"
            onPress={onConfirm}
            testID="shopping-trip-reopen-confirm"
            tone="gold"
          >
            Reopen trip
          </ActionButton>
          <ActionButton disabled={pending} onPress={onClose} variant="ghost">
            Cancel
          </ActionButton>
        </View>
      </BottomSheetView>
    </Modal>
  )
}

function ReceiptPhotoViewer({
  open,
  onClose,
  photoId,
}: {
  open: boolean
  onClose: () => void
  photoId: string
}) {
  const insets = useSafeAreaInsets()
  const source = shoppingPhotoSource(photoId, "full")
  return (
    <NativeModal
      animationType="fade"
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      statusBarTranslucent
      visible={open}
    >
      <View className="flex-1 bg-black">
        {source ? (
          <Image contentFit="contain" source={source} style={{ flex: 1 }} />
        ) : null}
        <View style={{ left: 16, position: "absolute", top: insets.top + 8 }}>
          <View className="overflow-hidden rounded-full bg-black/60">
            <Pressable
              accessibilityLabel="Close the receipt photo"
              accessibilityRole="button"
              className="size-11 items-center justify-center rounded-full"
              haptic
              onPress={onClose}
            >
              <Icon className="size-[18px]" color="#fff" name="X" />
            </Pressable>
          </View>
        </View>
      </View>
    </NativeModal>
  )
}
