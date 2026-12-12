import { ActionButton } from "@/components/mobile/action-button"
import { StatusPill } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { LAGOON } from "@/lib/brand-theme"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Image } from "expo-image"
import { useRouter } from "expo-router"
import { Fragment, useEffect, useState } from "react"
import { Modal as NativeModal } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  FLAT_GUTTER,
  FlatBanner,
  FlatDivider,
  FlatRow,
  FlatScreen,
  FlatSection,
  FlatTotal,
} from "../flat"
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

const SOURCE_LABEL: Record<string, string> = {
  RECEIPT: "Receipt",
  SHELF: "Shelf",
  KNOWN: "Remembered",
  MISSING: "Price not listed",
}

/**
 * Owner "Trip", flat (Workshop shopper-app 01 Plain rows): the trip's total
 * and status as the one standout, a banner for a missing receipt or a difference, the receipt photo,
 * every line with its photo, price and where the price came from, the
 * history, and Reopen / Export CSV.
 */
export function TripDetailScreen({ tripId }: { tripId: string }) {
  const trpc = useTRPC()
  const router = useRouter()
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

  const notice =
    trip && (awaiting || open) ? (
      <FlatBanner icon="Clock" tone="info">
        <Text className="font-bold text-primary">
          {open ? "Shopping now. " : "Waiting for the receipt. "}
        </Text>
        {open
          ? `${trip.shopper.name} is still shopping.`
          : trip.reopenedAt
            ? "Reopened. The receipt can be entered again; the old totals stay in the history."
            : `${trip.shopper.name} finished shopping but hasn’t entered the receipt yet.`}
      </FlatBanner>
    ) : trip && reconciled && difference !== 0 ? (
      <FlatBanner icon="TriangleAlert" tone="warn">
        <Text className="font-bold text-warn">
          {`Saved with a ${formatShoppingMoney(Math.abs(difference), currency)} difference. `}
        </Text>
        {`Cart came to ${formatShoppingMoney(trip.cartTotalMinor ?? 0, currency)}; the receipt says ${formatShoppingMoney(trip.receiptTotalMinor ?? 0, currency)}.`}
      </FlatBanner>
    ) : null

  return (
    <FlatScreen
      closeLabel="Back to trips"
      footer={
        trip && canManage && (reconciled || awaiting) ? (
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
        ) : undefined
      }
      onClose={close}
      sub={trip?.mall.name}
      title="Trip"
    >
      {detail.isPending ? (
        <View className="gap-3 px-[18px] pt-2">
          <Skeleton className="h-24 rounded-[14px]" />
          <Skeleton className="h-40 rounded-[14px]" />
        </View>
      ) : detail.isError || !trip || !summary ? (
        <View className="px-[18px] pt-2">
          <StatusBanner
            actionLabel="Try again"
            message={detail.error?.message ?? "Trip not found."}
            onActionPress={() => void detail.refetch()}
            title="The trip could not load"
            tone="warning"
          />
        </View>
      ) : (
        <>
          <FlatTotal
            amount={formatShoppingMoney(
              reconciled
                ? (trip.receiptTotalMinor ?? 0)
                : summary.pricedTotalMinor,
              currency,
            )}
            dot={
              reconciled && difference === 0
                ? "mint"
                : reconciled || awaiting
                  ? "amber"
                  : undefined
            }
            label={
              reconciled ? "Receipt total" : open ? "Cart so far" : "Cart total"
            }
            sub={[
              `${trip.shopper.name} · ${formatTripWhen((reconciled ? trip.reconciledAt : null) ?? trip.finishedAt ?? trip.startedAt)}`,
              `${summary.itemCount} item${summary.itemCount === 1 ? "" : "s"}`,
              reconciled
                ? `cart ${formatShoppingMoney(trip.cartTotalMinor ?? summary.pricedTotalMinor, currency)}`
                : summary.missingPriceLineCount
                  ? `${summary.missingPriceLineCount} without price`
                  : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            trailing={
              // A saved trip's dot and banner say it all; open ones keep the tag.
              pill && !reconciled ? (
                <StatusPill label={pill.label} tone={pill.tone} />
              ) : undefined
            }
          />
          {notice}

          {trip.receiptPhotoId ? (
            <>
              <FlatSection title="Receipt" />
              <FlatRow
                accessibilityLabel="Open the receipt photo"
                lead={
                  <ShoppingThumb
                    icon="Receipt"
                    label="Receipt photo"
                    photoId={trip.receiptPhotoId}
                  />
                }
                leadWidth={44}
                onPress={() => setPhotoOpen(true)}
                sub={
                  trip.reconciledAt
                    ? formatTripWhen(trip.reconciledAt)
                    : "Saved with the trip"
                }
                testID="shopping-trip-receipt-photo"
                title="Receipt photo"
              />
            </>
          ) : null}

          <FlatSection title={`Items (${lines.length})`} />
          {lines.length ? (
            <View>
              {lines.map((line, index) => (
                <Fragment key={line.id}>
                  {index ? <FlatDivider inset={FLAT_GUTTER + 44 + 12} /> : null}
                  <DetailLine currency={currency} line={line} />
                </Fragment>
              ))}
            </View>
          ) : (
            <Text className="px-[18px] text-[16px] text-muted-foreground">
              Nothing was added to this cart.
            </Text>
          )}

          {history.length ? (
            <>
              <FlatSection title="History" />
              <View>
                {history.map((event, index) => (
                  <Fragment key={event.id}>
                    {index ? <FlatDivider inset={FLAT_GUTTER} /> : null}
                    <View className="gap-0.5 px-[18px] py-3">
                      <View className="flex-row items-baseline justify-between gap-3">
                        <Text className="min-w-0 flex-1 text-[15px] font-bold text-foreground">
                          {event.text?.title}
                        </Text>
                        <Text className="text-[13px] text-muted-foreground">
                          {formatTripWhen(event.at)}
                        </Text>
                      </View>
                      {event.text?.sub ? (
                        <Text className="text-[13px] [-rn-line-height:18] text-muted-foreground">
                          {event.text.sub}
                        </Text>
                      ) : null}
                    </View>
                  </Fragment>
                ))}
              </View>
            </>
          ) : null}
        </>
      )}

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
    </FlatScreen>
  )
}

/** One bought line, flat: photo, name, quantity × price · where it came from. */
function DetailLine({ line, currency }: { line: Line; currency: string }) {
  const name = line.product.name?.trim() || "Unnamed item"
  const missing = line.unitPriceMinor === null
  const source = SOURCE_LABEL[missing ? "MISSING" : line.priceSource]
  return (
    <View className="flex-row items-center gap-3 px-[18px] py-3">
      <ShoppingThumb label={name} photoId={line.product.photoId} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          className="text-[16px] font-bold [-rn-line-height:22] text-foreground"
          numberOfLines={2}
        >
          {name}
        </Text>
        <Text className="text-[14px] tabular-nums [-rn-line-height:20] text-muted-foreground">
          {`${line.quantity} × ${missing ? "—" : formatShoppingMoney(line.unitPriceMinor ?? 0, currency)}`}
          {source ? (
            <Text
              className={
                missing
                  ? "font-semibold text-tint-amber-foreground"
                  : "text-muted-foreground"
              }
            >
              {` · ${source}`}
            </Text>
          ) : null}
        </Text>
      </View>
      <Text
        className={
          missing
            ? "text-[16px] font-bold tabular-nums text-muted-foreground"
            : "text-[16px] font-bold tabular-nums text-foreground"
        }
      >
        {missing
          ? "—"
          : formatShoppingMoney(
              (line.unitPriceMinor ?? 0) * line.quantity,
              currency,
            )}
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
      <View className="flex-1 bg-camera">
        {source ? (
          <Image contentFit="contain" source={source} style={{ flex: 1 }} />
        ) : null}
        <View style={{ left: 16, position: "absolute", top: insets.top + 8 }}>
          <View className="overflow-hidden rounded-full bg-camera/60">
            <Pressable
              accessibilityLabel="Close the receipt photo"
              accessibilityRole="button"
              className="size-11 items-center justify-center rounded-full"
              haptic
              onPress={onClose}
            >
              <Icon
                className="size-[18px]"
                color={LAGOON.light.paper}
                name="X"
              />
            </Pressable>
          </View>
        </View>
      </View>
    </NativeModal>
  )
}
