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
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useState } from "react"
import { ScrollView } from "react-native-css/components/ScrollView"
import { overviewRow } from "../product-reviews/product-reviews-model"
import { useReviewOverview } from "../product-reviews/use-product-reviews"
import { PublishStoreSheet, usePublishStoreSheet } from "./publish-store-sheet"
import { StoreAddressRow } from "./store-link-actions"
import { storefrontStatusCopy, useStorefrontStatus } from "./storefront-status"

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
  const publishSheet = usePublishStoreSheet()
  const reviews = useReviewOverview({ enabled: owner })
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
      <View className="gap-3 px-[22px] pt-4">
        <Text className="text-base text-muted-foreground">
          Couldn’t load your online store.
        </Text>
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

  return (
    <>
      <ScrollView
        contentContainerClassName="px-[22px] pb-10 pt-2"
        testID="online-store-screen"
      >
        <View className="gap-4">
          <View className="flex-row flex-wrap items-start gap-3">
            <View className="min-w-[160px] flex-1 gap-2">
              <Text
                accessibilityRole="header"
                className="text-[30px] font-bold tracking-[-1.5px] [-rn-line-height:36] text-foreground"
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

          {live ? <StoreAddressRow url={status.url} /> : null}

          {status.nextAction === "set_up" ? (
            <View className="gap-3">
              <Text className="text-base [-rn-line-height:22] text-foreground">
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
              onPress={publishSheet.present}
            />
          ) : null}

          {status.nextAction === "unpause" ? (
            <Text className="text-base [-rn-line-height:22] text-foreground">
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
              waiting > 0
                ? "Approve, take payment and reply"
                : "Nothing waiting"
            }
            onPress={() => router.push("/website-requests")}
            testID="online-store-requests"
            title={
              waiting > 0
                ? `${waiting} ${waiting === 1 ? "request" : "requests"} from your store waiting`
                : "Website requests"
            }
          />
          <ReviewsRow
            overview={reviews.data}
            onPress={() =>
              router.push(
                reviews.data?.toAnswer
                  ? {
                      pathname: "/product-reviews",
                      params: { filter: "to_answer" },
                    }
                  : "/product-reviews",
              )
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
                ? "Your own domain"
                : status.pendingDomain
                  ? "Your domain isn’t connected yet"
                  : "Free ẸwáTrade address"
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
      <PublishStoreSheet
        changes={status.state === "live"}
        sheet={publishSheet}
        onPublish={() => void publishNow()}
      />
    </>
  )
}

/** Reviews: low ratings waiting for a reply lead, then the average. */
function ReviewsRow({
  overview,
  onPress,
}: {
  overview: Parameters<typeof overviewRow>[0]
  onPress: () => void
}) {
  const row = overviewRow(overview)
  return (
    <RecordRow
      avatar={{ icon: "Star", tint: row.attention ? "amber" : "muted" }}
      meta={row.meta}
      onPress={onPress}
      testID="online-store-reviews"
      title={row.title}
    />
  )
}

function Notice({ text }: { text: string }) {
  return (
    <Text className="px-[22px] pt-6 text-sm text-muted-foreground">{text}</Text>
  )
}

function errorText(cause: unknown) {
  return cause instanceof Error && cause.message
    ? cause.message
    : "Something went wrong. Try again."
}
