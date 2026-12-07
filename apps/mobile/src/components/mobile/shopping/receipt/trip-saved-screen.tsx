import { ActionButton } from "@/components/mobile/action-button"
import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { NudgeCard } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { ScrollView } from "react-native"
import { formatShoppingMoney } from "./receipt-math"

/** Where "Secure" goes; the secure-access screen belongs to the join flow. */
export const SHOPPING_SECURE_ACCESS_HREF = "/shopping-secure?from=trip"

/**
 * Workshop shopping-trip 01 "Trip saved": receipt total, the difference (or
 * none) and how many prices this mall now remembers, plus the gentle
 * secure-access nudge for a runner who hasn't secured access yet.
 */
export function TripSavedScreen({ tripId }: { tripId: string }) {
  const trpc = useTRPC()
  const router = useRouter()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const detail = useQuery(trpc.shopping.trips.detail.queryOptions({ tripId }))
  const secure = useQuery(
    trpc.shopping.secure.status.queryOptions(undefined, { retry: false }),
  )
  const home = () => router.replace("/shopping" as never)
  const trip = detail.data?.trip
  const lines = (detail.data?.lines ?? []).filter((line) => !line.removedAt)
  const remembered = new Set(
    lines
      .filter((line) => line.unitPriceMinor !== null)
      .map((line) => line.productId),
  ).size
  const itemCount = detail.data?.summary.itemCount ?? 0
  const currency = trip?.currencyCode ?? "NGN"
  const difference = trip?.differenceMinor ?? 0
  const showNudge = secure.data?.guest === true && !secure.data.secured

  return (
    <MobileWorkflowChrome
      closeLabel="Close and go back to trips"
      hideHeader={false}
      keyboardBottomOffset={0}
      onClose={home}
      title=""
    >
      <ScrollView contentContainerClassName="gap-4 px-4 pb-40 pt-4">
        {detail.isPending ? (
          <View className="items-center gap-3">
            <Skeleton className="size-16 rounded-full" />
            <Skeleton className="h-40 w-full rounded-[20px]" />
          </View>
        ) : detail.isError ? (
          <StatusBanner
            actionLabel="Try again"
            message={detail.error.message}
            onActionPress={() => void detail.refetch()}
            title="The trip could not load"
            tone="warning"
          />
        ) : (
          <>
            <View className="items-center gap-2 pb-2">
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: palette.gold,
                  borderRadius: 32,
                  height: 64,
                  justifyContent: "center",
                  width: 64,
                }}
              >
                <Icon
                  className="size-[30px]"
                  color={palette.goldForeground}
                  name="Check"
                  strokeWidth={2.6}
                />
              </View>
              <Text
                accessibilityRole="header"
                className="text-2xl font-extrabold tracking-tight [-rn-line-height:30] text-foreground"
              >
                Trip saved
              </Text>
              <Text className="text-center text-base [-rn-line-height:22] text-muted-foreground">
                {`${trip?.mall.name ?? "Mall"} · ${itemCount} item${itemCount === 1 ? "" : "s"}`}
              </Text>
            </View>
            <View className="rounded-[20px] bg-card shadow-sm">
              <Row
                label="Receipt total"
                value={formatShoppingMoney(
                  trip?.receiptTotalMinor ?? 0,
                  currency,
                )}
              />
              <View className="mx-3.5 h-px bg-border" />
              <Row
                label="Difference"
                tone={difference === 0 ? "ok" : "warn"}
                value={
                  difference === 0
                    ? "None"
                    : `${difference > 0 ? "+" : "−"}${formatShoppingMoney(Math.abs(difference), currency)}`
                }
                sub={
                  difference === 0
                    ? undefined
                    : difference > 0
                      ? "The till charged more than the cart"
                      : "The till charged less than the cart"
                }
              />
              <View className="mx-3.5 h-px bg-border" />
              <Row
                label="Prices remembered"
                sub="Ready for your next trip"
                value={`${remembered} at this mall`}
              />
            </View>
            {showNudge ? (
              <NudgeCard
                actionLabel="Secure"
                icon="ShieldCheck"
                sub="Add your email or WhatsApp so a new phone just signs in."
                tint="lilac"
                onAction={() =>
                  router.push(SHOPPING_SECURE_ACCESS_HREF as never)
                }
                title="Keep access on any phone"
              />
            ) : null}
          </>
        )}
      </ScrollView>
      <BottomSearchFooter
        accessibilityLabel="Trip saved actions"
        onChangeText={() => undefined}
        placeholder=""
        searchVisible={false}
        totalCount={0}
        value=""
      >
        <ActionButton onPress={home} testID="shopping-saved-done" tone="gold">
          Back to trips
        </ActionButton>
      </BottomSearchFooter>
    </MobileWorkflowChrome>
  )
}

function Row({
  label,
  value,
  sub,
  tone,
}: {
  label: string
  value: string
  sub?: string
  tone?: "ok" | "warn"
}) {
  return (
    <View className="flex-row items-center justify-between gap-3 px-3.5 py-3.5">
      <Text className="text-base font-semibold text-muted-foreground">
        {label}
      </Text>
      <View className="min-w-0 shrink items-end">
        <Text
          className={
            tone === "ok"
              ? "text-base font-extrabold tabular-nums text-tint-mint-foreground"
              : tone === "warn"
                ? "text-base font-extrabold tabular-nums text-tint-amber-foreground"
                : "text-base font-extrabold tabular-nums text-foreground"
          }
        >
          {value}
        </Text>
        {sub ? (
          <Text className="text-right text-xs text-muted-foreground">
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
