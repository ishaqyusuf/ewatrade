import { AuthMethodButton } from "@/components/mobile/auth-header"
import {
  ListCard,
  RecordRow,
  SectionHeader,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useGrowthIntent } from "@/hooks/use-growth-intent"
import { getPlan } from "@/lib/retail-ops-subscription"
import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, Linking, ScrollView, Share } from "react-native"
import {
  displayUrl,
  storefrontStatusCopy,
  useStorefrontStatus,
} from "./storefront-status"

/**
 * Online store on the phone: status, the link, and the one step that gets a
 * store live (create the draft, then publish it). Design editing stays on the
 * web Studio; publishing here uses the same canonical CAS commands.
 */
export function OnlineStoreContent() {
  const trpc = useTRPC()
  const router = useRouter()
  const intent = useGrowthIntent()
  const { owner, offline, query } = useStorefrontStatus()
  const current = useQuery(
    trpc.tenant.current.queryOptions(undefined, { enabled: owner && !offline }),
  )
  const [message, setMessage] = useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)
  const initialize = useMutation(trpc.storefront.initialize.mutationOptions())
  const publish = useMutation(trpc.storefront.publish.mutationOptions())
  const busy = initialize.isPending || publish.isPending

  if (!owner)
    return (
      <Notice text="Only the business owner or an admin can manage the online store." />
    )
  const status = query.data
  if (!status)
    return offline ? (
      <Notice text="Connect to the internet to see your online store." />
    ) : query.isError ? (
      <View className="gap-3 px-[18px] pt-4">
        <Notice text="Couldn’t load your online store." />
        <AuthMethodButton
          label="Try again"
          onPress={() => void query.refetch()}
        />
      </View>
    ) : (
      <Notice text="Loading your online store…" />
    )

  const copy = storefrontStatusCopy(status)
  const live = status.state === "live"
  const waiting = status.waiting.orders + status.waiting.requests
  const tenant = current.data?.tenant
  const storeId = current.data?.activeStore?.id ?? current.data?.stores[0]?.id
  const plan = tenant ? getPlan(tenant.retailOpsPlanId ?? "starter") : null
  const itemLimit = plan?.limits.storefrontItems ?? null

  const createStore = async () => {
    if (!storeId) return
    setMessage(null)
    try {
      await initialize.mutateAsync({ storeId })
      await query.refetch()
      setMessage({
        tone: "ok",
        text: "Your store is ready. Publish it when you’re happy for customers to visit.",
      })
    } catch (cause) {
      setMessage({ tone: "error", text: errorText(cause) })
    }
  }

  const publishNow = async () => {
    const site = status.site
    if (!site) return
    setMessage(null)
    try {
      const result = await publish.mutateAsync({
        expectedSiteId: site.id,
        expectedDraftRevision: site.draftRevision,
        expectedActiveReleaseId: site.activeReleaseId,
        idempotencyKey: `m-${Crypto.randomUUID()}`,
        publicBrowsingConsent: true,
      })
      await query.refetch()
      setMessage(
        result.ok
          ? {
              tone: "ok",
              text: "Published. Customers can visit your store now.",
            }
          : {
              tone: "error",
              text: "Your store changed somewhere else. Check it and try again.",
            },
      )
    } catch (cause) {
      setMessage({ tone: "error", text: errorText(cause) })
    }
  }

  const confirmPublish = () =>
    Alert.alert(
      status.state === "live" ? "Publish your changes?" : "Publish your store?",
      `Customers will see your saved design at ${displayUrl(status.url)}.`,
      [
        { text: "Not now", style: "cancel" },
        { text: "Publish", onPress: () => void publishNow() },
      ],
    )

  return (
    <ScrollView
      contentContainerClassName="px-[18px] pb-10 pt-2"
      testID="online-store-screen"
    >
      <View className="mt-2 gap-4 rounded-[20px] bg-card p-4 shadow-sm">
        <View className="flex-row items-start gap-3">
          <View className="min-w-0 flex-1 gap-1">
            <Text
              accessibilityRole="header"
              className="text-lg font-extrabold [-rn-line-height:26] text-foreground"
            >
              {copy.title}
            </Text>
            {copy.detail ? (
              <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
                {copy.detail}
              </Text>
            ) : null}
          </View>
          <StatusPill label={copy.pill.label} tone={copy.pill.tone} />
        </View>

        {live ? (
          <View className="gap-3">
            <Text
              selectable
              className="rounded-2xl border border-border px-3.5 py-3 text-sm font-bold text-primary"
            >
              {displayUrl(status.url)}
            </Text>
            <AuthMethodButton
              icon="Share"
              label="Share store link"
              tone={copy.action ? "subtle" : "primary"}
              onPress={() =>
                void Share.share({ message: status.url, url: status.url })
              }
            />
            <View className="flex-row gap-3">
              <View className="flex-1">
                <AuthMethodButton
                  icon="Copy"
                  label="Copy link"
                  onPress={() => {
                    void Clipboard.setStringAsync(status.url)
                    setMessage({ tone: "ok", text: "Link copied." })
                  }}
                />
              </View>
              <View className="flex-1">
                <AuthMethodButton
                  icon="Eye"
                  label="Open store"
                  onPress={() => void Linking.openURL(status.url)}
                />
              </View>
            </View>
          </View>
        ) : null}

        {status.nextAction === "set_up" ? (
          <View className="gap-3">
            <Text className="text-sm [-rn-line-height:20] text-foreground">
              We’ll start your store with a clean design that uses your items,
              business name and contact details. Nothing is public until you
              publish.
            </Text>
            <AuthMethodButton
              disabled={!storeId || busy}
              icon="Store"
              label="Create my store"
              loadingLabel="Creating…"
              pending={initialize.isPending}
              tone="primary"
              onPress={() => void createStore()}
            />
          </View>
        ) : null}

        {status.nextAction === "publish" ||
        status.nextAction === "publish_changes" ? (
          <AuthMethodButton
            disabled={!status.site || busy}
            icon="Globe"
            label={copy.action ?? "Publish"}
            loadingLabel="Publishing…"
            pending={publish.isPending}
            tone="primary"
            onPress={confirmPublish}
          />
        ) : null}

        {status.nextAction === "unpause" ? (
          <Text className="text-sm [-rn-line-height:20] text-foreground">
            Turn this store back on in Settings → Stores on the web dashboard.
          </Text>
        ) : null}

        {message ? (
          <Text
            accessibilityLiveRegion="polite"
            accessibilityRole={message.tone === "error" ? "alert" : undefined}
            className={
              message.tone === "error"
                ? "text-sm text-destructive"
                : "text-sm text-muted-foreground"
            }
          >
            {message.text}
          </Text>
        ) : null}
      </View>

      <SectionHeader title="Your online store" />
      <ListCard>
        <RecordRow
          avatar={{
            icon: "ClipboardList",
            tint: waiting > 0 ? "amber" : "muted",
          }}
          meta={
            waiting > 0 ? "Approve, take payment and reply" : "Nothing waiting"
          }
          onPress={() => router.push("/website-requests")}
          testID="online-store-requests"
          title={
            waiting > 0
              ? `${waiting} ${waiting === 1 ? "request" : "requests"} from your store waiting`
              : "Website requests"
          }
        />
        <RecordRow
          avatar={{ icon: "Package", tint: "muted" }}
          meta={
            itemLimit === null
              ? "Everything you sell can show"
              : `Your first ${itemLimit} items show · See plans`
          }
          onPress={
            itemLimit === null
              ? undefined
              : () => {
                  intent.seePlans("storefront", "home_card")
                  router.push("/subscription-modal")
                }
          }
          title="Items that show"
        />
        <RecordRow
          avatar={{
            icon: "Globe",
            tint: status.pendingDomain ? "amber" : "muted",
          }}
          meta={
            status.customDomain
              ? status.customDomain
              : status.pendingDomain
                ? `${status.pendingDomain.hostname} · not connected yet`
                : displayUrl(status.platformUrl)
          }
          onPress={() => router.push("/domain-management-modal")}
          title="Web address"
        />
        <RecordRow
          avatar={{ icon: "Store", tint: "muted" }}
          meta="Change it on a computer"
          title="Design"
        />
      </ListCard>
    </ScrollView>
  )
}

function Notice({ text }: { text: string }) {
  return (
    <Text className="px-[18px] pt-6 text-sm text-muted-foreground">{text}</Text>
  )
}

function errorText(cause: unknown) {
  return cause instanceof Error && cause.message
    ? cause.message
    : "Something went wrong. Try again."
}
