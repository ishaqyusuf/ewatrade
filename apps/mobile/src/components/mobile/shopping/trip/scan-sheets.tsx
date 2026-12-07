import { ActionButton } from "@/components/mobile/action-button"
import { StatusPill } from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { type ReactNode, useEffect, useRef } from "react"
import {
  type CatalogEntry,
  type LocalLine,
  describePriceAge,
  formatShoppingMinor,
  lineTotalMinor,
  productName,
} from "./cart-model"
import { MiniStepper } from "./cart-parts"
import { ProductThumb } from "./product-thumb"

/**
 * A sheet that runs the chosen action only once it has closed (so a route
 * push or the camera never fights the closing sheet). A swipe away = `onCancel`.
 */
function ChoiceSheet({
  open,
  title,
  onCancel,
  children,
}: {
  open: boolean
  title: string
  onCancel: () => void
  children: (choose: (action: () => void) => void) => ReactNode
}) {
  const sheet = useModal()
  const next = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (open) sheet.present()
    else sheet.dismiss()
  }, [open, sheet.present, sheet.dismiss])
  const choose = (action: () => void) => {
    next.current = action
    sheet.dismiss()
  }
  return (
    <Modal
      enableDynamicSizing
      onDismiss={() => {
        const action = next.current ?? onCancel
        next.current = null
        action()
      }}
      ref={sheet.ref}
      snapPoints={[]}
      title={title}
    >
      <BottomSheetView
        style={{ gap: 12, paddingBottom: 24, paddingHorizontal: 20 }}
      >
        {children(choose)}
      </BottomSheetView>
    </Modal>
  )
}

function ProductHeader({
  entry,
  localUri,
}: {
  entry: Pick<CatalogEntry, "name" | "photoId" | "barcode">
  localUri: string | null
}) {
  return (
    <View className="flex-row items-center gap-3">
      <ProductThumb localUri={localUri} product={entry} size={64} />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text
          className="text-base font-extrabold [-rn-line-height:22] text-foreground"
          numberOfLines={3}
        >
          {productName(entry)}
        </Text>
        {entry.barcode ? (
          <Text className="text-xs tabular-nums text-muted-foreground">
            {entry.barcode}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

/**
 * Workshop 01 "Scanned": a known item with its remembered price and age
 * ("may have changed" after ~60 days, still counted), or "Price not listed
 * here yet". Quantity, then Add.
 */
export function KnownItemSheet({
  entry,
  localUri,
  quantity,
  onQuantity,
  currencyCode,
  now,
  onAdd,
  onShelfPrice,
  onCancel,
}: {
  entry: CatalogEntry | null
  localUri: string | null
  quantity: number
  onQuantity: (next: number) => void
  currencyCode: string
  now: number
  onAdd: () => void
  onShelfPrice: () => void
  onCancel: () => void
}) {
  const price = entry?.latestPrice ?? null
  const age = price ? describePriceAge(price.observedAt, now) : null
  return (
    <ChoiceSheet onCancel={onCancel} open={Boolean(entry)} title="Scanned">
      {(choose) =>
        entry ? (
          <>
            <ProductHeader entry={entry} localUri={localUri} />
            {price && age ? (
              <View className="gap-1 rounded-[18px] border border-border bg-muted px-4 py-3">
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="text-2xl font-extrabold tabular-nums [-rn-line-height:30] text-foreground">
                    {formatShoppingMinor(price.priceMinor, currencyCode)}
                  </Text>
                  {age.stale ? (
                    <StatusPill label="May have changed" tone="warn" />
                  ) : null}
                </View>
                <View className="flex-row items-center gap-1.5">
                  <Icon
                    className="size-[14px] text-muted-foreground"
                    name="Clock"
                  />
                  <Text className="text-sm text-muted-foreground">
                    {age.stale
                      ? `${age.label} · may have changed`
                      : `Remembered · ${age.label}`}
                  </Text>
                </View>
              </View>
            ) : (
              <View className="flex-row items-center gap-3 rounded-[18px] border border-border bg-muted px-4 py-3">
                <Icon
                  className="size-[20px] text-muted-foreground"
                  name="Tag"
                />
                <View className="min-w-0 flex-1">
                  <Text className="text-base font-bold text-foreground">
                    Price not listed here yet
                  </Text>
                  <Text className="text-sm text-muted-foreground">
                    Check the shelf, or leave it for the receipt.
                  </Text>
                </View>
              </View>
            )}
            <View className="flex-row items-center justify-between py-1">
              <Text className="text-base font-bold text-foreground">
                Quantity
              </Text>
              <MiniStepper
                label={productName(entry)}
                onChange={onQuantity}
                size={40}
                value={quantity}
              />
            </View>
            {price ? (
              <>
                <ActionButton
                  icon="Plus"
                  onPress={() => choose(onAdd)}
                  testID="shopping-scan-add"
                  tone="gold"
                >
                  {`Add · ${formatShoppingMinor(price.priceMinor * quantity, currencyCode)}`}
                </ActionButton>
                <ActionButton
                  icon={age?.stale ? "Tag" : undefined}
                  onPress={() => choose(onShelfPrice)}
                  variant={age?.stale ? "outline" : "ghost"}
                >
                  {age?.stale
                    ? "Update shelf price"
                    : "Shelf price is different"}
                </ActionButton>
              </>
            ) : (
              <>
                <ActionButton
                  icon="Plus"
                  onPress={() => choose(onAdd)}
                  testID="shopping-scan-add"
                  tone="gold"
                >
                  Add without price
                </ActionButton>
                <ActionButton
                  icon="Tag"
                  onPress={() => choose(onShelfPrice)}
                  testID="shopping-scan-shelf"
                  variant="outline"
                >
                  Add shelf price
                </ActionButton>
              </>
            )}
          </>
        ) : null
      }
    </ChoiceSheet>
  )
}

/** Workshop 01 "This item isn't in your catalog yet": Add item (photo) or Cancel. */
export function UnknownItemSheet({
  barcode,
  onAdd,
  onCancel,
}: {
  barcode: string | null
  onAdd: () => void
  onCancel: () => void
}) {
  return (
    <ChoiceSheet
      onCancel={onCancel}
      open={Boolean(barcode)}
      title="This item isn't in your catalog yet"
    >
      {(choose) => (
        <>
          <View className="flex-row items-center gap-2.5 self-start rounded-full bg-muted px-3.5 py-2">
            <Icon
              className="size-[18px] text-muted-foreground"
              name="BarcodeScan"
            />
            <Text className="text-[15px] font-extrabold tabular-nums text-foreground">
              {barcode ?? ""}
            </Text>
          </View>
          <Text className="text-base [-rn-line-height:22] text-muted-foreground">
            Add it once with a photo. Next time this barcode is scanned it shows
            straight away.
          </Text>
          <ActionButton
            icon="Camera"
            onPress={() => choose(onAdd)}
            testID="shopping-unknown-add"
            tone="gold"
          >
            Add item
          </ActionButton>
          <ActionButton onPress={() => choose(onCancel)} variant="ghost">
            Cancel
          </ActionButton>
        </>
      )}
    </ChoiceSheet>
  )
}

/** A cart line: quantity, its price, remove. */
export function LineSheet({
  line,
  localUri,
  currencyCode,
  onQuantity,
  onPrice,
  onRemove,
  onClose,
}: {
  line: LocalLine | null
  localUri: string | null
  currencyCode: string
  onQuantity: (next: number) => void
  onPrice: () => void
  onRemove: () => void
  onClose: () => void
}) {
  const total = line ? lineTotalMinor(line) : null
  return (
    <ChoiceSheet onCancel={onClose} open={Boolean(line)} title="Quantity">
      {(choose) =>
        line ? (
          <>
            <ProductHeader entry={line.product} localUri={localUri} />
            {line.unitPriceMinor === null ? (
              <View className="flex-row">
                <StatusPill label="Price not listed" tone="warn" />
              </View>
            ) : (
              <Text className="text-sm tabular-nums text-muted-foreground">
                {`${formatShoppingMinor(line.unitPriceMinor, currencyCode)} each`}
              </Text>
            )}
            <View className="flex-row items-center justify-between py-1">
              <MiniStepper
                label={productName(line.product)}
                onChange={onQuantity}
                size={40}
                value={line.quantity}
              />
              <Text className="text-lg font-extrabold tabular-nums text-foreground">
                {total === null
                  ? "—"
                  : formatShoppingMinor(total, currencyCode)}
              </Text>
            </View>
            <ActionButton onPress={() => choose(onClose)} tone="gold">
              Done
            </ActionButton>
            <ActionButton
              icon="Tag"
              onPress={() => choose(onPrice)}
              variant="outline"
            >
              {line.unitPriceMinor === null
                ? "Add shelf price"
                : "Change shelf price"}
            </ActionButton>
            <ActionButton
              icon="Trash"
              onPress={() => choose(onRemove)}
              variant="destructive"
            >
              Remove from cart
            </ActionButton>
          </>
        ) : null
      }
    </ChoiceSheet>
  )
}
