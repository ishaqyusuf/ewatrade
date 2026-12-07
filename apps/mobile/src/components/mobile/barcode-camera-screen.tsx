import { ActionButton } from "@/components/mobile/action-button"
import { EmptyState } from "@/components/mobile/empty-state"
import { RowDivider } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { useColorScheme } from "@/hooks/use-color"
import { barcodeScanValue, distinctScannedBarcodes } from "@/lib/barcode-scan"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import {
  type BarcodeType,
  CameraView,
  scanFromURLAsync,
  useCameraPermissions,
} from "expo-camera"
import { File } from "expo-file-system"
import * as Haptics from "expo-haptics"
import { useEffect, useRef, useState } from "react"
import { AppState, Linking, Platform, ScrollView, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

const BARCODE_TYPES: BarcodeType[] = [
  "ean13",
  "ean8",
  "upc_a",
  "upc_e",
  "code128",
  "code39",
  "code93",
  "itf14",
  "codabar",
  // QR text is only ever matched as an exact code; links are never opened.
  "qr",
]

export function BarcodeCameraScreen({
  onRead,
  onCancel,
  cancelLabel = "Type the barcode instead",
  instructions = "Point at one barcode",
}: {
  onRead: (code: string) => void
  onCancel: () => void
  cancelLabel?: string
  instructions?: string
}) {
  const [permission, requestPermission, refreshPermission] =
    useCameraPermissions()
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  )
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [choices, setChoices] = useState<string[]>([])
  const [torch, setTorch] = useState(false)
  const camera = useRef<CameraView>(null)
  const active = useRef(true)
  const accepted = useRef(false)
  const photoBusy = useRef(false)
  const insets = useSafeAreaInsets()
  useEffect(() => {
    active.current = true
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active")
      if (state === "active") void refreshPermission()
    })
    return () => {
      active.current = false
      listener.remove()
    }
  }, [refreshPermission])
  const accept = (data: string) => {
    if (
      !active.current ||
      accepted.current ||
      AppState.currentState !== "active"
    )
      return
    const code = barcodeScanValue(data)
    if (!code) {
      setError(
        "This code cannot be used. Try another barcode or type it manually.",
      )
      return
    }
    accepted.current = true
    onRead(code)
  }
  const takePhoto = async () => {
    if (!ready || !camera.current || photoBusy.current || accepted.current)
      return
    photoBusy.current = true
    setBusy(true)
    setError("")
    let uri: string | undefined
    try {
      // A low-quality JPEG still reads a sharp label and is a fraction of
      // the size; the photo is deleted right after the scan.
      const photo = await camera.current.takePictureAsync({ quality: 0.5 })
      uri = photo?.uri
      if (!uri || !active.current) return
      const codes = distinctScannedBarcodes(
        await scanFromURLAsync(uri, BARCODE_TYPES),
      )
      if (!active.current) return
      const [code] = codes
      if (codes.length === 1 && code) accept(code)
      else if (codes.length > 1) setChoices(codes)
      else
        setError(
          "No barcode found. Move closer, keep the label sharp, and try again.",
        )
    } catch {
      if (active.current)
        setError(
          "The barcode could not be read. Try again or type the code manually.",
        )
    } finally {
      if (uri) {
        try {
          new File(uri).delete()
        } catch {
          /* Temporary scanner image only. */
        }
      }
      photoBusy.current = false
      if (active.current) setBusy(false)
    }
  }
  const allowCamera = async () => {
    try {
      await requestPermission()
    } catch {
      if (active.current)
        setError(
          "Camera access is unavailable. You can type the barcode instead.",
        )
    }
  }
  const { colorScheme } = useColorScheme()
  // Icons on the camera read the light-on-camera colour, not theme tokens.
  const onCamera = GREEN_TILL_THEME[colorScheme].cream
  const round = "size-12 items-center justify-center rounded-full bg-overlay"
  return (
    <View className="flex-1 bg-background">
      <View className="flex-1 gap-3 px-4 pt-3">
        {error ? <StatusBanner tone="warning" message={error} /> : null}
        {!permission ? (
          <Skeleton className="flex-1 rounded-3xl" />
        ) : !permission.granted ? (
          <View className="flex-1 justify-center">
            <EmptyState
              actionLabel={
                permission.canAskAgain ? "Allow camera" : "Open camera settings"
              }
              actionProps={{
                icon: "Camera",
                onPress: permission.canAskAgain
                  ? allowCamera
                  : () => void Linking.openSettings(),
              }}
              icon="Camera"
              message="Or type the barcode yourself."
              title="Allow the camera to scan"
              variant="flat"
            />
          </View>
        ) : choices.length ? (
          <ScrollView contentContainerClassName="gap-3 pb-4">
            <Text
              accessibilityRole="header"
              className="px-1 text-base font-bold [-rn-line-height:22] text-foreground"
            >
              {`${choices.length} barcodes in view. Which one?`}
            </Text>
            <View className="rounded-[20px] bg-card shadow-sm">
              <View className="overflow-hidden rounded-[20px]">
                {choices.map((code, index) => (
                  <View key={code}>
                    {index > 0 ? <RowDivider position="top" /> : null}
                    <Pressable
                      accessibilityLabel={`Use barcode ${code}`}
                      accessibilityRole="button"
                      className="min-h-[56px] flex-row items-center gap-3 px-3.5 py-3"
                      haptic
                      onPress={() => accept(code)}
                    >
                      <Icon
                        className="size-[18px] text-muted-foreground"
                        name="BarcodeScan"
                      />
                      <Text className="min-w-0 flex-1 text-base font-bold tabular-nums [-rn-line-height:22] text-foreground">
                        {code}
                      </Text>
                      <Icon
                        className="size-[16px] text-muted-foreground"
                        name="ChevronRight"
                      />
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
            <ActionButton
              icon="RefreshCw"
              variant="outline"
              onPress={() => setChoices([])}
            >
              Scan again
            </ActionButton>
          </ScrollView>
        ) : foreground ? (
          // The camera takes the free height; controls float on it.
          <View className="min-h-[240px] flex-1 overflow-hidden rounded-3xl bg-overlay">
            <CameraView
              ref={camera}
              style={{ flex: 1 }}
              facing="back"
              mode="picture"
              enableTorch={torch}
              barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
              onBarcodeScanned={
                busy
                  ? undefined
                  : ({ data }) => {
                      if (!photoBusy.current) accept(data)
                    }
              }
              onCameraReady={() => setReady(true)}
              onMountError={() => {
                setReady(false)
                setError(
                  "The camera is unavailable. Type the barcode instead, or try again.",
                )
              }}
            />
            <View
              className="absolute inset-x-0 top-0 flex-row items-start justify-between p-3"
              pointerEvents="box-none"
            >
              <Pressable
                accessibilityLabel={
                  torch ? "Turn off flashlight" : "Turn on flashlight"
                }
                accessibilityRole="switch"
                accessibilityState={{ checked: torch, disabled: !ready }}
                className={round}
                disabled={!ready}
                haptic
                onPress={() => setTorch((on) => !on)}
              >
                <Icon
                  className="size-[22px]"
                  color={onCamera}
                  name={torch ? "FlashOff" : "Flashlight"}
                />
              </Pressable>
              {Platform.OS === "android" ? (
                <Pressable
                  accessibilityLabel="Take photo to read barcode"
                  accessibilityRole="button"
                  accessibilityState={{ busy, disabled: !ready || busy }}
                  className={round}
                  disabled={!ready || busy}
                  haptic
                  onPress={takePhoto}
                >
                  <Icon
                    className="size-[22px]"
                    color={onCamera}
                    name="Camera"
                  />
                </Pressable>
              ) : null}
            </View>
            <View
              className="absolute inset-x-0 bottom-0 items-center px-4 pb-4"
              pointerEvents="none"
            >
              <Text className="rounded-full bg-overlay px-3.5 py-1.5 text-center text-xs font-bold text-cream">
                {busy ? "Reading the photo…" : instructions}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
      <View className="px-4 pt-3" style={{ paddingBottom: insets.bottom + 12 }}>
        <ActionButton icon="Pencil" variant="outline" onPress={onCancel}>
          {cancelLabel}
        </ActionButton>
      </View>
    </View>
  )
}

// A code must leave the frame this long before it counts as a new scan, so
// holding the camera on one label adds it once, not on every frame.
const RESCAN_GAP_MS = 1_200

/**
 * Camera docked in the lower half of a screen for continuous scanning: each
 * read is handed over and the camera stays open until closed. Round controls
 * close it and toggle the flashlight.
 */
export function DockedBarcodeScanner({
  onRead,
  onClose,
  paused = false,
}: {
  onRead: (code: string) => void
  onClose: () => void
  /** True while a choice about the last read is open. */
  paused?: boolean
}) {
  const [permission, requestPermission, refreshPermission] =
    useCameraPermissions()
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  )
  const [torch, setTorch] = useState(false)
  const [error, setError] = useState("")
  const lastSeen = useRef(new Map<string, number>())
  const { colorScheme } = useColorScheme()
  // Icon reads only base theme tokens, so the light-on-camera colour is passed.
  const onCamera = GREEN_TILL_THEME[colorScheme].cream
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active")
      if (state === "active") void refreshPermission()
    })
    return () => listener.remove()
  }, [refreshPermission])
  const [unusable, setUnusable] = useState(false)
  useEffect(() => {
    if (!unusable) return
    const timer = setTimeout(() => setUnusable(false), 2_500)
    return () => clearTimeout(timer)
  }, [unusable])
  const seen = (data: string) => {
    if (paused || AppState.currentState !== "active") return
    const now = Date.now()
    const before = lastSeen.current.get(data)
    lastSeen.current.set(data, now)
    if (before !== undefined && now - before < RESCAN_GAP_MS) return
    const code = barcodeScanValue(data)
    // e.g. a multi-line text QR: say so instead of ignoring it silently.
    if (!code) {
      setUnusable(true)
      return
    }
    setUnusable(false)
    void Haptics.selectionAsync().catch(() => {})
    onRead(code)
  }
  const round = "size-12 items-center justify-center rounded-full bg-overlay"
  return (
    <View className="flex-1 overflow-hidden rounded-t-[24px] bg-overlay">
      {permission?.granted && foreground ? (
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
          onBarcodeScanned={({ data }) => seen(data)}
          onMountError={() =>
            setError("The camera is unavailable. Close it and search by name.")
          }
        />
      ) : (
        <View className="flex-1 items-center justify-center gap-4 px-6">
          <Text className="text-center text-sm text-cream">
            {!permission
              ? "Checking camera access…"
              : "Allow camera access to scan barcodes."}
          </Text>
          {permission && !permission.granted ? (
            <ActionButton
              onPress={
                permission.canAskAgain
                  ? () => void requestPermission().catch(() => {})
                  : () => void Linking.openSettings()
              }
            >
              {permission.canAskAgain ? "Allow camera" : "Open camera settings"}
            </ActionButton>
          ) : null}
        </View>
      )}
      <View
        className="absolute inset-x-0 top-0 flex-row items-start justify-between p-3"
        pointerEvents="box-none"
      >
        {permission?.granted ? (
          <Pressable
            accessibilityLabel={
              torch ? "Turn off flashlight" : "Turn on flashlight"
            }
            accessibilityRole="switch"
            accessibilityState={{ checked: torch }}
            className={round}
            disabled={!permission?.granted}
            haptic
            onPress={() => setTorch((on) => !on)}
          >
            <Icon
              className="size-[22px]"
              color={onCamera}
              name={torch ? "FlashOff" : "Flashlight"}
            />
          </Pressable>
        ) : (
          <View />
        )}
        <Pressable
          accessibilityLabel="Close scanner"
          accessibilityRole="button"
          className={round}
          haptic
          onPress={onClose}
        >
          <Icon className="size-[22px]" color={onCamera} name="X" />
        </Pressable>
      </View>
      {permission?.granted || error ? (
        <View
          className="absolute inset-x-0 bottom-0 items-center px-4 pb-4"
          pointerEvents="none"
        >
          <Text className="rounded-full bg-overlay px-3.5 py-1.5 text-xs font-bold text-cream">
            {error ||
              (unusable
                ? "That code isn't a product code. Try the item's barcode."
                : "Point at a barcode or QR code. Keep scanning to add more.")}
          </Text>
        </View>
      ) : null}
    </View>
  )
}
