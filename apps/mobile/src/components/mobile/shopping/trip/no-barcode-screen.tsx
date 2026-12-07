import {
  type CapturedPhoto,
  DockedPhotoCamera,
} from "@/components/mobile/docked-photo-camera"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import * as ImagePicker from "expo-image-picker"
import { Redirect, useRouter } from "expo-router"
import { useCallback, useMemo, useState } from "react"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  FlatBanner,
  FlatLead,
  FlatRow,
  FlatRows,
  FlatSection,
  useFlatColors,
} from "../flat"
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
  const colors = useFlatColors()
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
    <View style={{ backgroundColor: colors.surface, flex: 1 }}>
      <ShoppingScreen
        closeLabel="Back to the cart"
        flush
        kind="close"
        onClose={() => router.back()}
        testID="shopping-no-barcode-screen"
        title="Item without a barcode"
      >
        <FlatRow
          lead={<FlatLead icon="Camera" tone="gold" />}
          onPress={() => {
            setError("")
            setCamera(true)
          }}
          sub="Loose produce, bakery, anything without a code"
          testID="shopping-snap-new"
          title="Snap a new item"
        />
        {error ? (
          <FlatBanner icon="AlertCircle" tone="danger">
            {error}
          </FlatBanner>
        ) : null}
        <FlatSection title={`Recent at ${trip.mallName}`} />
        {recent.length ? (
          <FlatRows>
            {recent.map((entry, index) => {
              const price = entry.latestPrice
              return (
                <FlatRow
                  end={
                    <Pressable
                      accessibilityLabel={`Add ${productName(entry)}`}
                      accessibilityRole="button"
                      haptic
                      hitSlop={6}
                      onPress={() => add(entry)}
                      style={{
                        alignItems: "center",
                        borderColor: colors.line,
                        borderRadius: 18,
                        borderWidth: 1,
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
                  }
                  key={entry.productId ?? entry.clientProductId ?? index}
                  lead={
                    <ProductThumb
                      localUri={
                        entry.localPhotoId
                          ? (scope.photos[entry.localPhotoId]?.uri ?? null)
                          : null
                      }
                      product={entry}
                      size={44}
                    />
                  }
                  leadWidth={44}
                  sub={
                    price
                      ? `${formatShoppingMinor(price.priceMinor, currencyCode)} · ${describePriceAge(price.observedAt, now).label}`
                      : "No price here yet"
                  }
                  title={productName(entry)}
                />
              )
            })}
          </FlatRows>
        ) : (
          <Text className="px-[18px] text-[15px] [-rn-line-height:22] text-muted-foreground">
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
