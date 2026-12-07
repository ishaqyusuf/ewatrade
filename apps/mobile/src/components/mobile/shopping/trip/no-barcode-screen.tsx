import {
  type CapturedPhoto,
  DockedPhotoCamera,
} from "@/components/mobile/docked-photo-camera"
import { SectionHeader } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import * as ImagePicker from "expo-image-picker"
import { Redirect, useRouter } from "expo-router"
import { useCallback, useMemo, useState } from "react"
import { View as NativeView } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  type CatalogEntry,
  describePriceAge,
  findCartLine,
  formatShoppingMinor,
  productName,
} from "./cart-model"
import { UndoBar, type UndoNotice } from "./cart-parts"
import { shoppingAddItemHref } from "./cart-screen"
import { ProductThumb } from "./product-thumb"
import { retainShoppingPhoto } from "./shopping-photo"
import { ShoppingScreen, ShoppingWaiting } from "./shopping-screen"
import {
  newClientId,
  queueLineCommand,
  useShoppingScopeState,
} from "./trip-store"
import { useShoppingAccess } from "./use-shopping-sync"

/**
 * Workshop shopping-trip 01 "Item without a barcode": snap a new loose item
 * (photo, then the Add form), or add one bought here before from "Recent
 * items at this mall".
 */
export function NoBarcodeScreen({ localTripId }: { localTripId: string }) {
  const router = useRouter()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const { scopeKey, access, hydrated } = useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const trip = scope.trips[localTripId]
  const [camera, setCamera] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState<UndoNotice | null>(null)
  const dismiss = useCallback(() => setNotice(null), [])
  const mall = trip
    ? scope.malls.find((item) => item.localMallId === trip.localMallId)
    : undefined
  const recent = useMemo(() => {
    const server = mall?.serverMallId
      ? (scope.recentLoose[mall.serverMallId] ?? [])
      : []
    // Loose items made on this phone (this trip or earlier) come first.
    const local = scope.localProducts.filter(
      (entry) =>
        !entry.barcode &&
        !server.some(
          (item) =>
            (entry.productId && item.productId === entry.productId) ||
            (entry.clientProductId &&
              item.clientProductId === entry.clientProductId),
        ),
    )
    return [...local.reverse(), ...server]
  }, [mall?.serverMallId, scope.recentLoose, scope.localProducts])

  // Opened cold (deep link, restart): wait for saved trips before deciding.
  if (!hydrated || !scopeKey) return <ShoppingWaiting />
  if (!trip) return <Redirect href={"/shopping" as never} />
  const currencyCode = trip.currencyCode || access?.currencyCode || "NGN"

  const captured = async (photo: CapturedPhoto) => {
    setCamera(false)
    try {
      const localPhotoId = await retainShoppingPhoto(scopeKey, photo)
      router.replace(
        shoppingAddItemHref({ localTripId, localPhotoId }) as never,
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The photo could not be saved.",
      )
    }
  }
  const add = (entry: CatalogEntry) => {
    const inCart = findCartLine(trip.lines, entry)
    if (inCart) {
      queueLineCommand(scopeKey, localTripId, {
        kind: "increment",
        commandId: newClientId(),
        clientLineId: inCart.clientLineId,
        by: 1,
      })
      setNotice({
        id: Date.now(),
        text: `${productName(entry)} is now ${inCart.quantity + 1}`,
        undo: () =>
          queueLineCommand(scopeKey, localTripId, {
            kind: "increment",
            commandId: newClientId(),
            clientLineId: inCart.clientLineId,
            by: -1,
          }),
      })
      return
    }
    const clientLineId = newClientId()
    queueLineCommand(
      scopeKey,
      localTripId,
      {
        kind: "add",
        commandId: newClientId(),
        clientLineId,
        quantity: 1,
        ...(entry.productId
          ? { productId: entry.productId }
          : {
              newProduct: {
                clientProductId: entry.clientProductId ?? newClientId(),
                barcode: null,
                name: entry.name,
                localPhotoId: entry.localPhotoId,
              },
            }),
      },
      {
        product: entry,
        knownPriceMinor: entry.latestPrice?.priceMinor ?? null,
      },
    )
    setNotice({
      id: Date.now(),
      text: `Added ${productName(entry)}`,
      undo: () =>
        queueLineCommand(scopeKey, localTripId, {
          kind: "remove",
          commandId: newClientId(),
          clientLineId,
        }),
    })
  }

  const now = Date.now()
  return (
    <View style={{ backgroundColor: colors.background, flex: 1 }}>
      <ShoppingScreen
        closeLabel="Back to the cart"
        kind="close"
        onClose={() => router.back()}
        testID="shopping-no-barcode-screen"
        title="Item without a barcode"
      >
        <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
          <Pressable
            accessibilityRole="button"
            className="min-h-[68px] flex-row items-center gap-3 px-3.5 py-3"
            haptic
            onPress={() => {
              setError("")
              setCamera(true)
            }}
            testID="shopping-snap-new"
          >
            <View className="size-[42px] items-center justify-center rounded-full bg-gold">
              <Icon className="size-[20px] text-foreground" name="Camera" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-base font-bold [-rn-line-height:22] text-foreground">
                Snap a new item
              </Text>
              <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
                Loose produce, bakery, anything without a code
              </Text>
            </View>
            <Icon
              className="size-[18px] text-muted-foreground"
              name="ChevronRight"
            />
          </Pressable>
        </View>
        {error ? <StatusBanner message={error} tone="destructive" /> : null}
        <SectionHeader title={`Recent at ${trip.mallName}`} />
        {recent.length ? (
          <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
            {recent.map((entry, index) => {
              const price = entry.latestPrice
              return (
                <View
                  className="flex-row items-center gap-3 px-3.5 py-3"
                  key={entry.productId ?? entry.clientProductId ?? index}
                >
                  {index > 0 ? (
                    <NativeView
                      pointerEvents="none"
                      style={{
                        backgroundColor: colors.border,
                        height: 1,
                        left: 14,
                        position: "absolute",
                        right: 14,
                        top: 0,
                      }}
                    />
                  ) : null}
                  <ProductThumb
                    localUri={
                      entry.localPhotoId
                        ? (scope.photos[entry.localPhotoId]?.uri ?? null)
                        : null
                    }
                    product={entry}
                    size={44}
                  />
                  <View className="min-w-0 flex-1">
                    <Text
                      className="text-[15px] font-bold text-foreground"
                      numberOfLines={2}
                    >
                      {productName(entry)}
                    </Text>
                    <Text className="text-xs tabular-nums text-muted-foreground">
                      {price
                        ? `${formatShoppingMinor(price.priceMinor, currencyCode)} · ${describePriceAge(price.observedAt, now).label}`
                        : "No price here yet"}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityLabel={`Add ${productName(entry)}`}
                    accessibilityRole="button"
                    haptic
                    hitSlop={6}
                    onPress={() => add(entry)}
                    style={{
                      alignItems: "center",
                      backgroundColor: colors.muted,
                      borderRadius: 18,
                      height: 36,
                      justifyContent: "center",
                      width: 36,
                    }}
                  >
                    <Icon
                      className="size-[18px]"
                      color={colors.foreground}
                      name="Plus"
                    />
                  </Pressable>
                </View>
              )
            })}
          </View>
        ) : (
          <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
            Loose items you buy here show up for next time.
          </Text>
        )}
      </ShoppingScreen>
      <UndoBar bottom={insets.bottom + 16} notice={notice} onDone={dismiss} />
      <DockedPhotoCamera
        onCapture={(photo) => void captured(photo)}
        onChoosePhoto={async () => {
          setCamera(false)
          const result = await ImagePicker.launchImageLibraryAsync({
            allowsEditing: false,
            mediaTypes: ["images"],
            quality: 0.8,
          })
          const asset = result.canceled ? null : result.assets[0]
          if (asset)
            await captured({
              uri: asset.uri,
              mimeType: asset.mimeType ?? "image/jpeg",
              width: asset.width,
              height: asset.height,
            })
        }}
        onClose={() => setCamera(false)}
        open={camera}
      />
    </View>
  )
}
