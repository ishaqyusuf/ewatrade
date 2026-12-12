import { ActionButton } from "@/components/mobile/action-button"
import {
  shoppingErrorCode,
  shoppingTokenFromText,
} from "@/components/mobile/shopping/shopping-errors"
import { ShoppingPasteLink } from "@/components/mobile/shopping/shopping-paste-link"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { LAGOON } from "@/lib/brand-theme"
import { useTRPC } from "@/trpc/client"
import { useQueryClient } from "@tanstack/react-query"
import { CameraView, useCameraPermissions } from "expo-camera"
import * as Haptics from "expo-haptics"
import { LinearGradient } from "expo-linear-gradient"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  AppState,
  Linking,
  View as NativeView,
  StyleSheet,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { shopperErrorMessage } from "./shopper-format"
import { useShopOpener } from "./use-shop-opener"

type Phase =
  | { kind: "scanning" }
  | { kind: "paste" }
  | { kind: "checking"; token: string }
  | { kind: "problem"; title: string; body: string; token: string | null }

const RETICLE = 236
const ON_CAMERA = LAGOON.light.paper

/**
 * Scan a shop's code (Workshop shopper-app 01, "Scan the shop's code"):
 * full camera; a read opens the shop (guest start + follow). With
 * `initialToken` (a shop link from WhatsApp or the phone's camera) it skips
 * the camera.
 */
export function ShopScanScreen({
  initialToken,
  navigation = "replace",
}: {
  initialToken?: string
  navigation?: "replace" | "push"
}) {
  const router = useRouter()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const insets = useSafeAreaInsets()
  const opener = useShopOpener({
    source: "SCAN",
    navigation,
    onCancel: () =>
      setPhase(cameraFlow ? { kind: "scanning" } : { kind: "paste" }),
  })
  const [permission, requestPermission, refreshPermission] =
    useCameraPermissions()
  const [foreground, setForeground] = useState(
    AppState.currentState === "active",
  )
  const [phase, setPhase] = useState<Phase>(
    initialToken
      ? { kind: "checking", token: initialToken }
      : { kind: "scanning" },
  )
  const [torch, setTorch] = useState(false)
  const cameraFlow = !initialToken
  const mounted = useRef(true)
  const asked = useRef(false)

  useEffect(() => {
    mounted.current = true
    const listener = AppState.addEventListener("change", (state) => {
      setForeground(state === "active")
      if (state === "active") void refreshPermission()
    })
    return () => {
      mounted.current = false
      listener.remove()
    }
  }, [refreshPermission])

  useEffect(() => {
    if (!cameraFlow || !permission || permission.granted || asked.current)
      return
    if (permission.status !== "undetermined" || !permission.canAskAgain) return
    asked.current = true
    void requestPermission().catch(() => {})
  }, [cameraFlow, permission, requestPermission])

  const check = useCallback(
    async (token: string) => {
      setPhase({ kind: "checking", token })
      try {
        const shop = await queryClient.fetchQuery(
          trpc.shop.resolve.queryOptions(
            { token },
            { retry: false, staleTime: 0 },
          ),
        )
        if (!mounted.current) return
        await opener.open(shop)
        // Guest: the age sheet is up over the frozen camera.
      } catch (cause) {
        if (!mounted.current) return
        const code = shoppingErrorCode(cause)
        setPhase({
          kind: "problem",
          token: code === "CODE_WRONG_KIND" ? null : token,
          title:
            code === "CODE_WRONG_KIND"
              ? "This isn’t a shop’s code"
              : code === "SHOP_NOT_AVAILABLE"
                ? "This shop isn’t open in the app yet"
                : "We couldn’t open this shop",
          body:
            code === "CODE_WRONG_KIND"
              ? "It’s a private access code a business gives its staff. Scan the code at the shop’s entrance or counter."
              : shopperErrorMessage(
                  cause,
                  "Check your connection and try again.",
                ),
        })
      }
    },
    [opener, queryClient, trpc],
  )

  const started = useRef(false)
  useEffect(() => {
    if (!initialToken || started.current) return
    started.current = true
    void check(initialToken)
  }, [check, initialToken])

  const read = (data: string) => {
    if (phase.kind !== "scanning" || AppState.currentState !== "active") return
    void Haptics.selectionAsync().catch(() => {})
    const token = shoppingTokenFromText(data)
    if (!token) {
      setPhase({
        kind: "problem",
        token: null,
        title: "This isn’t an ẸwáTrade code",
        body: "Look for the ẸwáTrade code on the shop’s poster at the entrance or the counter.",
      })
      return
    }
    void check(token)
  }

  const close = () => {
    if (router.canGoBack()) router.back()
    else router.replace("/shop" as never)
  }

  if (phase.kind === "paste")
    return (
      <ShoppingPasteLink
        onBack={() => setPhase({ kind: "scanning" })}
        onSubmit={(token) => void check(token)}
      />
    )

  const granted = permission?.granted === true
  const refused =
    cameraFlow &&
    permission !== null &&
    !permission.granted &&
    permission.status !== "undetermined"
  const showCamera = cameraFlow && granted && foreground

  return (
    <NativeView style={styles.root} testID="shop-scan">
      {showCamera ? (
        <CameraView
          active={phase.kind === "scanning"}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          enableTorch={torch}
          facing="back"
          onBarcodeScanned={
            phase.kind === "scanning" ? ({ data }) => read(data) : undefined
          }
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {phase.kind !== "scanning" && showCamera ? (
        <NativeView
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.freeze]}
        />
      ) : null}
      <NativeView
        pointerEvents="box-none"
        style={[styles.top, { paddingTop: insets.top + 8 }]}
      >
        <RoundButton icon="X" label="Close" onPress={close} />
        {showCamera && phase.kind === "scanning" ? (
          <RoundButton
            icon={torch ? "FlashOff" : "Flashlight"}
            label={torch ? "Turn off flashlight" : "Turn on flashlight"}
            onPress={() => setTorch((on) => !on)}
          />
        ) : null}
      </NativeView>
      {cameraFlow && !refused ? (
        <NativeView pointerEvents="none" style={styles.reticleWrap}>
          <NativeView
            style={[
              styles.reticle,
              {
                borderColor:
                  phase.kind === "problem"
                    ? LAGOON.dark.due
                    : "rgba(255,255,255,0.9)",
              },
            ]}
          />
        </NativeView>
      ) : null}
      <NativeView pointerEvents="box-none" style={styles.bottom}>
        <LinearGradient
          colors={["rgba(5,7,11,0)", "rgba(5,7,11,0.88)", "rgba(5,7,11,0.88)"]}
          locations={[0, 0.38, 1]}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
        <NativeView
          accessibilityLiveRegion="polite"
          style={[styles.foot, { paddingBottom: insets.bottom + 18 }]}
        >
          {refused ? (
            <>
              <Title>Camera is off</Title>
              <Body>Turn it on in Settings, or paste the shop’s link.</Body>
              <ActionButton
                onPress={() =>
                  permission?.canAskAgain
                    ? void requestPermission().catch(() => {})
                    : void Linking.openSettings()
                }
                tone="gold"
              >
                {permission?.canAskAgain ? "Allow camera" : "Open Settings"}
              </ActionButton>
              <PasteButton onPress={() => setPhase({ kind: "paste" })} />
            </>
          ) : phase.kind === "problem" ? (
            <>
              <Title>{phase.title}</Title>
              <Body>{phase.body}</Body>
              <ActionButton
                onPress={() =>
                  phase.token
                    ? void check(phase.token)
                    : cameraFlow
                      ? setPhase({ kind: "scanning" })
                      : close()
                }
                tone="gold"
              >
                {phase.token
                  ? "Try again"
                  : cameraFlow
                    ? "Scan again"
                    : "Close"}
              </ActionButton>
              <PasteButton onPress={() => setPhase({ kind: "paste" })} />
            </>
          ) : phase.kind === "checking" ? (
            <NativeView style={styles.checking}>
              <ActivityIndicator color={ON_CAMERA} size="small" />
              <Title>Opening the shop…</Title>
            </NativeView>
          ) : (
            <>
              <Title>Scan the shop’s code</Title>
              <Body>It’s on the poster at the entrance or the counter.</Body>
              <PasteButton onPress={() => setPhase({ kind: "paste" })} />
            </>
          )}
        </NativeView>
      </NativeView>
      {opener.sheet}
    </NativeView>
  )
}

function Title({ children }: { children: string }) {
  return (
    <Text
      accessibilityRole="header"
      className="text-[22px] font-extrabold tracking-[-0.2px] [-rn-line-height:28] text-on-camera"
    >
      {children}
    </Text>
  )
}

function Body({ children }: { children: string }) {
  return (
    <Text className="mb-2 text-[15px] [-rn-line-height:22] text-on-camera/80">
      {children}
    </Text>
  )
}

function PasteButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-12 flex-row items-center justify-center gap-2 rounded-xl"
      haptic
      onPress={onPress}
      rippleColor="foreground"
    >
      <Icon className="size-[18px]" color={ON_CAMERA} name="Link" />
      <Text className="text-[16px] font-bold text-on-camera">
        Paste a shop link
      </Text>
    </Pressable>
  )
}

function RoundButton({
  icon,
  label,
  onPress,
}: {
  icon: IconKeys
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      className="size-12 items-center justify-center rounded-full bg-camera/45"
      haptic
      onPress={onPress}
    >
      <Icon className="size-[22px]" color={ON_CAMERA} name={icon} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { backgroundColor: LAGOON.fixed.camera, flex: 1 },
  freeze: { backgroundColor: LAGOON.fixed.cameraFreeze },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    left: 0,
    paddingHorizontal: 16,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 2,
  },
  reticleWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 120,
  },
  reticle: {
    borderRadius: 28,
    borderWidth: 3,
    height: RETICLE,
    width: RETICLE,
  },
  bottom: {
    bottom: 0,
    left: 0,
    minHeight: 260,
    position: "absolute",
    right: 0,
  },
  foot: { gap: 6, marginTop: "auto", paddingHorizontal: 22, paddingTop: 72 },
  checking: { alignItems: "center", flexDirection: "row", gap: 10 },
})
