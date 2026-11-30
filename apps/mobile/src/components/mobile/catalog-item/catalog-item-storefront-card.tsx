import { ActionButton } from "@/components/mobile/action-button"
import {
  RowDivider,
  SectionHeader,
  ToggleRow,
} from "@/components/mobile/green-till/kit"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { useRouter } from "expo-router"
import { useState } from "react"
import { catalogItemOfferings } from "./catalog-item-model"
import type { CatalogItem } from "./catalog-item-presentation"

type Policy = {
  unavailable: boolean
  allowBookAhead: boolean
  hiddenOnStorefront: boolean
  platformListed: boolean
}

/**
 * What the online store shows for this item in the current Store: shown or
 * hidden online (POS keeps it), for sale at all (Store availability, which
 * also covers POS), unavailable (with or without requests ahead), the low
 * stock alert level, and a one-tap Out of stock / Back in stock.
 */
export function CatalogItemStorefrontCard({
  item,
  storeId,
}: {
  item: CatalogItem
  storeId: string
}) {
  const trpc = useTRPC()
  const router = useRouter()
  const queryClient = useQueryClient()
  const product = item.kind === "product"
  const offerings = catalogItemOfferings(item).filter(
    ({ offering, variant }) =>
      offering.status === "active" && variant.status === "active",
  )
  const savedListed = offerings.some(({ offering }) =>
    offering.stores.some(
      (store) => store.storeId === storeId && store.isAvailable,
    ),
  )
  const policy = useQuery(
    trpc.catalog.storefront.get.queryOptions(
      { storeId, catalogItemId: item.id },
      { retry: false, staleTime: 0 },
    ),
  )
  const productId = item.product?.id
  const lowStock = useQuery(
    trpc.inventory.lowStockLevel.queryOptions(
      { productId: productId ?? "" },
      { enabled: Boolean(productId), retry: false },
    ),
  )
  const [error, setError] = useState<string | null>(null)
  const availability = useMutation(
    trpc.catalog.setOfferingAvailability.mutationOptions(),
  )
  const save = useMutation(trpc.catalog.storefront.save.mutationOptions())
  // The whole change (writes, then the refetch) is one busy span; the
  // switches show the requested value meanwhile so a second tap can't undo it.
  const [working, setWorking] = useState(false)
  const [listedDraft, setListedDraft] = useState<boolean | null>(null)
  const [policyDraft, setPolicyDraft] = useState<Policy | null>(null)
  const busy = working
  const listed = listedDraft ?? savedListed
  const values = policy.data
    ? { ...policy.data, ...(policyDraft ?? {}) }
    : undefined

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries(trpc.catalog.getItem.pathFilter()),
      queryClient.invalidateQueries(trpc.catalog.listItemsPage.pathFilter()),
      queryClient.invalidateQueries(trpc.catalog.storefront.get.pathFilter()),
    ])
  }

  async function setListed(next: boolean) {
    if (working) return
    setWorking(true)
    setListedDraft(next)
    setError(null)
    try {
      for (const { offering } of offerings)
        await availability.mutateAsync({
          isAvailable: next,
          offeringId: offering.id,
          storeId,
        })
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn't save. Try again.",
      )
    } finally {
      await refresh()
      setListedDraft(null)
      setWorking(false)
    }
  }

  async function savePolicy(next: Partial<Policy>) {
    if (!values || working) return
    setWorking(true)
    setPolicyDraft({
      unavailable: next.unavailable ?? values.unavailable,
      allowBookAhead: next.allowBookAhead ?? values.allowBookAhead,
      hiddenOnStorefront: next.hiddenOnStorefront ?? values.hiddenOnStorefront,
      platformListed: next.platformListed ?? values.platformListed,
    })
    setError(null)
    try {
      await save.mutateAsync({
        storeId,
        catalogItemId: item.id,
        unavailable: next.unavailable ?? values.unavailable,
        allowBookAhead: next.allowBookAhead ?? values.allowBookAhead,
        hiddenOnStorefront:
          next.hiddenOnStorefront ?? values.hiddenOnStorefront,
        // Products only; omitted keeps the current listing.
        ...(product && next.platformListed !== undefined
          ? { platformListed: next.platformListed }
          : {}),
        expectedRevision: values.revision,
        clientOperationId: Crypto.randomUUID(),
      })
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn't save. Try again.",
      )
    } finally {
      await refresh()
      setPolicyDraft(null)
      setWorking(false)
    }
  }

  const level = lowStock.data?.lowStockLevel ?? null
  const disabled = busy || !values || item.status !== "active"

  return (
    <View testID="catalog-item-online-store">
      <SectionHeader title="Online store" />
      <View className="overflow-hidden rounded-[20px] bg-card shadow-sm">
        <View className="px-3.5">
          <ToggleRow
            disabled={disabled || !listed}
            onValueChange={(next) =>
              void savePolicy({ hiddenOnStorefront: !next })
            }
            sub={
              !listed
                ? "Turn on For sale first"
                : values?.hiddenOnStorefront
                  ? "Hidden online. Still in new sales in the shop"
                  : "Customers see it on your online store"
            }
            title="Show on online store"
            value={listed && !(values?.hiddenOnStorefront ?? false)}
          />
        </View>
        <View className="h-px bg-border mx-3.5" />
        <View className="px-3.5">
          <ToggleRow
            disabled={busy || !offerings.length || item.status !== "active"}
            onValueChange={(next) => void setListed(next)}
            sub={
              listed
                ? "In new sales and on the online store"
                : "Hidden from new sales and online"
            }
            title="For sale"
            value={listed}
          />
        </View>
        <View className="h-px bg-border mx-3.5" />
        <View className="px-3.5">
          <ToggleRow
            disabled={disabled}
            onValueChange={(next) =>
              void savePolicy(
                next ? { unavailable: true } : { unavailable: false },
              )
            }
            sub="Still listed, but customers can't order it now"
            title="Mark unavailable on store"
            value={values?.unavailable ?? false}
          />
        </View>
        <View className="h-px bg-border mx-3.5" />
        <View className="px-3.5">
          <ToggleRow
            disabled={disabled || !values?.unavailable}
            onValueChange={(next) => void savePolicy({ allowBookAhead: next })}
            sub={
              values?.unavailable
                ? "Customers can still ask for it ahead of time"
                : "Turns on when the item is unavailable"
            }
            title="Allow requests ahead"
            value={values?.allowBookAhead ?? false}
          />
        </View>
        {product ? (
          <>
            <View className="h-px bg-border mx-3.5" />
            <View className="px-3.5" testID="catalog-item-business-page">
              <ToggleRow
                disabled={disabled}
                onValueChange={(next) =>
                  void savePolicy({ platformListed: next })
                }
                sub={
                  values?.platformListed
                    ? "On your ẸwáTrade business page once your Store is listed"
                    : "Not on your ẸwáTrade business page"
                }
                title="Show on your business page"
                value={values?.platformListed ?? false}
              />
            </View>
          </>
        ) : null}
        {product && productId ? (
          <Pressable
            accessibilityLabel={`Low stock alert at ${level ?? "not set"}`}
            accessibilityRole="button"
            className="relative min-h-[56px] flex-row items-center gap-3 px-3.5 py-3"
            haptic
            onPress={() =>
              router.push({
                pathname: "/catalog-item-low-stock",
                params: {
                  catalogItemId: item.id,
                  productId,
                  name: item.name,
                  level: level ?? "",
                },
              })
            }
            testID="catalog-item-low-stock-level"
          >
            <RowDivider position="top" />
            <View className="min-w-0 flex-1">
              <Text className="text-sm font-bold [-rn-line-height:22] text-foreground">
                Low stock alert at
              </Text>
              <Text className="text-xs [-rn-line-height:22] text-muted-foreground">
                {level === null
                  ? "Not set. You'll still hear when it runs out."
                  : `You'll get an alert at ${level} left`}
              </Text>
            </View>
            <Text className="text-sm font-bold text-foreground">
              {level ?? "Set"}
            </Text>
            <Icon
              className="size-[16px] text-muted-foreground"
              name="ChevronRight"
            />
          </Pressable>
        ) : null}
      </View>
      {product && values ? (
        <View className="mt-3">
          <ActionButton
            disabled={disabled}
            isLoading={working && policyDraft !== null}
            loadingLabel="Saving…"
            onPress={() =>
              void savePolicy(
                values.unavailable
                  ? { unavailable: false }
                  : { unavailable: true, allowBookAhead: false },
              )
            }
            testID="catalog-item-stock-toggle"
            variant="outline"
          >
            {values.unavailable ? "Back in stock" : "Out of stock"}
          </ActionButton>
        </View>
      ) : null}
      {error || policy.error ? (
        <Text
          accessibilityLiveRegion="polite"
          className="mt-2 text-xs text-destructive"
        >
          {error ?? policy.error?.message}
        </Text>
      ) : null}
    </View>
  )
}
