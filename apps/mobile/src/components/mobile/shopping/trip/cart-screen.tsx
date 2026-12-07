import { ActionButton } from "@/components/mobile/action-button"
import {
  type CapturedPhoto,
  DockedPhotoCamera,
} from "@/components/mobile/docked-photo-camera"
import { StatusPill } from "@/components/mobile/green-till/kit"
import { FinishShoppingSheet } from "@/components/mobile/shopping/receipt/finish-shopping-sheet"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPCClient } from "@/trpc/client"
import * as ImagePicker from "expo-image-picker"
import { Redirect, useRouter } from "expo-router"
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react"
import { View as NativeView, ScrollView } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { FlatBanner, FlatEmpty, FlatTotal, useFlatColors } from "../flat"
import {
  type CatalogEntry,
  type LocalLine,
  activeLines,
  formatShoppingMinor,
  productName,
  resolveScan,
  summarizeCart,
} from "./cart-model"
import { CartLineRow, UndoBar, type UndoNotice } from "./cart-parts"
import { KnownItemSheet, LineSheet, UnknownItemSheet } from "./scan-sheets"
import { retainShoppingPhoto } from "./shopping-photo"
import { ShoppingScreen, ShoppingWaiting } from "./shopping-screen"
import {
  dismissNotices,
  newClientId,
  queueLineCommand,
  readScope,
  rememberLocalProduct,
  useShoppingScopeState,
} from "./trip-store"
import { pendingCount } from "./trip-sync"
import {
  refreshMallCatalog,
  syncShoppingNow,
  useServerTripLines,
  useShoppingAccess,
  useShoppingSyncStatus,
} from "./use-shopping-sync"

const DockedBarcodeScanner = lazy(() =>
  import("@/components/mobile/barcode-camera-screen").then((module) => ({
    default: module.DockedBarcodeScanner,
  })),
)

export function shoppingAddItemHref(input: {
  localTripId: string
  localPhotoId: string
  barcode?: string | null
}) {
  const params = new URLSearchParams({
    trip: input.localTripId,
    photo: input.localPhotoId,
    ...(input.barcode ? { barcode: input.barcode } : {}),
  })
  return `/shopping/add-item?${params.toString()}`
}

export function shoppingShelfPriceHref(input: {
  localTripId: string
  /** Scanned item to add with the typed price … */
  productKey?: string
  quantity?: number
  /** … or a cart line whose price changes. */
  clientLineId?: string
}) {
  const params = new URLSearchParams({ trip: input.localTripId })
  if (input.productKey) params.set("product", input.productKey)
  if (input.quantity) params.set("qty", String(input.quantity))
  if (input.clientLineId) params.set("line", input.clientLineId)
  return `/shopping/shelf-price?${params.toString()}`
}

/** Price book entries for this trip's mall plus items made on this phone. */
export function useTripCatalog(localTripId: string) {
  const { scopeKey } = useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const trip = scope.trips[localTripId]
  const mall = trip
    ? scope.malls.find((item) => item.localMallId === trip.localMallId)
    : undefined
  const serverMallId = mall?.serverMallId ?? null
  const cached = serverMallId ? scope.catalogs[serverMallId] : undefined
  const entries = useMemo(() => {
    const local = scope.localProducts.filter(
      (entry) =>
        !cached?.entries.some(
          (item) =>
            (entry.productId && item.productId === entry.productId) ||
            (entry.barcode && item.barcode === entry.barcode),
        ),
    )
    return [...(cached?.entries ?? []), ...local]
  }, [cached, scope.localProducts])
  return { serverMallId, entries }
}

export function findCatalogEntry(
  entries: readonly CatalogEntry[],
  key: string,
) {
  return entries.find(
    (entry) =>
      (entry.productId && `p:${entry.productId}` === key) ||
      (entry.clientProductId && `c:${entry.clientProductId}` === key),
  )
}

export function catalogEntryKey(entry: CatalogEntry) {
  return entry.productId
    ? `p:${entry.productId}`
    : `c:${entry.clientProductId ?? ""}`
}

/**
 * Workshop shopping-trip 01 "Cart": hero total with "+ N items without
 * price", lines with photo, stepper and line total, remove with Undo, an
 * offline banner with what is waiting, and the docked gold Scan. Scanning
 * docks the camera in the lower half over the cart (the Create-sale pattern).
 */
export function CartScreen({ localTripId }: { localTripId: string }) {
  const router = useRouter()
  const client = useTRPCClient()
  const colors = useFlatColors()
  const insets = useSafeAreaInsets()
  const { scopeKey, access, hydrated } = useShoppingAccess()
  const scope = useShoppingScopeState(scopeKey)
  const syncStatus = useShoppingSyncStatus((state) => state.status)
  const trip = scope.trips[localTripId]
  const { serverMallId, entries } = useTripCatalog(localTripId)
  const [scanning, setScanning] = useState(false)
  const [known, setKnown] = useState<CatalogEntry | null>(null)
  const [knownQty, setKnownQty] = useState(1)
  const [unknown, setUnknown] = useState<string | null>(null)
  const [camera, setCamera] = useState<{ barcode: string | null } | null>(null)
  const [lineId, setLineId] = useState<string | null>(null)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [notice, setNotice] = useState<UndoNotice | null>(null)
  const [finishing, setFinishing] = useState<"idle" | "syncing" | "open">(
    "idle",
  )
  const [finishError, setFinishError] = useState("")
  const [photoError, setPhotoError] = useState("")
  const now = Date.now()

  const waiting = trip ? pendingCount(scope, localTripId) : 0
  const serverTripId = trip?.serverTripId ?? null

  // The mall's price book, so scanning works when the signal drops.
  useEffect(() => {
    if (!scopeKey || !serverMallId) return
    void refreshMallCatalog(client, scopeKey, serverMallId).catch(() => {})
  }, [client, scopeKey, serverMallId])

  // Nothing waiting: take the server's lines (resumed elsewhere, owner edits).
  useServerTripLines(scopeKey, localTripId)

  const photoUri = useCallback(
    (localPhotoId: string | null) =>
      localPhotoId ? (scope.photos[localPhotoId]?.uri ?? null) : null,
    [scope.photos],
  )
  const dismissNotice = useCallback(() => setNotice(null), [])

  // Opened cold (deep link, restart): wait for saved trips before deciding.
  if (!hydrated || !scopeKey) return <ShoppingWaiting />
  if (!trip) return <Redirect href={"/shopping" as never} />

  const currencyCode = trip.currencyCode || access?.currencyCode || "NGN"
  const summary = summarizeCart(trip.lines)
  const lines = activeLines(trip.lines).sort((a, b) => b.addedAt - a.addedAt)
  const selectedLine = lineId
    ? (trip.lines.find(
        (line) => line.clientLineId === lineId && !line.removed,
      ) ?? null)
    : null

  const flash = (clientLineId: string) => {
    setHighlight(clientLineId)
    setTimeout(
      () =>
        setHighlight((current) => (current === clientLineId ? null : current)),
      1_600,
    )
  }
  const command = (
    next: Parameters<typeof queueLineCommand>[2],
    context?: Parameters<typeof queueLineCommand>[3],
  ) => queueLineCommand(scopeKey, localTripId, next, context)

  const setQuantity = (line: LocalLine, quantity: number) => {
    if (quantity < 1) return remove(line)
    command({
      kind: "setQuantity",
      commandId: newClientId(),
      clientLineId: line.clientLineId,
      quantity,
    })
  }
  const remove = (line: LocalLine) => {
    command({
      kind: "remove",
      commandId: newClientId(),
      clientLineId: line.clientLineId,
    })
    setNotice({
      id: Date.now(),
      text: `Removed ${productName(line.product)}`,
      undo: () =>
        command({
          kind: "restore",
          commandId: newClientId(),
          clientLineId: line.clientLineId,
        }),
    })
  }

  const addKnown = (entry: CatalogEntry, quantity: number) => {
    const clientLineId = newClientId()
    command(
      {
        kind: "add",
        commandId: newClientId(),
        clientLineId,
        quantity,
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
      },
      {
        product: entry,
        knownPriceMinor: entry.latestPrice?.priceMinor ?? null,
      },
    )
    flash(clientLineId)
    setNotice({
      id: Date.now(),
      text: `Added ${productName(entry)}`,
      undo: () =>
        command({ kind: "remove", commandId: newClientId(), clientLineId }),
    })
  }

  const read = async (code: string) => {
    if (known || unknown) return
    const result = resolveScan(code, trip.lines, entries)
    if (result.kind === "inCart") {
      const line = result.line
      command({
        kind: "increment",
        commandId: newClientId(),
        clientLineId: line.clientLineId,
        by: 1,
      })
      flash(line.clientLineId)
      setNotice({
        id: Date.now(),
        text: `${productName(line.product)} is now ${line.quantity + 1}`,
        undo: () =>
          command({
            kind: "increment",
            commandId: newClientId(),
            clientLineId: line.clientLineId,
            by: -1,
          }),
      })
      return
    }
    if (result.kind === "known") {
      setKnownQty(1)
      setKnown(result.entry)
      return
    }
    // Not in the phone's price book: ask the server if there is signal.
    if (serverMallId) {
      try {
        const found = await Promise.race([
          client.shopping.products.lookup.query({
            barcode: result.barcode,
            mallId: serverMallId,
          }),
          new Promise<null>((resolve) =>
            setTimeout(() => resolve(null), 4_000),
          ),
        ])
        if (found?.product) {
          const entry: CatalogEntry = {
            productId: found.product.id,
            clientProductId: found.product.clientProductId,
            barcode: found.product.barcode,
            name: found.product.name,
            photoId: found.product.photoId,
            localPhotoId: null,
            latestPrice: found.latestPrice
              ? {
                  priceMinor: found.latestPrice.priceMinor,
                  observedAt: new Date(
                    found.latestPrice.observedAt,
                  ).toISOString(),
                  source: found.latestPrice.source,
                }
              : null,
          }
          rememberLocalProduct(scopeKey, entry)
          setKnownQty(1)
          setKnown(entry)
          return
        }
      } catch {
        // No signal: treat it as new; the server merges a known barcode.
      }
    }
    setUnknown(result.barcode)
  }

  const captured = async (photo: CapturedPhoto) => {
    const barcode = camera?.barcode ?? null
    setCamera(null)
    try {
      const localPhotoId = await retainShoppingPhoto(scopeKey, photo)
      setScanning(false)
      router.push(
        shoppingAddItemHref({ localTripId, localPhotoId, barcode }) as never,
      )
    } catch (error) {
      setPhotoError(
        error instanceof Error
          ? error.message
          : "The photo could not be saved.",
      )
    }
  }
  const chooseFromLibrary = async () => {
    const barcode = camera?.barcode ?? null
    setCamera(null)
    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: false,
      mediaTypes: ["images"],
      quality: 0.8,
    })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return
    setCamera({ barcode })
    await captured({
      uri: asset.uri,
      mimeType: asset.mimeType ?? "image/jpeg",
      width: asset.width,
      height: asset.height,
    })
  }

  const finish = async () => {
    setFinishError("")
    if (!lines.length) return
    if (waiting || !serverTripId) {
      setFinishing("syncing")
      await syncShoppingNow()
    }
    setFinishing("idle")
    // Read the latest queue after the sync round, not this render's.
    const latest = readScope(scopeKey)
    if (
      !latest.trips[localTripId]?.serverTripId ||
      latest.queue.some(
        (op) => op.kind !== "createMall" && op.localTripId === localTripId,
      )
    ) {
      setFinishError(
        "Some changes are still on this phone. Connect to the internet, then finish.",
      )
      return
    }
    setFinishing("open")
  }

  const offline = syncStatus === "offline" && waiting > 0
  const pill = waiting ? (
    <StatusPill
      label={offline ? `Offline · ${waiting} waiting` : `${waiting} waiting`}
      tone="warn"
    />
  ) : null
  const totalSub = `${summary.itemCount} item${summary.itemCount === 1 ? "" : "s"}${
    summary.missingPriceLineCount
      ? ` · ${summary.missingPriceLineCount} without price`
      : ""
  }`

  const lineList = lines.length ? (
    <View>
      {lines.map((line, index) => (
        <CartLineRow
          currencyCode={currencyCode}
          divider={index > 0}
          highlighted={highlight === line.clientLineId}
          key={line.clientLineId}
          line={line}
          localUri={photoUri(line.product.localPhotoId)}
          onPress={() => setLineId(line.clientLineId)}
          onQuantity={(next) => setQuantity(line, next)}
        />
      ))}
    </View>
  ) : (
    <FlatEmpty
      icon="BarcodeScan"
      message="Tap Scan and point at the barcode of the first item you pick."
      title="Nothing in the cart yet"
    />
  )

  const banners = (
    <>
      {offline ? (
        <FlatBanner icon="WifiOff" tone="warn">
          {`You're offline. ${waiting} change${waiting === 1 ? " is" : "s are"} saved on this phone and will send when you're back.`}
        </FlatBanner>
      ) : null}
      {trip.syncError ? (
        <FlatBanner icon="TriangleAlert" tone="danger">
          {`This trip couldn't sync. ${trip.syncError}`}
        </FlatBanner>
      ) : null}
      {scope.notices.length ? (
        <FlatBanner
          action={
            <ActionButton
              onPress={() => dismissNotices(scopeKey)}
              size="sm"
              variant="ghost"
            >
              Dismiss
            </ActionButton>
          }
          icon="TriangleAlert"
          tone="warn"
        >
          {`Some changes weren't saved.\n${scope.notices.join("\n")}`}
        </FlatBanner>
      ) : null}
      {photoError ? (
        <FlatBanner icon="AlertCircle" tone="danger">
          {photoError}
        </FlatBanner>
      ) : null}
    </>
  )

  const sheets = (
    <>
      <KnownItemSheet
        currencyCode={currencyCode}
        entry={known}
        localUri={photoUri(known?.localPhotoId ?? null)}
        now={now}
        onAdd={() => {
          if (known) addKnown(known, knownQty)
          setKnown(null)
        }}
        onCancel={() => setKnown(null)}
        onQuantity={(next) => setKnownQty(Math.max(1, next))}
        onShelfPrice={() => {
          const entry = known
          setKnown(null)
          if (!entry) return
          setScanning(false)
          router.push(
            shoppingShelfPriceHref({
              localTripId,
              productKey: catalogEntryKey(entry),
              quantity: knownQty,
            }) as never,
          )
        }}
        quantity={knownQty}
      />
      <UnknownItemSheet
        barcode={unknown}
        onAdd={() => {
          const barcode = unknown
          setUnknown(null)
          setCamera({ barcode })
        }}
        onCancel={() => setUnknown(null)}
      />
      <LineSheet
        currencyCode={currencyCode}
        line={selectedLine}
        localUri={photoUri(selectedLine?.product.localPhotoId ?? null)}
        onClose={() => setLineId(null)}
        onPrice={() => {
          const line = selectedLine
          setLineId(null)
          if (!line) return
          router.push(
            shoppingShelfPriceHref({
              localTripId,
              clientLineId: line.clientLineId,
            }) as never,
          )
        }}
        onQuantity={(next) => {
          if (selectedLine) setQuantity(selectedLine, Math.max(1, next))
        }}
        onRemove={() => {
          if (selectedLine) remove(selectedLine)
          setLineId(null)
        }}
      />
      <DockedPhotoCamera
        onCapture={(photo) => void captured(photo)}
        onChoosePhoto={() => void chooseFromLibrary()}
        onClose={() => setCamera(null)}
        open={Boolean(camera)}
      />
      {serverTripId ? (
        <FinishShoppingSheet
          cartTotalMinor={summary.pricedTotalMinor}
          currencyCode={currencyCode}
          itemCount={summary.itemCount}
          missingCount={summary.missingPriceLineCount}
          onClose={() => setFinishing("idle")}
          open={finishing === "open"}
          tripId={serverTripId}
        />
      ) : null}
    </>
  )

  const back = () =>
    router.canGoBack() ? router.back() : router.replace("/shopping" as never)

  if (scanning)
    return (
      <View style={{ backgroundColor: colors.surface, flex: 1 }}>
        <View style={{ flex: 1, paddingTop: insets.top + 8 }}>
          <View className="flex-row items-end justify-between gap-3 px-[18px] pb-3">
            <View className="min-w-0 flex-1">
              <Text
                className="text-[14px] font-bold [-rn-line-height:20] text-muted-foreground"
                numberOfLines={1}
              >
                {trip.mallName}
              </Text>
              <Text
                className="text-[26px] font-extrabold tracking-[-0.8px] tabular-nums [-rn-line-height:32] text-foreground"
                numberOfLines={1}
              >
                {formatShoppingMinor(summary.pricedTotalMinor, currencyCode)}
              </Text>
            </View>
            <Text
              className="pb-1 text-[14px] font-bold text-muted-foreground"
              numberOfLines={1}
            >
              {totalSub}
            </Text>
          </View>
          <View style={{ backgroundColor: colors.line, height: 1 }} />
          <ScrollView contentContainerStyle={{ gap: 0, paddingBottom: 16 }}>
            {banners}
            {lineList}
          </ScrollView>
        </View>
        <NativeView style={{ height: "50%" }}>
          <Suspense
            fallback={
              <View className="flex-1 items-center justify-center bg-card">
                <Text className="text-[15px] text-muted-foreground">
                  Opening camera…
                </Text>
              </View>
            }
          >
            <DockedBarcodeScanner
              onClose={() => setScanning(false)}
              onRead={(code) => void read(code)}
              paused={Boolean(known || unknown || camera)}
            />
          </Suspense>
          <UndoBar notice={notice} onDone={dismissNotice} top={8} />
        </NativeView>
        {sheets}
      </View>
    )

  return (
    <View style={{ backgroundColor: colors.surface, flex: 1 }}>
      <ShoppingScreen
        closeLabel="Back to trips"
        flush
        footer={
          <View className="flex-row gap-2.5">
            <View className="flex-1">
              <ActionButton
                icon="Package"
                onPress={() =>
                  router.push(
                    `/shopping/no-barcode?trip=${encodeURIComponent(localTripId)}` as never,
                  )
                }
                testID="shopping-no-barcode"
                variant="outline"
              >
                No barcode
              </ActionButton>
            </View>
            <View className="flex-[1.4]">
              <ActionButton
                icon="BarcodeScan"
                onPress={() => {
                  setPhotoError("")
                  setScanning(true)
                }}
                testID="shopping-scan"
                tone="gold"
              >
                Scan
              </ActionButton>
            </View>
          </View>
        }
        onClose={back}
        sub={offline ? `Offline · ${waiting} waiting` : undefined}
        testID="shopping-cart"
        title={trip.mallName}
      >
        <FlatTotal
          amount={formatShoppingMinor(summary.pricedTotalMinor, currencyCode)}
          label="Cart total"
          sub={totalSub}
          trailing={pill}
        />
        {banners}
        {lineList}
        {lines.length ? (
          <View style={{ gap: 10, paddingHorizontal: 18, paddingTop: 18 }}>
            {finishError ? (
              <FlatBanner icon="TriangleAlert" tone="warn">
                {`Not ready to finish. ${finishError}`}
              </FlatBanner>
            ) : null}
            <ActionButton
              icon="Receipt"
              isLoading={finishing === "syncing"}
              loadingLabel="Saving the cart"
              onPress={() => void finish()}
              testID="shopping-finish"
              variant="outline"
            >
              Finish shopping
            </ActionButton>
          </View>
        ) : null}
      </ShoppingScreen>
      <UndoBar
        bottom={insets.bottom + 76}
        notice={notice}
        onDone={dismissNotice}
      />
      {sheets}
    </View>
  )
}
