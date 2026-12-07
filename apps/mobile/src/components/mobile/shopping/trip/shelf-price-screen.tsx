import { ActionButton } from "@/components/mobile/action-button"
import { MoneyField } from "@/components/mobile/money-field"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { majorToMinor } from "@ewatrade/utils"
import { Redirect, useRouter } from "expo-router"
import { useState } from "react"
import {
  describePriceAge,
  findCartLine,
  formatShoppingMinor,
  productName,
} from "./cart-model"
import { findCatalogEntry, useTripCatalog } from "./cart-screen"
import { ProductThumb } from "./product-thumb"
import { ShoppingScreen, ShoppingWaiting } from "./shopping-screen"
import {
  newClientId,
  queueLineCommand,
  useShoppingScopeState,
} from "./trip-store"
import { useShoppingAccess } from "./use-shopping-sync"

/**
 * Workshop shopping-trip 01 "Shelf price" (full screen, it types). For a
 * scanned item it adds the item with this price; for a cart line it changes
 * the line's price. Saved as this mall's shelf price.
 */
export function ShelfPriceScreen({
  localTripId,
  productKey,
  quantity,
  clientLineId,
}: {
  localTripId: string
  productKey: string | null
  quantity: number
  clientLineId: string | null
}) {
  const router = useRouter()
  const { scopeKey, access, hydrated } = useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const trip = scope.trips[localTripId]
  const { entries } = useTripCatalog(localTripId)
  const [value, setValue] = useState("")
  // Opened cold (deep link, restart): wait for saved trips before deciding.
  if (!hydrated || !scopeKey) return <ShoppingWaiting />
  if (!trip) return <Redirect href={"/shopping" as never} />
  const currencyCode = trip.currencyCode || access?.currencyCode || "NGN"
  const line = clientLineId
    ? trip.lines.find((item) => item.clientLineId === clientLineId)
    : undefined
  const entry = productKey ? findCatalogEntry(entries, productKey) : undefined
  const product = line?.product ?? entry
  if (!product) return <Redirect href={"/shopping" as never} />
  const was = line
    ? line.unitPriceMinor === null
      ? null
      : { priceMinor: line.unitPriceMinor, label: "in this cart" }
    : entry?.latestPrice
      ? {
          priceMinor: entry.latestPrice.priceMinor,
          label: describePriceAge(entry.latestPrice.observedAt, Date.now())
            .label,
        }
      : null
  const priceMinor = majorToMinor(value)
  const uri = product.localPhotoId
    ? (scope.photos[product.localPhotoId]?.uri ?? null)
    : null

  const save = () => {
    if (priceMinor === null) return
    const inCart = line ?? (entry ? findCartLine(trip.lines, entry) : undefined)
    if (inCart) {
      queueLineCommand(scopeKey, localTripId, {
        kind: "setPrice",
        commandId: newClientId(),
        clientLineId: inCart.clientLineId,
        shelfPriceMinor: priceMinor,
      })
      if (!line && quantity > 0)
        queueLineCommand(scopeKey, localTripId, {
          kind: "increment",
          commandId: newClientId(),
          clientLineId: inCart.clientLineId,
          by: quantity,
        })
    } else if (entry) {
      queueLineCommand(
        scopeKey,
        localTripId,
        {
          kind: "add",
          commandId: newClientId(),
          clientLineId: newClientId(),
          quantity: Math.max(1, quantity),
          ...(entry.productId
            ? { productId: entry.productId }
            : {
                newProduct: {
                  clientProductId: entry.clientProductId ?? newClientId(),
                  barcode: entry.barcode,
                  name: entry.name,
                  localPhotoId: entry.localPhotoId,
                },
              }),
          shelfPriceMinor: priceMinor,
        },
        { product: entry, knownPriceMinor: null },
      )
    }
    router.back()
  }

  return (
    <ShoppingScreen
      closeLabel="Close shelf price"
      footer={
        <ActionButton
          disabled={priceMinor === null}
          onPress={save}
          testID="shopping-shelf-save"
          tone="gold"
        >
          {priceMinor === null
            ? "Save price"
            : `Save ${formatShoppingMinor(priceMinor, currencyCode)}`}
        </ActionButton>
      }
      keyboard
      kind="close"
      onClose={() => router.back()}
      title="Shelf price"
    >
      <View className="flex-row items-center gap-3">
        <ProductThumb localUri={uri} product={product} size={64} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text
            className="text-base font-extrabold [-rn-line-height:22] text-foreground"
            numberOfLines={3}
          >
            {productName(product)}
          </Text>
          <Text className="text-sm tabular-nums text-muted-foreground">
            {was
              ? `Was ${formatShoppingMinor(was.priceMinor, currencyCode)} · ${was.label}`
              : "No price here yet"}
          </Text>
        </View>
      </View>
      <MoneyField
        autoFocus
        currencyCode={currencyCode}
        helper="Saved as this mall's shelf price. The receipt can still correct it."
        label="Price on the shelf"
        onChangeValue={setValue}
        testID="shopping-shelf-price"
        value={value}
      />
    </ShoppingScreen>
  )
}
