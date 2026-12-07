import { ActionButton } from "@/components/mobile/action-button"
import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import {
  type CapturedPhoto,
  DockedPhotoCamera,
} from "@/components/mobile/docked-photo-camera"
import { SectionHeader, StatusPill } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { minorToMajorInput } from "@ewatrade/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import * as ImagePicker from "expo-image-picker"
import { useRouter } from "expo-router"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { FinishShoppingSheet } from "./finish-shopping-sheet"
import {
  type ReceiptDraft,
  type ReceiptLineEntry,
  buildReconcileLines,
  describeReceiptDifference,
  effectiveReceiptLine,
  formatShoppingMoney,
  receiptAmountMinor,
  receiptSaveAction,
  summarizeReceipt,
} from "./receipt-math"
import {
  CompactMoneyInput,
  PriceModeToggle,
  ShoppingThumb,
  TillCountStepper,
} from "./receipt-parts"
import { uploadShoppingReceiptPhoto } from "./receipt-photo-upload"

type TripDetail = RouterOutputs["shopping"]["trips"]["detail"]
type TripLine = TripDetail["lines"][number]

type ReceiptPhoto =
  | { state: "none" }
  | { state: "saved"; photoId: string }
  | {
      state: "uploading" | "ready" | "failed"
      uri: string
      takenAt: Date
      photoId?: string
      error?: string
      image: CapturedPhoto
      clientPhotoId: string
    }

export function shoppingTripSavedHref(tripId: string) {
  return `/shopping/saved/${encodeURIComponent(tripId)}` as const
}

const lineName = (line: TripLine) => line.product.name?.trim() || "Unnamed item"

/**
 * Workshop shopping-trip 01 "Enter receipt": one list with missing-price
 * lines first, then the rest (tap a line the till charged differently), then
 * cart total vs receipt total and the difference. Full screen because it
 * types. Saving reconciles the trip; receipt prices become the mall's prices.
 */
export function ReceiptEntryScreen({
  tripId,
  openCamera,
}: {
  tripId: string
  openCamera: boolean
}) {
  const trpc = useTRPC()
  const router = useRouter()
  const queryClient = useQueryClient()
  const detail = useQuery(
    trpc.shopping.trips.detail.queryOptions({ tripId }, { retry: 1 }),
  )
  const [draft, setDraft] = useState<ReceiptDraft>({})
  const [total, setTotal] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [photo, setPhoto] = useState<ReceiptPhoto>({ state: "none" })
  const [cameraOpen, setCameraOpen] = useState(false)
  const [error, setError] = useState("")
  const [footerHeight, setFooterHeight] = useState(88)
  const commandId = useRef(Crypto.randomUUID()).current
  const cameraShown = useRef(false)
  // An OPEN trip (the cart pushes before finishing) asks "Finish shopping?" here.
  const [finishOpen, setFinishOpen] = useState(false)
  const finishAsked = useRef(false)
  const finished = useRef(false)

  const trip = detail.data?.trip
  const currency = trip?.currencyCode ?? "NGN"
  const lines = useMemo(
    () => (detail.data?.lines ?? []).filter((line) => !line.removedAt),
    [detail.data],
  )
  // Order fixed from the cart, so a line doesn't jump while its price is typed.
  const missing = useMemo(
    () => lines.filter((line) => line.unitPriceMinor === null),
    [lines],
  )
  const rest = useMemo(
    () => lines.filter((line) => line.unitPriceMinor !== null),
    [lines],
  )

  // A reopened trip keeps its receipt total and photo.
  const receiptTotalText =
    total ??
    (trip?.receiptTotalMinor != null
      ? minorToMajorInput(trip.receiptTotalMinor)
      : "")
  const receiptTotalMinor = receiptAmountMinor(receiptTotalText)
  const summary = summarizeReceipt(lines, draft, receiptTotalMinor)
  const action = receiptSaveAction(summary, receiptTotalMinor, currency)
  const stillMissing = missing.filter(
    (line) =>
      effectiveReceiptLine(line, draft[line.id]).unitPriceMinor === null,
  ).length

  useEffect(() => {
    if (trip?.status === "OPEN" && !finishAsked.current) {
      finishAsked.current = true
      setFinishOpen(true)
    }
    if (!trip || trip.status === "OPEN" || cameraShown.current) return
    cameraShown.current = true
    if (trip.receiptPhotoId)
      setPhoto({ state: "saved", photoId: trip.receiptPhotoId })
    else if (openCamera && trip.status !== "RECONCILED") setCameraOpen(true)
  }, [trip, openCamera])

  const createIntent = useMutation(
    trpc.shopping.photos.createIntent.mutationOptions(),
  )
  const upload = async (image: CapturedPhoto, clientPhotoId: string) => {
    const takenAt = new Date()
    setPhoto({
      state: "uploading",
      uri: image.uri,
      image,
      takenAt,
      clientPhotoId,
    })
    try {
      const photoId = await uploadShoppingReceiptPhoto({
        image,
        clientPhotoId,
        createIntent: createIntent.mutateAsync,
      })
      setPhoto((current) =>
        current.state !== "none" &&
        current.state !== "saved" &&
        current.clientPhotoId === clientPhotoId
          ? { ...current, state: "ready", photoId }
          : current,
      )
    } catch (cause) {
      setPhoto((current) =>
        current.state !== "none" &&
        current.state !== "saved" &&
        current.clientPhotoId === clientPhotoId
          ? {
              ...current,
              state: "failed",
              error:
                cause instanceof Error && cause.message
                  ? cause.message
                  : "The receipt photo did not upload.",
            }
          : current,
      )
    }
  }
  const captured = (image: CapturedPhoto) => {
    setCameraOpen(false)
    void upload(image, Crypto.randomUUID())
  }
  const chooseFromLibrary = async () => {
    setCameraOpen(false)
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: false,
      mediaTypes: ["images"],
      quality: 1,
    })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return
    captured({
      uri: asset.uri,
      mimeType: asset.mimeType ?? "image/jpeg",
      width: asset.width,
      height: asset.height,
    })
  }

  const reconcile = useMutation(
    trpc.shopping.trips.reconcile.mutationOptions({
      onError: (cause) =>
        setError(cause.message || "The trip could not be saved. Try again."),
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: trpc.shopping.trips.pathKey(),
        })
        router.replace(shoppingTripSavedHref(tripId) as never)
      },
    }),
  )
  const photoBusy = photo.state === "uploading"
  const photoFailed = photo.state === "failed"
  const save = () => {
    if (!action.enabled || receiptTotalMinor === null || photoBusy) return
    setError("")
    reconcile.mutate({
      tripId,
      commandId,
      receiptTotalMinor,
      receiptPhotoId:
        photo.state === "ready" || photo.state === "saved"
          ? photo.photoId
          : undefined,
      lines: buildReconcileLines(lines, draft),
    })
  }

  const setEntry = (lineId: string, patch: Partial<ReceiptLineEntry>) =>
    setDraft((current) => ({
      ...current,
      [lineId]: {
        mode: current[lineId]?.mode ?? "each",
        amount: current[lineId]?.amount ?? "",
        ...current[lineId],
        ...patch,
      },
    }))

  const close = () =>
    router.canGoBack() ? router.back() : router.replace("/shopping" as never)

  const closed =
    trip && (trip.status === "RECONCILED" || trip.status === "CANCELLED")

  return (
    <MobileWorkflowChrome
      backLabel="Back to the cart"
      closeLabel="Close receipt entry"
      hideHeader={false}
      keyboardBottomOffset={0}
      onBack={close}
      onClose={close}
      title="Enter receipt"
    >
      <View className="flex-1 bg-background">
        <KeyboardAwareScrollView
          bottomOffset={footerHeight + 12}
          className="flex-1"
          disableScrollOnKeyboardHide
          extraKeyboardSpace={0}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          <View className="px-4 pt-1">
            {detail.isPending ? (
              <View className="gap-3 pt-2">
                <Skeleton className="h-16 rounded-[20px]" />
                <Skeleton className="h-40 rounded-[20px]" />
                <Skeleton className="h-28 rounded-[20px]" />
              </View>
            ) : detail.isError ? (
              <StatusBanner
                actionLabel="Try again"
                message={detail.error.message}
                onActionPress={() => void detail.refetch()}
                title="The trip could not load"
                tone="warning"
              />
            ) : closed ? (
              <StatusBanner
                message={
                  trip?.status === "RECONCILED"
                    ? "This trip’s receipt is already saved. The owner can reopen it to make changes."
                    : "This trip was cancelled."
                }
                title={
                  trip?.status === "RECONCILED"
                    ? "Receipt saved"
                    : "Trip cancelled"
                }
                tone="muted"
              />
            ) : (
              <>
                <ReceiptPhotoRow
                  onRemove={() => setPhoto({ state: "none" })}
                  onRetake={() => setCameraOpen(true)}
                  onRetry={() =>
                    photo.state === "failed"
                      ? void upload(photo.image, photo.clientPhotoId)
                      : undefined
                  }
                  photo={photo}
                />

                {missing.length ? (
                  <>
                    <SectionHeader
                      title={
                        stillMissing
                          ? `Needs a price (${stillMissing})`
                          : "Prices added"
                      }
                    />
                    <LineCard>
                      {missing.map((line) => {
                        const entry = draft[line.id]
                        const effective = effectiveReceiptLine(line, entry)
                        return (
                          <MissingPriceRow
                            currency={currency}
                            entry={entry}
                            key={line.id}
                            line={line}
                            onChange={(patch) => setEntry(line.id, patch)}
                            quantity={effective.quantity}
                          />
                        )
                      })}
                    </LineCard>
                  </>
                ) : null}

                {rest.length ? (
                  <>
                    <SectionHeader
                      title={
                        missing.length ? "Check the rest" : "Check the items"
                      }
                    />
                    <LineCard>
                      {rest.map((line) => (
                        <CheckRow
                          currency={currency}
                          entry={draft[line.id]}
                          expanded={expanded === line.id}
                          key={line.id}
                          line={line}
                          onChange={(patch) => setEntry(line.id, patch)}
                          onToggle={() =>
                            setExpanded((current) =>
                              current === line.id ? null : line.id,
                            )
                          }
                        />
                      ))}
                    </LineCard>
                  </>
                ) : null}

                {!lines.length ? (
                  <StatusBanner
                    className="mt-4"
                    message="Nothing was added to this cart. Enter the receipt total to save the trip."
                    title="Empty cart"
                    tone="muted"
                  />
                ) : null}

                <SectionHeader title="Totals" />
                <TotalsCard
                  currency={currency}
                  onTotalChange={setTotal}
                  receiptTotalMinor={receiptTotalMinor}
                  summary={summary}
                  totalText={receiptTotalText}
                />
                {error ? (
                  <StatusBanner
                    className="mt-4"
                    message={error}
                    title="Not saved yet"
                    tone="warning"
                  />
                ) : null}
                <View style={{ height: footerHeight + 28 }} />
              </>
            )}
          </View>
        </KeyboardAwareScrollView>
        {!closed && detail.isSuccess ? (
          <BottomSearchFooter
            accessibilityLabel="Receipt actions"
            onChangeText={() => undefined}
            onHeightChange={setFooterHeight}
            placeholder=""
            searchVisible={false}
            totalCount={0}
            value=""
          >
            <ActionButton
              disabled={!action.enabled || photoBusy || photoFailed}
              icon={summary.differenceMinor === 0 ? "Check" : undefined}
              isLoading={reconcile.isPending}
              loadingLabel="Saving the trip"
              onPress={save}
              testID="shopping-receipt-save"
              tone="gold"
            >
              {photoBusy
                ? "Uploading the receipt photo…"
                : photoFailed
                  ? "Retry or remove the photo"
                  : action.label}
            </ActionButton>
          </BottomSearchFooter>
        ) : null}
      </View>
      {trip?.status === "OPEN" ? (
        <FinishShoppingSheet
          cartTotalMinor={summary.pricedTotalMinor}
          currencyCode={currency}
          itemCount={summary.itemCount}
          missingCount={summary.missingCount}
          onClose={() => {
            setFinishOpen(false)
            // Keep shopping: back to the cart.
            if (!finished.current) close()
          }}
          onFinished={() => {
            finished.current = true
            setFinishOpen(false)
            void detail.refetch()
          }}
          open={finishOpen}
          tripId={tripId}
        />
      ) : null}
      <DockedPhotoCamera
        onCapture={captured}
        onChoosePhoto={() => void chooseFromLibrary()}
        onClose={() => setCameraOpen(false)}
        open={cameraOpen}
      />
    </MobileWorkflowChrome>
  )
}

function LineCard({ children }: { children: React.ReactNode[] }) {
  return (
    <View className="rounded-[20px] bg-card shadow-sm">
      <View className="overflow-hidden rounded-[20px]">
        {children.map((child, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows keep cart order
          <Fragment key={index}>
            {index > 0 ? <View className="mx-3.5 h-px bg-border" /> : null}
            {child}
          </Fragment>
        ))}
      </View>
    </View>
  )
}

function ReceiptPhotoRow({
  photo,
  onRetake,
  onRetry,
  onRemove,
}: {
  photo: ReceiptPhoto
  onRetake: () => void
  onRetry: () => void
  onRemove: () => void
}) {
  const colors = useColors()
  const hasPhoto = photo.state !== "none"
  const meta =
    photo.state === "none"
      ? "Optional · helps the owner check prices"
      : photo.state === "saved"
        ? "Saved with the trip"
        : photo.state === "uploading"
          ? "Uploading…"
          : photo.state === "failed"
            ? (photo.error ?? "Didn’t upload")
            : `Taken ${photo.takenAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
  return (
    <View className="mt-2 flex-row items-center gap-3 rounded-[20px] bg-card px-3.5 py-3 shadow-sm">
      <ShoppingThumb
        icon="Receipt"
        label="Receipt photo"
        photoId={photo.state === "saved" ? photo.photoId : null}
        uri={
          photo.state !== "none" && photo.state !== "saved" ? photo.uri : null
        }
      />
      <View className="min-w-0 flex-1">
        <Text className="text-base font-bold text-foreground">
          {hasPhoto ? "Receipt photo" : "No receipt photo"}
        </Text>
        <Text
          className={
            photo.state === "failed"
              ? "text-xs [-rn-line-height:18] text-destructive"
              : "text-xs [-rn-line-height:18] text-muted-foreground"
          }
          numberOfLines={2}
        >
          {meta}
        </Text>
      </View>
      {photo.state === "failed" ? (
        <View className="flex-row gap-3">
          <LinkButton label="Remove" onPress={onRemove} />
          <LinkButton label="Try again" onPress={onRetry} />
        </View>
      ) : photo.state === "uploading" ? (
        <Icon
          className="size-[18px]"
          color={colors.mutedForeground}
          name="Upload"
        />
      ) : (
        <LinkButton
          label={hasPhoto ? "Retake" : "Add photo"}
          onPress={onRetake}
        />
      )}
    </View>
  )
}

function LinkButton({
  label,
  onPress,
}: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-11 justify-center"
      haptic
      hitSlop={6}
      noRipple
      onPress={onPress}
    >
      <Text className="text-sm font-bold text-primary">{label}</Text>
    </Pressable>
  )
}

function MissingPriceRow({
  line,
  entry,
  quantity,
  currency,
  onChange,
}: {
  line: TripLine
  entry: ReceiptLineEntry | undefined
  quantity: number
  currency: string
  onChange: (patch: Partial<ReceiptLineEntry>) => void
}) {
  const name = lineName(line)
  return (
    <View className="flex-row items-center gap-3 px-3.5 py-3">
      <ShoppingThumb label={name} photoId={line.product.photoId} />
      <View className="min-w-0 flex-1 gap-1.5">
        <Text className="text-base font-bold text-foreground" numberOfLines={2}>
          {name}
        </Text>
        <PriceModeToggle
          label={name}
          mode={entry?.mode ?? "each"}
          onChange={(mode) => onChange({ mode })}
        />
      </View>
      <View className="items-end gap-1">
        <Text className="text-xs font-semibold tabular-nums text-muted-foreground">
          {entry?.mode === "line" ? `${quantity} items` : `${quantity} ×`}
        </Text>
        <CompactMoneyInput
          accessibilityLabel={`${name} ${entry?.mode === "line" ? "line total" : "price each"}`}
          currencyCode={currency}
          onChangeValue={(amount) => onChange({ amount })}
          testID={`shopping-receipt-price-${line.id}`}
          value={entry?.amount ?? ""}
        />
      </View>
    </View>
  )
}

function CheckRow({
  line,
  entry,
  expanded,
  currency,
  onToggle,
  onChange,
}: {
  line: TripLine
  entry: ReceiptLineEntry | undefined
  expanded: boolean
  currency: string
  onToggle: () => void
  onChange: (patch: Partial<ReceiptLineEntry>) => void
}) {
  const colors = useColors()
  const name = lineName(line)
  const effective = effectiveReceiptLine(line, entry)
  const price = effective.unitPriceMinor ?? 0
  return (
    <View>
      <Pressable
        accessibilityHint="Change the price or count the till charged"
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        className="flex-row items-center gap-3 px-3.5 py-3"
        haptic
        onPress={onToggle}
      >
        <ShoppingThumb label={name} photoId={line.product.photoId} />
        <View className="min-w-0 flex-1">
          <Text
            className="text-base font-bold text-foreground"
            numberOfLines={2}
          >
            {name}
          </Text>
          <View className="flex-row flex-wrap items-center gap-x-2">
            <Text className="text-xs font-semibold tabular-nums text-muted-foreground">
              {`${effective.quantity} × ${formatShoppingMoney(price, currency)}`}
            </Text>
            {effective.changed ? (
              <StatusPill label="Changed" tone="info" />
            ) : null}
          </View>
        </View>
        <Text className="text-base font-bold tabular-nums text-foreground">
          {formatShoppingMoney(effective.lineTotalMinor ?? 0, currency)}
        </Text>
        <Icon
          className="size-[15px]"
          color={colors.mutedForeground}
          name={expanded ? "X" : "Pencil"}
        />
      </Pressable>
      {expanded ? (
        <View className="gap-3 px-3.5 pb-3.5">
          <View className="flex-row items-center justify-between gap-3">
            <View>
              <Text className="text-sm font-bold text-foreground">
                Till counted
              </Text>
              <Text className="text-xs text-muted-foreground">
                {`Cart had ${line.quantity}`}
              </Text>
            </View>
            <TillCountStepper
              label={name}
              onChange={(quantity) => onChange({ quantity })}
              value={effective.quantity}
            />
          </View>
          <View className="flex-row items-center justify-between gap-3">
            <View className="gap-1.5">
              <Text className="text-sm font-bold text-foreground">
                Receipt price
              </Text>
              <PriceModeToggle
                label={name}
                mode={entry?.mode ?? "each"}
                onChange={(mode) => onChange({ mode })}
              />
            </View>
            <CompactMoneyInput
              accessibilityLabel={`${name} receipt ${entry?.mode === "line" ? "line total" : "price each"}`}
              currencyCode={currency}
              onChangeValue={(amount) => onChange({ amount })}
              value={entry?.amount ?? ""}
            />
          </View>
        </View>
      ) : null}
    </View>
  )
}

function TotalsCard({
  summary,
  totalText,
  receiptTotalMinor,
  currency,
  onTotalChange,
}: {
  summary: ReturnType<typeof summarizeReceipt>
  totalText: string
  receiptTotalMinor: number | null
  currency: string
  onTotalChange: (value: string) => void
}) {
  const difference = summary.differenceMinor
  const palette = GREEN_TILL_THEME[useColorScheme().colorScheme]
  return (
    <View className="rounded-[20px] bg-card shadow-sm">
      <View className="flex-row items-center justify-between gap-3 px-3.5 py-3.5">
        <Text className="text-base font-semibold text-muted-foreground">
          Cart total
        </Text>
        <View className="items-end">
          <Text className="text-base font-extrabold tabular-nums text-foreground">
            {formatShoppingMoney(summary.pricedTotalMinor, currency)}
          </Text>
          {summary.missingCount ? (
            <Text className="text-xs text-muted-foreground">
              {`${summary.missingCount} without price`}
            </Text>
          ) : null}
        </View>
      </View>
      <View className="mx-3.5 h-px bg-border" />
      <View className="flex-row items-center justify-between gap-3 px-3.5 py-3">
        <Text className="text-base font-semibold text-muted-foreground">
          Receipt total
        </Text>
        <CompactMoneyInput
          accessibilityLabel="Receipt total"
          currencyCode={currency}
          onChangeValue={onTotalChange}
          testID="shopping-receipt-total"
          value={totalText}
          wide
        />
      </View>
      {difference !== null && receiptTotalMinor !== null ? (
        <>
          <View className="mx-3.5 h-px bg-border" />
          <View
            accessibilityLiveRegion="polite"
            className="flex-row items-center gap-2 px-3.5 py-3.5"
          >
            <Icon
              className="size-[18px]"
              color={
                difference === 0
                  ? palette.mintForeground
                  : palette.amberForeground
              }
              name={difference === 0 ? "CircleCheck" : "TriangleAlert"}
            />
            <Text
              className={
                difference === 0
                  ? "text-base font-bold text-tint-mint-foreground"
                  : "text-base font-bold text-tint-amber-foreground"
              }
            >
              {describeReceiptDifference(difference, currency)}
            </Text>
          </View>
        </>
      ) : null}
    </View>
  )
}
