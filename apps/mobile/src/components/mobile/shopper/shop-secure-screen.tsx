import { ActionButton } from "@/components/mobile/action-button"
import { AppleAuthButton } from "@/components/mobile/apple-auth-button"
import { AuthDivider, AuthMethodButton } from "@/components/mobile/auth-header"
import { FormField } from "@/components/mobile/form-field"
import { OtpInput } from "@/components/mobile/otp-input"
import { PhoneField } from "@/components/mobile/phone-field"
import {
  FlatBanner,
  FlatRow,
  FlatRows,
  FlatScreen,
  FlatSection,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { shoppingErrorCode } from "@/components/mobile/shopping/shopping-errors"
import { ShoppingFormScreen } from "@/components/mobile/shopping/shopping-form-screen"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { useAuthContext } from "@/hooks/use-auth"
import { useMobileAppleAuth } from "@/hooks/use-mobile-apple-auth"
import { useMobileGoogleAuth } from "@/hooks/use-mobile-google-auth"
import { type MobileSession, getSession, setSession } from "@/lib/session-store"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { getCountry, toInternationalPhone } from "@ewatrade/utils/countries"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { BackHandler, View } from "react-native"
import { moveCarts } from "./online-cart-store"
import { moveLocalOrders } from "./order-store"
import { shopperErrorMessage } from "./shopper-format"
import { ShopLogo } from "./shopper-parts"
import { useFollowedShops } from "./use-shopper"

type Channel = "email" | "phone"
type SignInSession = RouterOutputs["auth"]["signInMobilePassword"]
type Step =
  | { kind: "form" }
  | { kind: "exists" }
  | {
      kind: "code"
      purpose: "secure" | "signin"
      channel: Channel
      address: string
      password?: string
    }
  | { kind: "done"; id: string }

const RESEND_SECONDS = 60
const SHOP_HOME = "/shop"

/** The account's session (no business picked: it opens Shopping). */
function accountSession(session: SignInSession): MobileSession {
  return {
    accessProfile: { ...session.accessProfile, hasShops: true },
    expiresAt: new Date(session.expiresAt).toISOString(),
    token: session.token,
    profile: {
      id: session.profile.id,
      name: session.profile.name,
      email: session.profile.email,
      currencyCode: session.profile.currencyCode,
      status: session.profile.status ?? undefined,
    },
  }
}

/**
 * "Keep your shops" (Workshop shopper-app 01, group 6): a guest adds a
 * sign-in (WhatsApp, email, Google or Apple) so their shops and orders follow
 * them to a new phone. When the number or email already has an account, it
 * signs in to that account and moves this phone's shops and orders onto it.
 */
export function ShopSecureScreen() {
  const router = useRouter()
  const trpc = useTRPC()
  const auth = useAuthContext()
  const queryClient = useQueryClient()
  const colors = useFlatColors()
  const follows = useFollowedShops()
  const phoneAvailability = useQuery(
    trpc.auth.phoneOtpAvailability.queryOptions(undefined, { retry: false }),
  )
  const whatsAppOn = phoneAvailability.data?.enabled === true
  const [step, setStep] = useState<Step>({ kind: "form" })
  const [channel, setChannel] = useState<Channel>("phone")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [phone, setPhone] = useState("")
  const [country, setCountry] = useState("NG")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [signedIn, setSignedIn] = useState<MobileSession | null>(null)
  const guest = useRef(getSession())

  useEffect(() => {
    if (phoneAvailability.isSuccess && !whatsAppOn) setChannel("email")
  }, [phoneAvailability.isSuccess, whatsAppOn])

  const address =
    channel === "email"
      ? email.trim().toLowerCase()
      : toInternationalPhone(getCountry(country).dialCode, phone)

  const leave = useCallback(() => {
    if (signedIn) {
      auth.applyAuthenticatedSession(signedIn, SHOP_HOME)
      return
    }
    if (router.canGoBack()) router.back()
    else router.replace(SHOP_HOME as never)
  }, [auth, router, signedIn])

  const back = useCallback(() => {
    setError(null)
    if (step.kind === "code")
      setStep({ kind: step.purpose === "signin" ? "exists" : "form" })
    else if (step.kind === "exists") setStep({ kind: "form" })
    else leave()
  }, [leave, step])

  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (step.kind === "done") leave()
      else back()
      return true
    })
    return () => listener.remove()
  }, [back, leave, step.kind])

  const showDevCode = (code?: string | null) => {
    if (code)
      Toast.show(`Use ${code} as the code`, {
        duration: 8000,
        position: "top",
        type: "info",
      })
  }

  const secureStart = useMutation(trpc.shopping.secure.start.mutationOptions())
  const secureComplete = useMutation(
    trpc.shopping.secure.complete.mutationOptions(),
  )
  const secureGoogle = useMutation(
    trpc.shopping.secure.google.mutationOptions(),
  )
  const secureApple = useMutation(trpc.shopping.secure.apple.mutationOptions())
  const attachGuest = useMutation(
    trpc.shopping.secure.attachGuest.mutationOptions(),
  )
  const passwordSignIn = useMutation(
    trpc.auth.signInMobilePassword.mutationOptions(),
  )
  const requestEmailCode = useMutation(
    trpc.auth.requestMobileOwnerOtp.mutationOptions(),
  )
  const requestPhoneCode = useMutation(
    trpc.auth.requestPhoneOtp.mutationOptions(),
  )
  const verifyEmailCode = useMutation(
    trpc.auth.verifyMobileOwnerOtp.mutationOptions(),
  )
  const verifyPhoneCode = useMutation(
    trpc.auth.verifyPhoneOtp.mutationOptions(),
  )
  const verifyGoogle = useMutation(
    trpc.auth.verifyMobileGoogle.mutationOptions(),
  )

  const run = async (task: () => Promise<void>) => {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await task()
    } finally {
      setPending(false)
    }
  }

  const secured = (id: string) => {
    void queryClient.invalidateQueries({
      queryKey: trpc.shopping.secure.status.queryKey(),
    })
    setStep({ kind: "done", id })
  }

  /** Signed in to an existing account: move this phone's shops onto it. */
  const attach = async (session: SignInSession, id: string) => {
    const before = guest.current
    if (!before?.token)
      throw new Error("This phone has no guest shops to keep.")
    const next = accountSession(session)
    setSession(next)
    try {
      await attachGuest.mutateAsync({ guestToken: before.token })
    } catch (cause) {
      setSession(before)
      throw cause
    }
    moveLocalOrders(before.profile.id, next.profile.id)
    moveCarts(before.profile.id, next.profile.id)
    await queryClient.invalidateQueries()
    setSignedIn(next)
    setStep({ kind: "done", id })
  }

  const continueForm = () =>
    run(async () => {
      try {
        const sent = await secureStart.mutateAsync({ channel, address })
        showDevCode(sent.devCode)
        setStep({
          kind: "code",
          purpose: "secure",
          channel,
          address: sent.address,
          password: channel === "email" ? password : undefined,
        })
      } catch (cause) {
        if (shoppingErrorCode(cause) === "ACCOUNT_EXISTS") {
          setPassword("")
          setStep({ kind: "exists" })
          return
        }
        setError(
          shopperErrorMessage(cause, "We couldn’t send the code. Try again."),
        )
      }
    })

  const sendSignInCode = () =>
    run(async () => {
      try {
        if (channel === "email") {
          const sent = await requestEmailCode.mutateAsync({
            email: address,
            mode: "login",
          })
          showDevCode(sent.devCode)
        } else {
          const sent = await requestPhoneCode.mutateAsync({
            phone: address,
            mode: "login",
          })
          showDevCode(sent.devCode)
        }
        setStep({ kind: "code", purpose: "signin", channel, address })
      } catch (cause) {
        setError(
          shopperErrorMessage(cause, "We couldn’t send the code. Try again."),
        )
      }
    })

  const signInWithPassword = () =>
    run(async () => {
      let session: SignInSession
      try {
        session = await passwordSignIn.mutateAsync({ email: address, password })
      } catch {
        setError("Wrong password, or this email isn’t verified yet.")
        return
      }
      try {
        await attach(session, address)
      } catch (cause) {
        setError(
          shopperErrorMessage(cause, "We couldn’t move your shops. Try again."),
        )
      }
    })

  const verify = (code: string) => {
    if (step.kind !== "code") return
    const { purpose, channel: by, address: to, password: secret } = step
    return run(async () => {
      try {
        if (purpose === "secure") {
          await secureComplete.mutateAsync({
            channel: by,
            address: to,
            code,
            ...(secret ? { password: secret } : {}),
          })
          secured(to)
          return
        }
        const session =
          by === "email"
            ? await verifyEmailCode.mutateAsync({
                email: to,
                code,
                mode: "login",
              })
            : await verifyPhoneCode.mutateAsync({
                phone: to,
                code,
                mode: "login",
              })
        await attach(session, to)
      } catch (cause) {
        setError(
          shopperErrorMessage(cause, "That code didn’t work. Try again."),
        )
      }
    })
  }

  const google = useMobileGoogleAuth({
    mode: "login",
    onError: setError,
    onIdToken: (idToken) =>
      void run(async () => {
        try {
          await secureGoogle.mutateAsync({ idToken })
          secured("your Google account")
        } catch (cause) {
          if (shoppingErrorCode(cause) !== "ACCOUNT_EXISTS") {
            setError(
              shopperErrorMessage(cause, "Google sign-in didn’t finish."),
            )
            return
          }
          try {
            const session = await verifyGoogle.mutateAsync({
              idToken,
              mode: "login",
            })
            await attach(session, "your Google account")
          } catch (inner) {
            setError(
              shopperErrorMessage(inner, "Google sign-in didn’t finish."),
            )
          }
        }
      }),
  })
  const apple = useMobileAppleAuth({
    mode: "login",
    onError: setError,
    onCredential: async (credential) => {
      setPending(true)
      setError(null)
      try {
        await secureApple.mutateAsync(credential)
        secured("your Apple account")
      } catch (cause) {
        setError(shopperErrorMessage(cause, "Apple sign-in didn’t finish."))
      } finally {
        setPending(false)
      }
    },
  })

  const banner = error ? (
    <FlatBanner icon="TriangleAlert" tone="danger">
      {error}
    </FlatBanner>
  ) : null
  const later = (
    <Pressable
      accessibilityRole="button"
      className="min-h-11 justify-center px-2"
      haptic
      onPress={leave}
    >
      <Text className="text-[15px] font-bold text-primary">Not now</Text>
    </Pressable>
  )

  if (step.kind === "done") {
    const shops = follows.data?.shops ?? []
    return (
      <FlatScreen
        closeLabel="Close"
        footer={
          <ActionButton onPress={leave} testID="shop-secure-done" tone="gold">
            Back to shopping
          </ActionButton>
        }
        kind="close"
        onClose={leave}
        title="Keep your shops"
      >
        <View
          style={{
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 28,
            paddingTop: 24,
          }}
        >
          <View
            style={{
              alignItems: "center",
              backgroundColor: colors.mint,
              borderRadius: 36,
              height: 72,
              justifyContent: "center",
              width: 72,
            }}
          >
            <Icon
              className="size-[34px]"
              color={colors.mintForeground}
              name="ShieldCheck"
            />
          </View>
          <Text
            accessibilityRole="header"
            className="text-center text-[24px] font-extrabold [-rn-line-height:30] text-foreground"
          >
            Your shops follow you now
          </Text>
          <Text className="max-w-[300px] text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
            {`Sign in with ${step.id} on any phone to see your shops and orders.`}
          </Text>
        </View>
        {shops.length ? (
          <>
            <FlatSection title="Saved" />
            <FlatRows>
              {shops.map((item) => (
                <FlatRow
                  key={item.business.id}
                  lead={
                    <ShopLogo
                      logoPath={item.business.logoPath}
                      name={item.business.name}
                    />
                  }
                  title={item.business.name}
                />
              ))}
            </FlatRows>
          </>
        ) : null}
      </FlatScreen>
    )
  }

  if (step.kind === "code")
    return (
      <CodeStep
        address={step.address}
        error={banner}
        onBack={back}
        onResend={step.purpose === "secure" ? continueForm : sendSignInCode}
        onVerify={verify}
        pending={pending}
        whatsApp={step.channel === "phone"}
      />
    )

  if (step.kind === "exists")
    return (
      <ShoppingFormScreen
        banner={
          <>
            <FlatBanner icon="User" tone="info">
              {channel === "email"
                ? `Enter the password for ${address}. We’ll move your shops and orders to it.`
                : `We’ll send a WhatsApp code to ${address} to sign in, then move your shops and orders to it.`}
            </FlatBanner>
            {banner}
          </>
        }
        footer={
          channel === "email" ? (
            <>
              <ActionButton
                disabled={password.length === 0}
                isLoading={pending}
                loadingLabel="Signing in"
                onPress={signInWithPassword}
                tone="gold"
              >
                Sign in and keep my shops
              </ActionButton>
              <ActionButton
                disabled={pending}
                onPress={sendSignInCode}
                variant="ghost"
              >
                Email me a code instead
              </ActionButton>
            </>
          ) : (
            <ActionButton
              isLoading={pending}
              loadingLabel="Sending code"
              onPress={sendSignInCode}
              tone="gold"
            >
              Send WhatsApp code
            </ActionButton>
          )
        }
        heading="You already have an account"
        lede={
          channel === "email"
            ? "This email already has an ẸwáTrade account."
            : "This number already has an ẸwáTrade account."
        }
        onBack={back}
        trailing={later}
      >
        {channel === "email" ? (
          <FormField
            autoCapitalize="none"
            autoComplete="current-password"
            label="Password"
            leadingIcon="Lock"
            onChangeText={setPassword}
            onSubmitEditing={signInWithPassword}
            placeholder="Enter your password"
            secureTextEntry
            textContentType="password"
            value={password}
            variant="green-gate"
          />
        ) : null}
        <ActionButton
          onPress={() => {
            setError(null)
            setStep({ kind: "form" })
          }}
          variant="ghost"
        >
          {channel === "email"
            ? "Use a different email"
            : "Use a different number"}
        </ActionButton>
      </ShoppingFormScreen>
    )

  const formReady =
    channel === "email"
      ? /^\S+@\S+\.\S+$/.test(address) && password.length >= 8
      : phone.length >= 7
  return (
    <ShoppingFormScreen
      banner={banner}
      closeLabel="Close"
      heading="Keep your shops"
      lede="You’re a guest on this phone. Save your shops and orders so they follow you to a new phone."
      onClose={leave}
      trailing={later}
    >
      {channel === "email" ? (
        <>
          <FormField
            autoCapitalize="none"
            keyboardType="email-address"
            label="Email address"
            onChangeText={setEmail}
            placeholder="Enter your email address"
            textContentType="emailAddress"
            value={email}
            variant="green-gate"
          />
          <FormField
            autoCapitalize="none"
            autoComplete="new-password"
            helper="At least 8 characters"
            label="Create a password"
            leadingIcon="Lock"
            onChangeText={setPassword}
            placeholder="Choose a password"
            secureTextEntry
            textContentType="newPassword"
            value={password}
            variant="green-gate"
          />
        </>
      ) : (
        <PhoneField
          countryCode={country}
          label="Your WhatsApp number"
          onChangeText={setPhone}
          onCountryChange={setCountry}
          value={phone}
          variant="green-gate"
        />
      )}
      <ActionButton
        disabled={!formReady}
        isLoading={pending}
        loadingLabel="Sending code"
        onPress={continueForm}
        testID="shop-secure-continue"
        tone="gold"
      >
        Send code
      </ActionButton>
      {whatsAppOn ? (
        <AuthMethodButton
          brandIcon={channel === "email" ? "whatsapp" : undefined}
          disabled={pending}
          icon={channel === "email" ? "WhatsApp" : "Mail"}
          label={
            channel === "email" ? "Use WhatsApp instead" : "Use email instead"
          }
          onPress={() => {
            setError(null)
            setChannel((value) => (value === "email" ? "phone" : "email"))
          }}
          variant="link"
        />
      ) : null}
      <AuthDivider label="or" plain />
      <AppleAuthButton disabled={pending} onPress={apple.startAppleAuth} />
      <AuthMethodButton
        brandIcon="google"
        disabled={pending}
        label="Continue with Google"
        onPress={() => void google.startGoogleAuth()}
        variant="outline"
      />
    </ShoppingFormScreen>
  )
}

function CodeStep({
  address,
  error,
  onBack,
  onResend,
  onVerify,
  pending,
  whatsApp,
}: {
  address: string
  error: React.ReactNode
  onBack: () => void
  onResend: () => void
  onVerify: (code: string) => void
  pending: boolean
  whatsApp: boolean
}) {
  const [code, setCode] = useState("")
  const [wait, setWait] = useState(RESEND_SECONDS)
  const submitted = useRef<string | null>(null)
  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((value) => value - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])
  useEffect(() => {
    if (code.length === 6 && submitted.current !== code && !pending) {
      submitted.current = code
      onVerify(code)
    }
  }, [code, onVerify, pending])
  return (
    <ShoppingFormScreen
      banner={error}
      footer={
        <ActionButton
          disabled={code.length !== 6}
          isLoading={pending}
          loadingLabel="Checking"
          onPress={() => onVerify(code)}
          tone="gold"
        >
          Verify
        </ActionButton>
      }
      heading="Enter the code"
      lede={`We sent 6 digits to ${whatsApp ? "WhatsApp " : ""}${address}.`}
      onBack={onBack}
    >
      <OtpInput
        autoFocus
        onChange={(value) => setCode(value.replace(/\D/g, "").slice(0, 6))}
        value={code}
        variant="green-till"
      />
      {wait > 0 ? (
        <Text className="text-sm text-muted-foreground">
          {`Didn’t get it? Send again in 0:${String(wait).padStart(2, "0")}`}
        </Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          className="min-h-11 justify-center self-start"
          haptic
          onPress={() => {
            setWait(RESEND_SECONDS)
            setCode("")
            submitted.current = null
            onResend()
          }}
        >
          <Text className="text-sm font-bold text-primary">Send again</Text>
        </Pressable>
      )}
    </ShoppingFormScreen>
  )
}
