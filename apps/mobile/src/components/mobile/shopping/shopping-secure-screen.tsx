import { ActionButton } from "@/components/mobile/action-button"
import { AppleAuthButton } from "@/components/mobile/apple-auth-button"
import { AuthDivider, AuthMethodButton } from "@/components/mobile/auth-header"
import { FormField } from "@/components/mobile/form-field"
import { OtpInput } from "@/components/mobile/otp-input"
import { PhoneField } from "@/components/mobile/phone-field"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useMobileAppleAuth } from "@/hooks/use-mobile-apple-auth"
import { useMobileGoogleAuth } from "@/hooks/use-mobile-google-auth"
import { type MobileSession, getSession, setSession } from "@/lib/session-store"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { getCountry, toInternationalPhone } from "@ewatrade/utils/countries"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { BackHandler } from "react-native"
import { FlatBanner, FlatScreen } from "./flat"
import { shoppingErrorCode } from "./shopping-errors"
import { ShoppingFormScreen } from "./shopping-form-screen"
import { SHOPPING_HOME } from "./shopping-join-sheet"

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

function errorMessage(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

/** A signed-in account's session, opened on the Shopping business it joined. */
function accountSession(
  session: SignInSession,
  business: { id?: string; name?: string; slug?: string },
): MobileSession {
  return {
    accessProfile: session.accessProfile,
    expiresAt: new Date(session.expiresAt).toISOString(),
    token: session.token,
    profile: {
      id: session.profile.id,
      name: session.profile.name,
      email: session.profile.email,
      currencyCode: session.profile.currencyCode,
      status: session.profile.status ?? undefined,
      businessId: business.id,
      businessName: business.name,
      businessSlug: business.slug,
      role: "MEMBER",
      staffAccessMode: "SCOPED",
    },
  }
}

/**
 * "Keep access on any phone" (Workshop scan-to-join 02: one login-shaped
 * screen). Secures the guest in place with email + password, WhatsApp,
 * Google or Apple; when the email or number already has an account, signs
 * in to it and attaches this phone's trips and access instead.
 */
export function ShoppingSecureScreen({
  from,
  home = SHOPPING_HOME,
  heading = "Keep access on any phone",
  lede = "Add a sign-in. On a new phone, just sign in.",
  doneLabel = "Start shopping",
}: {
  from?: string
  /** Where Done / leaving goes (the shopper app passes its own home). */
  home?: string
  /** Form step heading and lede. */
  heading?: string
  lede?: string
  /** Done step's button. */
  doneLabel?: string
}) {
  const router = useRouter()
  const trpc = useTRPC()
  const auth = useAuthContext()
  const access = useQuery(
    trpc.shopping.access.queryOptions(undefined, { retry: false }),
  )
  const business = {
    id: access.data?.business.id ?? auth.profile?.businessId,
    name: access.data?.business.name ?? auth.profile?.businessName,
    slug: access.data?.business.slug ?? auth.profile?.businessSlug,
  }
  const businessName = business.name ?? "this business"
  const phoneAvailability = useQuery(
    trpc.auth.phoneOtpAvailability.queryOptions(undefined, { retry: false }),
  )
  const [step, setStep] = useState<Step>({ kind: "form" })
  const [channel, setChannel] = useState<Channel>("email")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [phone, setPhone] = useState("")
  const [country, setCountry] = useState("NG")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [signedIn, setSignedIn] = useState<MobileSession | null>(null)
  const guestToken = useRef(getSession()?.token ?? null)

  const address =
    channel === "email"
      ? email.trim().toLowerCase()
      : toInternationalPhone(getCountry(country).dialCode, phone)

  const leave = useCallback(() => {
    if (signedIn) {
      auth.applyAuthenticatedSession(signedIn, home)
      return
    }
    if (from !== "join" && router.canGoBack()) router.back()
    else router.replace(home as never)
  }, [auth, from, home, router, signedIn])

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

  /** Signed in to the existing account: move this phone's access onto it. */
  const attach = async (session: SignInSession, id: string) => {
    const next = accountSession(session, business)
    const previous = getSession()
    const token = guestToken.current
    if (!token) throw new Error("This phone has no guest shopping access.")
    // Requests now carry the account's token; the guest one ends on attach.
    setSession(next)
    try {
      await attachGuest.mutateAsync({ guestToken: token })
    } catch (cause) {
      if (previous) setSession(previous)
      throw cause
    }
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
        setError(errorMessage(cause, "We couldn’t send the code. Try again."))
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
        setError(errorMessage(cause, "We couldn’t send the code. Try again."))
      }
    })

  const signInWithPassword = () =>
    run(async () => {
      let session: SignInSession
      try {
        session = await passwordSignIn.mutateAsync({
          email: address,
          password,
        })
      } catch {
        setError("Wrong password, or this email isn’t verified yet.")
        return
      }
      try {
        await attach(session, address)
      } catch (cause) {
        setError(errorMessage(cause, "We couldn’t add your trips. Try again."))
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
          setStep({ kind: "done", id: to })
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
        setError(errorMessage(cause, "That code didn’t work. Try again."))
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
          setStep({ kind: "done", id: "your Google account" })
        } catch (cause) {
          if (shoppingErrorCode(cause) !== "ACCOUNT_EXISTS") {
            setError(errorMessage(cause, "Google sign-in didn’t finish."))
            return
          }
          try {
            const session = await verifyGoogle.mutateAsync({
              idToken,
              mode: "login",
            })
            await attach(session, "your Google account")
          } catch (inner) {
            setError(errorMessage(inner, "Google sign-in didn’t finish."))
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
        setStep({ kind: "done", id: "your Apple account" })
      } catch (cause) {
        setError(errorMessage(cause, "Apple sign-in didn’t finish."))
      } finally {
        setPending(false)
      }
    },
  })

  const later = (
    <Pressable
      accessibilityRole="button"
      className="min-h-11 justify-center px-2"
      haptic
      onPress={leave}
    >
      <Text className="text-[15px] font-bold text-primary">Later</Text>
    </Pressable>
  )
  const banner = error ? (
    <FlatBanner icon="TriangleAlert" tone="danger">
      {error}
    </FlatBanner>
  ) : null

  if (step.kind === "done")
    return (
      <FlatScreen
        footer={
          <ActionButton onPress={leave} tone="gold">
            {doneLabel}
          </ActionButton>
        }
        scroll={false}
      >
        <View className="flex-1 items-center justify-center gap-1.5 px-7 pb-5 pt-7">
          <View className="mb-2 size-[72px] items-center justify-center rounded-full bg-tint-mint">
            <Icon
              className="size-[34px] text-tint-mint-foreground"
              name="ShieldCheck"
            />
          </View>
          <Text
            accessibilityRole="header"
            className="text-center text-[24px] font-extrabold [-rn-line-height:30] text-foreground"
          >
            Access secured
          </Text>
          <Text className="max-w-[300px] text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
            {`On a new phone, sign in with ${step.id}. ${businessName} and your trips come with you.`}
          </Text>
        </View>
      </FlatScreen>
    )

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
        heading={`Sign in to add ${businessName}`}
        lede={
          channel === "email"
            ? "This email already has an ẸwáTrade account."
            : "This number already has an ẸwáTrade account."
        }
        onBack={back}
        trailing={later}
        banner={
          <>
            <FlatBanner icon="User" tone="info">
              {channel === "email"
                ? `Enter the password for ${address}. We’ll add ${businessName} and your trips to it.`
                : `We’ll send a WhatsApp code to ${address} to sign in, then add ${businessName} and your trips to it.`}
            </FlatBanner>
            {banner}
          </>
        }
        footer={
          channel === "email" ? (
            <>
              <ActionButton
                tone="gold"
                disabled={password.length === 0}
                isLoading={pending}
                loadingLabel="Signing in"
                onPress={signInWithPassword}
              >
                Sign in and add
              </ActionButton>
              <ActionButton
                disabled={pending}
                variant="ghost"
                onPress={sendSignInCode}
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
          variant="ghost"
          onPress={() => {
            setError(null)
            setStep({ kind: "form" })
          }}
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
      heading={heading}
      lede={lede}
      onClose={leave}
      closeLabel="Close"
      trailing={later}
      banner={banner}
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
          label="WhatsApp number"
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
        tone="gold"
      >
        Continue
      </ActionButton>
      {phoneAvailability.data?.enabled ? (
        <AuthMethodButton
          brandIcon={channel === "email" ? "whatsapp" : undefined}
          disabled={pending}
          icon={channel === "email" ? "WhatsApp" : "Mail"}
          label={channel === "email" ? "Use WhatsApp" : "Use email"}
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
      heading="Enter the code"
      lede={`We sent a 6-digit code to ${whatsApp ? "WhatsApp " : ""}${address}.`}
      onBack={onBack}
      banner={error}
      footer={
        <ActionButton
          tone="gold"
          disabled={code.length !== 6}
          isLoading={pending}
          loadingLabel="Checking"
          onPress={() => onVerify(code)}
        >
          Verify
        </ActionButton>
      }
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
