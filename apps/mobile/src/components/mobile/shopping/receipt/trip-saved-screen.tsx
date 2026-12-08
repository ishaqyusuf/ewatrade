import { ActionButton } from "@/components/mobile/action-button"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Skeleton } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import {
  FlatDivider,
  FlatLead,
  FlatRow,
  FlatRows,
  FlatScreen,
  FlatSection,
  useFlatColors,
} from "../flat"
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
  const flat = useFlatColors()
  const detail = useQuery(trpc.shopping.trips.detail.queryOptions({ tripId }))
  const secure = useQuery(
    trpc.shopping.secure.status.queryOptions(undefined, { retry: false }),
  )
  // Back down to the trips home, dropping the saved trip's cart and receipt
  // so Back there can't reopen them.
  const home = () => router.dismissTo("/shopping" as never)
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
    <FlatScreen
      closeLabel="Close and go back to trips"
      footer={
        <ActionButton onPress={home} testID="shopping-saved-done" tone="gold">
          Back to trips
        </ActionButton>
      }
      kind="close"
      onClose={home}
      title=""
    >
      {detail.isPending ? (
        <View className="items-center gap-3 px-[18px] pt-4">
          <Skeleton className="size-16 rounded-full" />
          <Skeleton className="h-40 w-full rounded-[20px]" />
        </View>
      ) : detail.isError ? (
        <View className="px-[18px] pt-4">
          <StatusBanner
            actionLabel="Try again"
            message={detail.error.message}
            onActionPress={() => void detail.refetch()}
            title="The trip could not load"
            tone="warning"
          />
        </View>
      ) : (
        <>
          <View className="items-center gap-2 px-[18px] pb-6 pt-4">
            <View
              style={{
                alignItems: "center",
                backgroundColor: flat.mint,
                borderRadius: 36,
                height: 72,
                justifyContent: "center",
                width: 72,
              }}
            >
              <Icon
                className="size-[32px]"
                color={flat.mintForeground}
                name="Check"
                strokeWidth={2.6}
              />
            </View>
            <Text
              accessibilityRole="header"
              className="text-[26px] font-extrabold tracking-[-0.5px] [-rn-line-height:32] text-foreground"
            >
              Trip saved
            </Text>
            <Text className="text-center text-[16px] [-rn-line-height:22] text-muted-foreground">
              {`${trip?.mall.name ?? "Mall"} · ${itemCount} item${itemCount === 1 ? "" : "s"}`}
            </Text>
          </View>
          <FlatDivider />
          <FlatRows>
            <FlatRow
              end={
                <Value
                  value={formatShoppingMoney(
                    trip?.receiptTotalMinor ?? 0,
                    currency,
                  )}
                />
              }
              title="Receipt total"
            />
            <FlatRow
              end={
                <Value
                  tone={difference === 0 ? "ok" : "warn"}
                  value={
                    difference === 0
                      ? "None"
                      : `${difference > 0 ? "+" : "−"}${formatShoppingMoney(Math.abs(difference), currency)}`
                  }
                />
              }
              sub={
                difference === 0
                  ? undefined
                  : difference > 0
                    ? "The till charged more than the cart"
                    : "The till charged less than the cart"
              }
              title="Difference"
            />
            <FlatRow
              end={<Value value={`${remembered} at this mall`} />}
              sub="Ready for your next trip"
              title="Prices remembered"
            />
          </FlatRows>
          {showNudge ? (
            <>
              <FlatSection title="Keep access" />
              <FlatRow
                lead={<FlatLead icon="ShieldCheck" tone="gold" />}
                onPress={() =>
                  router.push(SHOPPING_SECURE_ACCESS_HREF as never)
                }
                sub="Add an email or WhatsApp number"
                title="Keep access on any phone"
              />
            </>
          ) : null}
        </>
      )}
    </FlatScreen>
  )
}

function Value({ value, tone }: { value: string; tone?: "ok" | "warn" }) {
  return (
    <Text
      className={
        tone === "ok"
          ? "text-[16px] font-extrabold tabular-nums text-tint-mint-foreground"
          : tone === "warn"
            ? "text-[16px] font-extrabold tabular-nums text-tint-amber-foreground"
            : "text-[16px] font-extrabold tabular-nums text-foreground"
      }
    >
      {value}
    </Text>
  )
}
