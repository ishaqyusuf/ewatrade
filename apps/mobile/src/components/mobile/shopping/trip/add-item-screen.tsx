import { ActionButton } from "@/components/mobile/action-button"
import {
  type CapturedPhoto,
  DockedPhotoCamera,
} from "@/components/mobile/docked-photo-camera"
import { FormField } from "@/components/mobile/form-field"
import { ToggleRow } from "@/components/mobile/green-till/kit"
import { MoneyField } from "@/components/mobile/money-field"
import { QuantityStepper } from "@/components/mobile/quantity-stepper"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { parseWholeQuantity } from "@/lib/quantity"
import { majorToMinor } from "@ewatrade/utils"
import * as ImagePicker from "expo-image-picker"
import { Redirect, useRouter } from "expo-router"
import { useState } from "react"
import { FlatBanner } from "../flat"
import type { CatalogEntry, LocalProduct } from "./cart-model"
import { ProductThumb } from "./product-thumb"
import { discardShoppingPhotoFile, retainShoppingPhoto } from "./shopping-photo"
import { ShoppingScreen, ShoppingWaiting } from "./shopping-screen"
import {
  forgetPhoto,
  newClientId,
  queueLineCommand,
  rememberLocalProduct,
  useShoppingScopeState,
} from "./trip-store"
import { useShoppingAccess } from "./use-shopping-sync"

/**
 * Workshop shopping-trip 01 "Add to catalog" (full screen, it types): the
 * photo just taken, quantity, an optional shelf price with "No price on the
 * shelf", and an optional name. Saves the product, its shelf price and the
 * cart line in one step, on this phone first.
 */
export function AddItemScreen({
  localTripId,
  localPhotoId: initialPhotoId,
  barcode,
}: {
  localTripId: string
  localPhotoId: string
  barcode: string | null
}) {
  const router = useRouter()
  const { scopeKey, access, hydrated } = useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const trip = scope.trips[localTripId]
  const [localPhotoId, setLocalPhotoId] = useState(initialPhotoId)
  const [quantity, setQuantity] = useState("1")
  const [price, setPrice] = useState("")
  const [noShelfPrice, setNoShelfPrice] = useState(false)
  const [name, setName] = useState("")
  const [camera, setCamera] = useState(false)
  const [error, setError] = useState("")

  // Opened cold (deep link, restart): wait for saved trips before deciding.
  if (!hydrated || !scopeKey) return <ShoppingWaiting />
  if (!trip) return <Redirect href={"/shopping" as never} />
  const currencyCode = trip.currencyCode || access?.currencyCode || "NGN"
  const photo = scope.photos[localPhotoId]
  const priceMinor = noShelfPrice ? null : majorToMinor(price)
  const qty = Math.max(1, parseWholeQuantity(quantity) || 1)

  const cancel = () => {
    const uri = forgetPhoto(scopeKey, localPhotoId)
    if (uri) discardShoppingPhotoFile(uri)
    router.back()
  }
  const retake = async (next: CapturedPhoto) => {
    setCamera(false)
    try {
      const id = await retainShoppingPhoto(scopeKey, next)
      const old = forgetPhoto(scopeKey, localPhotoId)
      if (old) discardShoppingPhotoFile(old)
      setLocalPhotoId(id)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The photo could not be saved.",
      )
    }
  }
  const save = () => {
    if (!noShelfPrice && price && priceMinor === null) {
      setError("Enter the shelf price, or turn on No price on the shelf.")
      return
    }
    const clientProductId = newClientId()
    const product: LocalProduct = {
      productId: null,
      clientProductId,
      barcode,
      name: name.trim() || null,
      photoId: null,
      localPhotoId: photo ? localPhotoId : null,
    }
    const entry: CatalogEntry = {
      ...product,
      latestPrice:
        priceMinor === null
          ? null
          : {
              priceMinor,
              observedAt: new Date().toISOString(),
              source: "SHELF",
            },
    }
    rememberLocalProduct(scopeKey, entry)
    queueLineCommand(
      scopeKey,
      localTripId,
      {
        kind: "add",
        commandId: newClientId(),
        clientLineId: newClientId(),
        quantity: qty,
        newProduct: {
          clientProductId,
          barcode,
          name: product.name,
          localPhotoId: product.localPhotoId,
        },
        ...(priceMinor === null ? {} : { shelfPriceMinor: priceMinor }),
      },
      { product, knownPriceMinor: null },
    )
    router.back()
  }

  return (
    <>
      <ShoppingScreen
        closeLabel="Cancel adding this item"
        footer={
          <ActionButton
            icon="Plus"
            onPress={save}
            testID="shopping-add-item-save"
            tone="gold"
          >
            {priceMinor === null ? "Add without price" : "Add to cart"}
          </ActionButton>
        }
        keyboard
        kind="close"
        onClose={cancel}
        testID="shopping-add-item"
        title="New item"
      >
        <View className="flex-row items-center gap-3.5">
          <ProductThumb
            localUri={photo?.uri ?? null}
            product={{ name: name || "New item", photoId: null }}
            size={64}
          />
          <View className="min-w-0 flex-1 gap-1">
            <Text className="text-[16px] font-bold [-rn-line-height:22] text-foreground">
              Photo taken
            </Text>
            <View className="flex-row items-center gap-1.5">
              <Icon
                className="size-[14px] text-muted-foreground"
                name={barcode ? "BarcodeScan" : "Package"}
              />
              <Text className="text-sm tabular-nums text-muted-foreground">
                {barcode ?? "No barcode"}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              className="min-h-9 flex-row items-center gap-1.5 self-start"
              haptic
              onPress={() => setCamera(true)}
            >
              <Icon className="size-[16px] text-primary" name="Camera" />
              <Text className="text-sm font-bold text-primary">
                Retake photo
              </Text>
            </Pressable>
          </View>
        </View>
        <QuantityStepper onChangeText={setQuantity} value={quantity} />
        {noShelfPrice ? (
          <FormField
            editable={false}
            label="Price each"
            leadingText="₦"
            placeholder="Comes from the receipt"
            value=""
          />
        ) : (
          <MoneyField
            currencyCode={currencyCode}
            label="Price each"
            onChangeValue={setPrice}
            placeholder="Shelf price"
            testID="shopping-add-item-price"
            value={price}
          />
        )}
        <View>
          <ToggleRow
            onValueChange={(value) => {
              setNoShelfPrice(value)
              setError("")
            }}
            sub="Save it now and add the price from the receipt."
            title="No price on the shelf"
            value={noShelfPrice}
          />
        </View>
        <FormField
          autoCapitalize="sentences"
          helper="Leave it blank and name it later."
          label="Name (optional)"
          maxLength={160}
          onChangeText={setName}
          placeholder="e.g. Ofada rice 1kg"
          testID="shopping-add-item-name"
          value={name}
        />
        {error ? (
          <View style={{ marginHorizontal: -18 }}>
            <FlatBanner icon="AlertCircle" tone="danger">
              {error}
            </FlatBanner>
          </View>
        ) : null}
      </ShoppingScreen>
      <DockedPhotoCamera
        onCapture={(next) => void retake(next)}
        onChoosePhoto={async () => {
          setCamera(false)
          const result = await ImagePicker.launchImageLibraryAsync({
            allowsEditing: false,
            mediaTypes: ["images"],
            quality: 0.8,
          })
          const asset = result.canceled ? null : result.assets[0]
          if (asset)
            await retake({
              uri: asset.uri,
              mimeType: asset.mimeType ?? "image/jpeg",
              width: asset.width,
              height: asset.height,
            })
        }}
        onClose={() => setCamera(false)}
        open={camera}
      />
    </>
  )
}
