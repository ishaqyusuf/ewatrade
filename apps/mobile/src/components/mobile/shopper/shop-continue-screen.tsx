import { ActionButton } from "@/components/mobile/action-button"
import {
  FLAT_GUTTER,
  FlatRow,
  FlatRows,
  FlatScreen,
  useFlatColors,
} from "@/components/mobile/shopping/flat"
import { ShoppingPasteLink } from "@/components/mobile/shopping/shopping-paste-link"
import { Icon } from "@/components/ui/icon"
import { Text } from "@/components/ui/text"
import { useAuthContext } from "@/hooks/use-auth"
import type { HandoffShop, ShopHandoffCheck } from "@/lib/shop-handoff-core"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import { useQueryClient } from "@tanstack/react-query"
import { ClipboardPasteButton } from "expo-clipboard"
import { useRouter } from "expo-router"
import { useMemo, useState } from "react"
import { ActivityIndicator, View } from "react-native"
import { readShopHandoffCheck } from "./shop-continue-store"
import { shopperErrorMessage } from "./shopper-format"
import { ShopLogo, ShopTag, TextButton } from "./shopper-parts"
import { useShopOpener } from "./use-shop-opener"

type ShopHandoffModule = typeof import("@/lib/shop-handoff")

/**
 * `expo-application` arrived with the shop handoff; a dev client or Preview
 * binary from before it has no native module, and importing throws. Then the
 * paste path and candidate confirm are simply not offered.
 */
function loadHandoff(): ShopHandoffModule | null {
  try {
    return require("@/lib/shop-handoff") as ShopHandoffModule
  } catch {
    return null
  }
}

type View_ =
  | {
      kind: "shop"
      shop: HandoffShop
      why: "install" | "pasted" | "link"
      handoffId?: string
      /** More candidates to go back to on "Not this shop". */
      others?: boolean
    }
  | { kind: "choose" }
  | { kind: "paste" }
  | { kind: "none" }
  | { kind: "link" }

function firstView(check: ShopHandoffCheck | null): View_ {
  if (!check) return { kind: "none" }
  if (check.kind === "shop")
    return { kind: "shop", shop: check.shop, why: "install" }
  if (check.kind === "candidates") {
    const [only] = check.candidates
    if (check.candidates.length === 1 && only)
      return {
        kind: "shop",
        shop: only.shop,
        why: "install",
        handoffId: only.handoffId,
      }
    return { kind: "choose" }
  }
  return check.pasteOffered ? { kind: "paste" } : { kind: "none" }
}

/**
 * `/shop/continue` (Workshop shopper-app 01, group 1): the shop this install
 * came from ("Continue at <Shop>?"), a choice of up to three, the iOS paste
 * button, or "Scan the shop's code".
 */
export function ShopContinueScreen() {
  const router = useRouter()
  const auth = useAuthContext()
  const client = useTRPCClient()
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const colors = useFlatColors()
  const check = useMemo(() => readShopHandoffCheck(), [])
  const handoff = useMemo(() => loadHandoff(), [])
  const pasteAvailable = handoff?.isShopHandoffPasteButtonAvailable === true
  const candidates = check?.kind === "candidates" ? check.candidates : []
  const [view, showView] = useState<View_>(() => {
    const first = firstView(check)
    if (first.kind === "paste" && !pasteAvailable) return { kind: "none" }
    return first
  })
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const opener = useShopOpener({ source: "HANDOFF" })
  const scanOpener = useShopOpener({ source: "SCAN" })

  const setView = (next: View_) => {
    setError(null)
    showView(next)
  }

  const notThisShop = () => {
    if (view.kind === "shop" && view.others) setView({ kind: "choose" })
    else setView(pasteAvailable ? { kind: "paste" } : { kind: "none" })
  }

  const continueTo = async (
    shop: HandoffShop,
    handoffId?: string,
    via: "HANDOFF" | "SCAN" = "HANDOFF",
  ) => {
    if (working) return
    setWorking(true)
    setError(null)
    try {
      let target = shop
      if (handoffId && handoff) {
        const api = handoff.shopHandoffApi(client.shop.handoff)
        target = (await handoff.confirmShopHandoff(api, handoffId)).shop
      }
      await (via === "SCAN" ? scanOpener : opener).open(target)
    } catch (cause) {
      setError(shopperErrorMessage(cause, "We couldn’t open this shop."))
    } finally {
      setWorking(false)
    }
  }

  const pasted = async (text: string | null | undefined) => {
    if (!handoff) return
    setWorking(true)
    setError(null)
    try {
      const api = handoff.shopHandoffApi(client.shop.handoff)
      const result = await handoff.claimShopHandoffFromPaste(api, text)
      if (result.kind === "shop") {
        setView({ kind: "shop", shop: result.shop, why: "pasted" })
        return
      }
      if (result.kind === "token") {
        setWorking(false)
        await resolveLink(result.token)
        return
      }
      setError("That isn’t a shop code. Scan the shop’s code instead.")
    } catch (cause) {
      setError(shopperErrorMessage(cause, "We couldn’t read that code."))
    } finally {
      setWorking(false)
    }
  }

  const resolveLink = async (token: string) => {
    setView({ kind: "none" })
    setWorking(true)
    try {
      const shop = await queryClient.fetchQuery(
        trpc.shop.resolve.queryOptions(
          { token },
          { retry: false, staleTime: 0 },
        ),
      )
      setView({ kind: "shop", shop: { ...shop, token }, why: "link" })
    } catch (cause) {
      setError(shopperErrorMessage(cause, "We couldn’t open that link."))
    } finally {
      setWorking(false)
    }
  }

  const scan = () => router.push("/shop/scan" as never)
  const signIn = () => router.replace("/login" as never)

  if (view.kind === "link")
    return (
      <ShoppingPasteLink
        onBack={() => setView({ kind: "none" })}
        onSubmit={(token) => void resolveLink(token)}
      />
    )

  if (view.kind === "shop") {
    const { shop } = view
    const name = shop.business.name
    const tags = [
      shop.experiences.inStore ? "In store" : null,
      shop.experiences.online ? "Order online" : null,
    ].filter((tag): tag is string => tag !== null)
    return (
      <FlatScreen
        footer={
          <View style={{ gap: 4 }}>
            <ActionButton
              disabled={working || opener.busy}
              isLoading={working || opener.busy}
              onPress={() =>
                void continueTo(
                  shop,
                  view.handoffId,
                  view.why === "install" ? "HANDOFF" : "SCAN",
                )
              }
              testID="shop-continue"
              tone="gold"
            >
              {`Continue to ${name}`}
            </ActionButton>
            <TextButton label="Not this shop" onPress={notThisShop} />
          </View>
        }
      >
        <View
          style={{
            alignItems: "center",
            gap: 12,
            paddingHorizontal: 28,
            paddingTop: 72,
          }}
        >
          <ShopLogo logoPath={shop.business.logoPath} name={name} size={84} />
          <Text
            accessibilityRole="header"
            className="mt-2 text-center text-[26px] font-extrabold tracking-[-0.5px] [-rn-line-height:32] text-foreground"
          >
            {`Continue at ${name}?`}
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 6,
              justifyContent: "center",
            }}
          >
            {tags.length ? (
              tags.map((tag) => <ShopTag key={tag} label={tag} tone="mint" />)
            ) : (
              <ShopTag label="Not open in the app yet" />
            )}
          </View>
          <Text className="text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
            {view.why === "pasted"
              ? "Found from the code you copied."
              : view.why === "link"
                ? "From the link you pasted."
                : "You opened this shop’s page before installing."}
          </Text>
          {error ? <ErrorLine message={error} /> : null}
        </View>
        {opener.sheet}
        {scanOpener.sheet}
      </FlatScreen>
    )
  }

  if (view.kind === "choose")
    return (
      <FlatScreen>
        <Heading
          lede="You opened one of these shops’ pages a few minutes ago."
          title="Which shop were you looking at?"
        />
        <FlatRows>
          {candidates.map((candidate) => (
            <FlatRow
              chevron
              key={candidate.handoffId}
              lead={
                <ShopLogo
                  logoPath={candidate.shop.business.logoPath}
                  name={candidate.shop.business.name}
                />
              }
              onPress={() =>
                setView({
                  kind: "shop",
                  shop: candidate.shop,
                  why: "install",
                  handoffId: candidate.handoffId,
                  others: true,
                })
              }
              sub={experienceLine(candidate.shop)}
              title={candidate.shop.business.name}
            />
          ))}
          <FlatRow
            chevron
            lead={<Lead icon="QrCodeScan" />}
            onPress={scan}
            sub="Scan the shop’s code instead"
            title="None of these"
          />
        </FlatRows>
        {error ? (
          <View style={{ paddingHorizontal: FLAT_GUTTER }}>
            <ErrorLine message={error} />
          </View>
        ) : null}
      </FlatScreen>
    )

  if (view.kind === "paste" && handoff && pasteAvailable) {
    return (
      <FlatScreen
        footer={
          <View style={{ gap: 8 }}>
            <ActionButton
              icon="QrCodeScan"
              onPress={scan}
              tone="gold"
              variant="outline"
            >
              Scan the shop’s code
            </ActionButton>
            <TextButton
              label="I don’t have a shop code"
              onPress={() => setView({ kind: "none" })}
            />
          </View>
        }
      >
        <Heading
          lede="The shop page copied its code when you tapped Download."
          title="Pick up where you left off"
        />
        <View
          style={{
            alignItems: "center",
            gap: 12,
            paddingHorizontal: FLAT_GUTTER,
            paddingTop: 12,
          }}
        >
          {working ? (
            <ActivityIndicator color={colors.foreground} />
          ) : (
            <ClipboardPasteButton
              acceptedContentTypes={["plain-text"]}
              cornerStyle="capsule"
              displayMode="iconAndLabel"
              onPress={(data) =>
                void pasted("text" in data ? data.text : undefined)
              }
              style={{ height: 52, width: 200 }}
            />
          )}
          {error ? <ErrorLine message={error} /> : null}
        </View>
      </FlatScreen>
    )
  }

  return (
    <FlatScreen
      footer={
        <View style={{ gap: 8 }}>
          <ActionButton icon="QrCodeScan" onPress={scan} tone="gold">
            Scan the shop’s code
          </ActionButton>
          <ActionButton
            icon="Link"
            onPress={() => setView({ kind: "link" })}
            variant="outline"
          >
            Paste a shop link
          </ActionButton>
          {auth.isAuthenticated ? null : (
            <TextButton label="I run a business · Sign in" onPress={signIn} />
          )}
        </View>
      }
    >
      <View style={{ alignItems: "center", paddingTop: 72 }}>
        <Icon
          className="size-[56px]"
          color={colors.goldIcon}
          name="QrCodeScan"
          strokeWidth={1.6}
        />
      </View>
      <Heading
        centered
        lede="Look for the ẸwáTrade code at the entrance or the counter. Your shop opens straight away."
        title="Scan the shop’s code"
      />
      {working ? (
        <ActivityIndicator color={colors.foreground} />
      ) : error ? (
        <View style={{ paddingHorizontal: FLAT_GUTTER }}>
          <ErrorLine message={error} />
        </View>
      ) : null}
      {opener.sheet}
      {scanOpener.sheet}
    </FlatScreen>
  )
}

export function experienceLine(shop: HandoffShop) {
  const parts = [
    shop.experiences.inStore ? "In store" : null,
    shop.experiences.online ? "Order online" : null,
  ].filter(Boolean)
  return parts.length ? parts.join(" · ") : "Not open in the app yet"
}

function Lead({ icon }: { icon: "QrCodeScan" }) {
  const colors = useFlatColors()
  return (
    <View
      style={{
        alignItems: "center",
        height: 40,
        justifyContent: "center",
        width: 40,
      }}
    >
      <Icon className="size-[22px]" color={colors.goldIcon} name={icon} />
    </View>
  )
}

function Heading({
  title,
  lede,
  centered = false,
}: {
  title: string
  lede: string
  centered?: boolean
}) {
  return (
    <View
      style={{
        gap: 6,
        paddingBottom: 14,
        paddingHorizontal: centered ? 28 : FLAT_GUTTER,
        paddingTop: centered ? 16 : 40,
      }}
    >
      <Text
        accessibilityRole="header"
        className={`text-[26px] font-extrabold tracking-[-0.5px] [-rn-line-height:32] text-foreground ${centered ? "text-center" : ""}`}
      >
        {title}
      </Text>
      <Text
        className={`text-[16px] [-rn-line-height:22] text-muted-foreground ${centered ? "text-center" : ""}`}
      >
        {lede}
      </Text>
    </View>
  )
}

export function ErrorLine({ message }: { message: string }) {
  return (
    <Text
      accessibilityLiveRegion="polite"
      className="text-center text-[15px] [-rn-line-height:21] text-destructive"
    >
      {message}
    </Text>
  )
}
