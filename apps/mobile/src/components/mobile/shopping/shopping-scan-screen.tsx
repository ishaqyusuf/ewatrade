import { ActionButton } from "@/components/mobile/action-button"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { LAGOON } from "@/lib/brand-theme"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useQueryClient } from "@tanstack/react-query"
import { CameraView, scanFromURLAsync, useCameraPermissions } from "expo-camera"
import { File } from "expo-file-system"
import * as Haptics from "expo-haptics"
import { LinearGradient } from "expo-linear-gradient"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  AppState,
  Linking,
  View as NativeView,
  Platform,
  StyleSheet,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  type ShoppingScanProblem,
  shoppingErrorCode,
  shoppingScanProblem,
  shoppingTokenFromText,
} from "./shopping-errors"
import { ShoppingJoinSheet } from "./shopping-join-sheet"
import { ShoppingPasteLink } from "./shopping-paste-link"

export type ResolvedShoppingCode = RouterOutputs["shopping"]["codes"]["resolve"]

type Phase =
  | { kind: "scanning" }
  | { kind: "paste" }
  | { kind: "checking"; token: string }
  | { kind: "join"; token: string; code: ResolvedShoppingCode }
  | { kind: "problem"; problem: ShoppingScanProblem; token: string | null }

const RETICLE = 236

/** The shopper app's route that opens a shop from its code (guest + follow). */
export function shopOpenHref(token: string) {
  return `/shop/open?token=${encodeURIComponent(token)}`
}

/**
 * Scan-to-join (Workshop mobile/shopping-scan-to-join, 02 Camera first): a
 * full-screen QR camera opened from the login screen. A read is checked with
 * the server, then the join sheet opens over the frozen camera. With
 * `initialToken` (a link opened from WhatsApp or the phone's camera) it skips
 * the camera and checks that code straight away.
 */
export function ShoppingScanScreen({
  initialToken,
}: {
  initialToken?: string
}) {
  const router = useRouter()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const { colorScheme } = useColorScheme()
  const onCamera = GREEN_TILL_THEME[colorScheme].cream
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
  const [ready, setReady] = useState(false)
  const [reading, setReading] = useState(false)
  const camera = useRef<CameraView>(null)
  const mounted = useRef(true)
  const asked = useRef(false)
  // The camera is only part of the flow when the person opened the scanner.
  const [cameraFlow, setCameraFlow] = useState(!initialToken)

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

  // First open asks for the camera straight away (the system dialog).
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
        const code = await queryClient.fetchQuery(
          trpc.shopping.codes.resolve.queryOptions(
            { token },
            { retry: false, staleTime: 0 },
          ),
        )
        if (!mounted.current) return
        // A shop's own code: the shopper app opens that shop instead.
        if (code.shop) {
          router.replace(shopOpenHref(token) as never)
          return
        }
        if (!code.joinable) {
          setPhase({
            kind: "problem",
            token,
            problem: shoppingScanProblem({
              kind: "not-joinable",
              businessName: code.business.name,
            }),
          })
          return
        }
        setPhase({ kind: "join", token, code })
      } catch (error) {
        if (!mounted.current) return
        if (shoppingErrorCode(error) === "CODE_WRONG_KIND") {
          router.replace(shopOpenHref(token) as never)
          return
        }
        setPhase({
          kind: "problem",
          token,
          problem: shoppingScanProblem({ kind: "error", error }),
        })
      }
    },
    [queryClient, router, trpc],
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
        problem: shoppingScanProblem({ kind: "not-ewatrade" }),
      })
      return
    }
    void check(token)
  }

  const readPhoto = async () => {
    if (!ready || !camera.current || reading || phase.kind !== "scanning")
      return
    setReading(true)
    let uri: string | undefined
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.5 })
      uri = photo?.uri
      if (!uri || !mounted.current) return
      const [first] = await scanFromURLAsync(uri, ["qr"])
      if (!mounted.current) return
      if (first?.data) read(first.data)
    } catch {
      /* The live scanner keeps running. */
    } finally {
      if (uri) {
        try {
          new File(uri).delete()
        } catch {
          /* Temporary scanner image only. */
        }
      }
      if (mounted.current) setReading(false)
    }
  }

  const close = () => {
    if (router.canGoBack()) router.back()
    else router.replace("/login")
  }

  const scanAgain = () => {
    setCameraFlow(true)
    setPhase({ kind: "scanning" })
  }

  if (phase.kind === "paste")
    return (
      <ShoppingPasteLink
        onBack={scanAgain}
        onSubmit={(token) => {
          // A pasted link leaves the camera flow, so its result (or the join
          // sheet) isn't hidden behind "Camera is off".
          setCameraFlow(false)
          void check(token)
        }}
      />
    )

  const granted = permission?.granted === true
  // Undetermined is still "asking" (the system dialog is up), not refused.
  const refused =
    cameraFlow &&
    permission !== null &&
    !permission.granted &&
    permission.status !== "undetermined"
  const showCamera = cameraFlow && granted && foreground
  const problem = phase.kind === "problem" ? phase.problem : null
  const tone =
    phase.kind === "checking" || phase.kind === "join"
      ? colors.primary
      : problem
        ? colors.destructive
        : onCamera

  return (
    <NativeView style={styles.root}>
      {showCamera ? (
        <CameraView
          ref={camera}
          active={phase.kind === "scanning"}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          enableTorch={torch}
          facing="back"
          mode="picture"
          onBarcodeScanned={
            phase.kind === "scanning" && !reading
              ? ({ data }) => read(data)
              : undefined
          }
          onCameraReady={() => setReady(true)}
          onMountError={() => setReady(false)}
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
        <RoundButton color={onCamera} icon="X" label="Close" onPress={close} />
        {showCamera && phase.kind === "scanning" ? (
          <View className="flex-row gap-2.5">
            <RoundButton
              color={onCamera}
              disabled={!ready}
              icon={torch ? "FlashOff" : "Flashlight"}
              label={torch ? "Turn off flashlight" : "Turn on flashlight"}
              onPress={() => setTorch((on) => !on)}
            />
            {Platform.OS === "android" ? (
              <RoundButton
                color={onCamera}
                disabled={!ready || reading}
                icon="Camera"
                label="Take photo to read code"
                onPress={readPhoto}
              />
            ) : null}
          </View>
        ) : null}
      </NativeView>

      {cameraFlow && !refused ? <Reticle color={tone} /> : null}

      {phase.kind === "join" ? null : (
        <CameraFoot bottom={insets.bottom}>
          {refused ? (
            <FootMessage
              body="Turn it on in Settings, or paste the link you were sent."
              icon="CameraOff"
              iconColor={CAMERA_TONE.rose}
              onPaste={() => setPhase({ kind: "paste" })}
              onPrimary={() =>
                permission?.canAskAgain
                  ? void requestPermission().catch(() => {})
                  : void Linking.openSettings()
              }
              primaryLabel={
                permission?.canAskAgain ? "Allow camera" : "Open Settings"
              }
              title="Camera is off"
            />
          ) : problem ? (
            <FootMessage
              body={problem.body}
              icon={PROBLEM_ICON[problem.kind]}
              iconColor={CAMERA_TONE[PROBLEM_TONE[problem.kind]]}
              onPaste={() => setPhase({ kind: "paste" })}
              onPrimary={() => {
                if (
                  problem.action === "retry" &&
                  phase.kind === "problem" &&
                  phase.token
                )
                  void check(phase.token)
                else scanAgain()
              }}
              primaryLabel={
                problem.action === "retry" ? "Try again" : "Scan again"
              }
              title={problem.title}
            />
          ) : phase.kind === "checking" ? (
            <>
              <View className="flex-row items-center gap-2">
                <ActivityIndicator color={LAGOON.light.paper} size="small" />
                <Text className="text-[22px] font-extrabold tracking-[-0.2px] [-rn-line-height:28] text-on-camera">
                  Checking the code…
                </Text>
              </View>
              <Text className="text-[15px] [-rn-line-height:22] text-on-camera/80">
                This takes a second.
              </Text>
            </>
          ) : phase.kind === "scanning" ? (
            <>
              <Text
                accessibilityRole="header"
                className="text-[22px] font-extrabold tracking-[-0.2px] [-rn-line-height:28] text-on-camera"
              >
                {reading ? "Reading the photo…" : "Scan a code"}
              </Text>
              <Text className="mb-2.5 text-[15px] [-rn-line-height:22] text-on-camera/80">
                A shop’s code on its banner or counter, or the access code a
                business gave you.
              </Text>
              <GhostButton onPress={() => setPhase({ kind: "paste" })} solo />
            </>
          ) : null}
        </CameraFoot>
      )}

      {phase.kind === "join" ? (
        <ShoppingJoinSheet
          code={phase.code}
          token={phase.token}
          onCancel={() => (cameraFlow ? scanAgain() : close())}
        />
      ) : null}
    </NativeView>
  )
}

const PROBLEM_ICON: Record<ShoppingScanProblem["kind"], IconKeys> = {
  busy: "Clock",
  disabled: "Store",
  invalid: "TriangleAlert",
  offline: "WifiOff",
  other: "TriangleAlert",
  revoked: "Ban",
}
/** Icon tone per problem, over the dark camera fade. */
const PROBLEM_TONE: Record<
  ShoppingScanProblem["kind"],
  keyof typeof CAMERA_TONE
> = {
  busy: "warn",
  disabled: "sky",
  invalid: "rose",
  offline: "warn",
  other: "rose",
  revoked: "warn",
}
const CAMERA_TONE = {
  rose: LAGOON.dark.due,
  sky: LAGOON.dark.blue,
  warn: LAGOON.dark.partial,
}

/** Dark fade at the bottom of the camera that carries the words and actions. */
function CameraFoot({
  bottom,
  children,
}: {
  bottom: number
  children: React.ReactNode
}) {
  return (
    <NativeView pointerEvents="box-none" style={styles.bottom}>
      <LinearGradient
        colors={["rgba(5,7,11,0)", "rgba(5,7,11,0.88)", "rgba(5,7,11,0.88)"]}
        locations={[0, 0.38, 1]}
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      />
      <NativeView
        accessibilityLiveRegion="polite"
        style={{
          gap: 6,
          paddingBottom: bottom + 24,
          paddingHorizontal: 20,
          paddingTop: 60,
        }}
      >
        {children}
      </NativeView>
    </NativeView>
  )
}

function FootMessage({
  body,
  icon,
  iconColor,
  onPaste,
  onPrimary,
  primaryLabel,
  title,
}: {
  body: string
  icon: IconKeys
  iconColor: string
  onPaste: () => void
  onPrimary: () => void
  primaryLabel: string
  title: string
}) {
  return (
    <>
      <View className="flex-row items-start gap-2">
        <View className="mt-[3px]">
          <Icon className="size-[22px]" color={iconColor} name={icon} />
        </View>
        <Text
          accessibilityRole="header"
          className="min-w-0 flex-1 text-[22px] font-extrabold tracking-[-0.2px] [-rn-line-height:28] text-on-camera"
        >
          {title}
        </Text>
      </View>
      <Text className="mb-2.5 text-[15px] [-rn-line-height:22] text-on-camera/80">
        {body}
      </Text>
      <View className="flex-row items-center gap-2.5">
        <GhostButton onPress={onPaste} />
        <View className="flex-1">
          <ActionButton onPress={onPrimary} tone="gold">
            {primaryLabel}
          </ActionButton>
        </View>
      </View>
    </>
  )
}

/** Translucent "Paste a link" button over the camera. */
function GhostButton({
  onPress,
  solo = false,
}: {
  onPress: () => void
  solo?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      className={
        solo
          ? "min-h-11 flex-row items-center gap-2 self-start rounded-full bg-on-camera/15 px-4"
          : "min-h-[50px] flex-row items-center gap-2 rounded-[14px] bg-on-camera/15 px-4"
      }
      haptic
      onPress={onPress}
    >
      <Icon className="size-[17px]" color={LAGOON.light.paper} name="Link" />
      <Text className="text-[15px] font-bold text-on-camera">Paste a link</Text>
    </Pressable>
  )
}

function RoundButton({
  color,
  disabled,
  icon,
  label,
  onPress,
}: {
  color: string
  disabled?: boolean
  icon: IconKeys
  label: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      className="size-12 items-center justify-center rounded-full bg-overlay"
      disabled={disabled}
      haptic
      onPress={onPress}
    >
      <Icon className="size-[22px]" color={color} name={icon} />
    </Pressable>
  )
}

function Reticle({ color }: { color: string }) {
  const arm = 34
  const width = 4
  const corner = (position: object, sides: object) => (
    <NativeView
      style={[
        styles.corner,
        { width: arm, height: arm, borderColor: color },
        position,
        sides,
      ]}
    />
  )
  return (
    <NativeView pointerEvents="none" style={styles.reticleWrap}>
      <NativeView style={{ width: RETICLE, height: RETICLE }}>
        {corner(
          { top: 0, left: 0, borderTopLeftRadius: 18 },
          { borderTopWidth: width, borderLeftWidth: width },
        )}
        {corner(
          { top: 0, right: 0, borderTopRightRadius: 18 },
          { borderTopWidth: width, borderRightWidth: width },
        )}
        {corner(
          { bottom: 0, left: 0, borderBottomLeftRadius: 18 },
          { borderBottomWidth: width, borderLeftWidth: width },
        )}
        {corner(
          { bottom: 0, right: 0, borderBottomRightRadius: 18 },
          { borderBottomWidth: width, borderRightWidth: width },
        )}
      </NativeView>
    </NativeView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: LAGOON.fixed.camera },
  freeze: { backgroundColor: LAGOON.fixed.cameraDim },
  top: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  reticleWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  corner: { position: "absolute" },
  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
})
