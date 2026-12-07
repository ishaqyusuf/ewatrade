import { ActionButton } from "@/components/mobile/action-button"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useQueryClient } from "@tanstack/react-query"
import { CameraView, scanFromURLAsync, useCameraPermissions } from "expo-camera"
import { File } from "expo-file-system"
import * as Haptics from "expo-haptics"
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
        setPhase({
          kind: "problem",
          token,
          problem: shoppingScanProblem({ kind: "error", error }),
        })
      }
    },
    [queryClient, trpc],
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
        onSubmit={(token) => void check(token)}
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

      {!refused && !problem ? (
        <NativeView
          pointerEvents="none"
          style={[styles.title, { top: insets.top + 70 }]}
        >
          <Text className="text-center text-lg font-extrabold text-cream">
            Scan a code
          </Text>
        </NativeView>
      ) : null}

      {cameraFlow && !refused ? <Reticle color={tone} /> : null}

      <NativeView
        pointerEvents="box-none"
        style={[styles.bottom, { paddingBottom: insets.bottom + 16 }]}
      >
        {refused ? (
          <ProblemCard
            icon="CameraOff"
            iconClassName="bg-tint-rose"
            iconColorClassName="text-tint-rose-foreground"
            title="Camera is off for ẸwáTrade"
            body="Turn it on in Settings, or paste the link you were sent."
            primaryLabel={
              permission?.canAskAgain ? "Allow camera" : "Open Settings"
            }
            onPrimary={() =>
              permission?.canAskAgain
                ? void requestPermission().catch(() => {})
                : void Linking.openSettings()
            }
            onPaste={() => setPhase({ kind: "paste" })}
          />
        ) : problem ? (
          <ProblemCard
            icon={PROBLEM_ICON[problem.kind]}
            iconClassName={PROBLEM_TINT[problem.kind]}
            iconColorClassName={PROBLEM_TINT_FG[problem.kind]}
            title={problem.title}
            body={problem.body}
            primaryLabel={
              problem.action === "retry" ? "Try again" : "Scan again"
            }
            onPrimary={() => {
              if (
                problem.action === "retry" &&
                phase.kind === "problem" &&
                phase.token
              )
                void check(phase.token)
              else scanAgain()
            }}
            onPaste={() => setPhase({ kind: "paste" })}
          />
        ) : phase.kind === "checking" ? (
          <Pill>
            <ActivityIndicator color={onCamera} size="small" />
            <Text className="text-[13px] font-bold text-cream">
              Checking the code…
            </Text>
          </Pill>
        ) : phase.kind === "scanning" ? (
          <View className="items-center gap-3">
            <Pill>
              <Text className="text-[13px] font-bold text-cream">
                {reading ? "Reading the photo…" : "Point at the QR code"}
              </Text>
            </Pill>
            <Pressable
              accessibilityRole="button"
              className="min-h-11 flex-row items-center gap-2 rounded-full bg-overlay px-4"
              haptic
              onPress={() => setPhase({ kind: "paste" })}
            >
              <Icon className="size-[16px]" color={onCamera} name="Link" />
              <Text className="text-sm font-bold text-cream">Paste a link</Text>
            </Pressable>
          </View>
        ) : null}
      </NativeView>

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
const PROBLEM_TINT: Record<ShoppingScanProblem["kind"], string> = {
  busy: "bg-tint-amber",
  disabled: "bg-tint-sky",
  invalid: "bg-tint-rose",
  offline: "bg-tint-amber",
  other: "bg-tint-rose",
  revoked: "bg-tint-amber",
}
const PROBLEM_TINT_FG: Record<ShoppingScanProblem["kind"], string> = {
  busy: "text-tint-amber-foreground",
  disabled: "text-tint-sky-foreground",
  invalid: "text-tint-rose-foreground",
  offline: "text-tint-amber-foreground",
  other: "text-tint-rose-foreground",
  revoked: "text-tint-amber-foreground",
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

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <View className="min-h-9 flex-row items-center gap-2 rounded-full bg-overlay px-3.5">
      {children}
    </View>
  )
}

function ProblemCard({
  body,
  icon,
  iconClassName,
  iconColorClassName,
  onPaste,
  onPrimary,
  primaryLabel,
  title,
}: {
  body: string
  icon: IconKeys
  iconClassName: string
  iconColorClassName: string
  onPaste: () => void
  onPrimary: () => void
  primaryLabel: string
  title: string
}) {
  return (
    <View
      accessibilityLiveRegion="polite"
      className="w-full gap-4 rounded-[24px] bg-card p-4"
    >
      <View className="flex-row gap-3">
        <View
          className={`size-11 items-center justify-center rounded-2xl ${iconClassName}`}
        >
          <Icon className={`size-[20px] ${iconColorClassName}`} name={icon} />
        </View>
        <View className="min-w-0 flex-1 gap-1">
          <Text
            accessibilityRole="header"
            className="text-base font-extrabold [-rn-line-height:22] text-foreground"
          >
            {title}
          </Text>
          <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
            {body}
          </Text>
        </View>
      </View>
      <View className="flex-row gap-2.5">
        <View className="flex-1">
          <ActionButton variant="outline" onPress={onPaste}>
            Paste a link
          </ActionButton>
        </View>
        <View className="flex-1">
          <ActionButton onPress={onPrimary}>{primaryLabel}</ActionButton>
        </View>
      </View>
    </View>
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
  root: { flex: 1, backgroundColor: "#000" },
  freeze: { backgroundColor: "rgba(0,0,0,0.35)" },
  top: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
  },
  title: { position: "absolute", left: 0, right: 0 },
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
    alignItems: "center",
    paddingHorizontal: 16,
  },
})
