import { ActionButton } from "@/components/mobile/action-button"
import {
  catalogItemOfferings,
  catalogItemUnavailable,
} from "@/components/mobile/catalog-item/catalog-item-model"
import type {
  CatalogItemOverviewProps,
  CatalogItemScreenProps,
} from "@/components/mobile/catalog-item/catalog-item-presentation"
import { catalogItemShareMessage } from "@/components/mobile/catalog-item/catalog-item-share"
import { CatalogItemStorefrontCard } from "@/components/mobile/catalog-item/catalog-item-storefront-card"
import {
  CatalogItemThumb,
  CatalogSavedPhotos,
} from "@/components/mobile/catalog-item/catalog-saved-photos"
import { ProductBarcodes } from "@/components/mobile/catalog-item/offering-barcode-editor"
import { ProductUsageEditor } from "@/components/mobile/catalog-item/product-usage-editor"
import { flattenSaleOfferings } from "@/components/mobile/create-sale/create-sale-model"
import { EmptyState } from "@/components/mobile/empty-state"
import {
  QuickActionRow,
  RowDivider,
  SectionHeader,
  StatusPill,
} from "@/components/mobile/green-till/kit"
import { ItemReviewsSection } from "@/components/mobile/product-reviews/item-reviews-section"
import { QueryRefreshControl } from "@/components/mobile/query-refresh-control"
import { MobileScreen } from "@/components/mobile/screen"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { MotionView } from "@/components/ui/motion"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useColorScheme } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { GREEN_TILL_THEME, type GreenTillTint } from "@/lib/green-till-theme"
import { canEditMobileCatalog, normalizeMobileRole } from "@/lib/mobile-roles"
import { cn } from "@/lib/utils"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import {
  productUsageDescriptions,
  productUsageLabels,
} from "@ewatrade/utils/product-usage"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import { StatusBar } from "expo-status-bar"
import { useState } from "react"
import { Text as NativeText, ScrollView, Share } from "react-native"

type OfferingEntry = ReturnType<typeof catalogItemOfferings>[number]
type StockBalance = NonNullable<
  CatalogItemOverviewProps["item"]["product"]
>["stockBalances"][number]

const overviewContent = "gap-4 px-[18px] pb-12"
const itemIdentityRow = "flex-row items-center gap-3"
const itemIdentityDetails = "min-w-0 flex-1 gap-1"
const priceCard = "rounded-[20px] bg-card shadow-sm"
const priceHeader = "h-[34px] flex-row items-center gap-2 bg-muted px-3.5"
const stockColumn = "w-16"
const priceColumn = "w-[84px]"
const aboutCard = "rounded-[20px] bg-card px-3.5 shadow-sm"
const aboutRow = "flex-row items-center gap-3 py-3"

function CatalogItemHeader({
  category,
  onBack,
}: {
  category?: string | null
  onBack: () => void
}) {
  return (
    <View className="min-h-11 flex-row items-center gap-2.5">
      <Pressable
        accessibilityLabel="Back to catalog"
        accessibilityRole="button"
        className="size-11 items-center justify-center rounded-full bg-card shadow-sm"
        haptic
        onPress={onBack}
      >
        <Icon className="size-[20px] text-foreground" name="ArrowLeft" />
      </Pressable>
      <Text
        numberOfLines={1}
        className="min-w-0 flex-1 text-xs font-bold text-muted-foreground"
      >
        {category ? `Catalog · ${category}` : "Catalog"}
      </Text>
    </View>
  )
}

// 03 Price List: compact header, quick actions, variant filter and a price
// table with stock per option. Photos and the description sit at the bottom.
export function ClassicCatalogItemOverview({
  item,
  onBack,
  onCreateOrder,
  onCreateSelectedOrder,
  onOpenServiceJobs,
  onStockIn,
  onRecordUse,
  storeId,
  cachedAt,
}: CatalogItemOverviewProps) {
  const [variantFilter, setVariantFilter] = useState<string>()
  const [editingImages, setEditingImages] = useState(false)
  const largeText = useLargeTextLayout()
  const { profile } = useAuthContext()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const canEditImages = canEditMobileCatalog(profile) && !offline && !cachedAt
  // Matches the API: only Owners and Admins change Product usage.
  const canManageUsage =
    ["OWNER", "ADMIN"].includes(normalizeMobileRole(profile?.role)) &&
    !offline &&
    !cachedAt
  const offerings = catalogItemOfferings(item).filter(
    ({ offering, variant }) =>
      offering.status === "active" &&
      variant.status === "active" &&
      offering.stores.some(
        (store) => store.storeId === storeId && store.isAvailable,
      ),
  )
  // Internal use Products never reach customer orders (the API agrees).
  const internalUse = item.product?.usage === "INTERNAL_USE"
  // Returnables (crates, cylinders) are never sold or stocked: Returnables tracks them.
  const returnable = item.product?.usage === "RETURNABLE"
  const router = useRouter()
  // Stock consumed inside the business is recorded for Internal use or Both.
  const usable = internalUse || item.product?.usage === "BOTH"
  const sellable =
    item.status === "active" && !internalUse && !returnable
      ? flattenSaleOfferings(
          [
            {
              ...item,
              variants: item.variants.filter(
                (variant) => variant.status === "active",
              ),
            },
          ],
          storeId,
        )
      : []
  const isSellable = (entry: OfferingEntry) =>
    sellable.some((choice) => choice.id === entry.offering.id)
  const sellableOfferings = offerings.filter(isSellable)
  const product = item.kind === "product"
  const variants = item.variants.filter((variant) =>
    offerings.some((entry) => entry.variant.id === variant.id),
  )
  const activeFilter = variants.some((variant) => variant.id === variantFilter)
    ? variantFilter
    : undefined
  const rows = offerings.filter(
    (entry) => !activeFilter || entry.variant.id === activeFilter,
  )
  const stockFor = (entry: OfferingEntry) => {
    const unit = item.product?.currentUnitConfiguration?.units.find(
      (candidate) =>
        candidate.id === entry.offering.productUnit?.inventoryUnitId,
    )
    return item.product?.stockBalances.find(
      (balance) =>
        balance.storeId === storeId &&
        balance.variantId === entry.variant.id &&
        (unit?.stockBehavior === "packaged_stock"
          ? balance.kind === "packaged_stock" &&
            balance.inventoryUnitId === unit.id
          : balance.kind === "shared_pool"),
    )
  }
  const reason = internalUse
    ? canManageUsage
      ? "This internal-use item is hidden from customer orders. Change its usage below to sell it."
      : "Internal-use goods are hidden from customer orders."
    : !offerings.length
      ? "Add an active option with a price before this item can be ordered."
      : offerings.every(
            (entry) => entry.offering.pricingPolicy === "quote_required",
          )
        ? "Every option needs a quote before it can be sold."
        : "Add an active option with a price and available stock to sell this item."
  const newOrder = () => {
    const [only] = sellableOfferings
    if (!only) return
    if (sellableOfferings.length === 1 && onCreateSelectedOrder)
      onCreateSelectedOrder(only.offering.id)
    else onCreateOrder()
  }
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [sharing, setSharing] = useState(false)
  // Sharing never publishes: the link is added only when the product is
  // already public for this Store; otherwise the name and prices go alone.
  const share = async () => {
    if (sharing) return
    setSharing(true)
    try {
      const read =
        item.kind === "product" && !offline && !cachedAt
          ? await queryClient
              .fetchQuery(
                trpc.catalog.productShare.queryOptions(
                  { itemId: item.id },
                  { staleTime: 0, retry: false },
                ),
              )
              .catch(() => null)
          : null
      const { message } = catalogItemShareMessage({
        name: item.name,
        prices: offerings.map(
          (entry) => `${entry.offering.name}: ${wholeMoney(entry.price)}`,
        ),
        storeId,
        read,
      })
      await Share.share({ message })
    } catch {
      // Cancelling or a closed sheet is neutral.
    } finally {
      setSharing(false)
    }
  }
  return (
    <MobileScreen
      contentClassName={overviewContent}
      refreshControl={<QueryRefreshControl />}
      scroll
      keyboardAutoScrollEnabled={false}
      testID="catalog-item-overview"
    >
      <CatalogItemHeader category={item.category} onBack={onBack} />
      <View className={itemIdentityRow}>
        <CatalogItemThumb
          key={offline ? "offline" : storeId}
          item={item}
          storeId={offline ? undefined : storeId}
          optionVariantId={activeFilter}
          onOpenImages={
            canEditImages ? () => setEditingImages(true) : undefined
          }
        />
        <View className={itemIdentityDetails}>
          <Text
            accessibilityRole="header"
            className="text-[21px] font-extrabold leading-[25px] tracking-tight text-foreground"
          >
            {item.name}
          </Text>
          <View className="flex-row flex-wrap items-center gap-1.5">
            <KindPill service={!product} />
            <StatusPill
              tone={item.status === "active" ? "ok" : "muted"}
              label={
                item.status === "active"
                  ? "Active"
                  : item.status === "draft"
                    ? "Draft"
                    : "Archived"
              }
            />
          </View>
        </View>
      </View>
      {cachedAt ? (
        <StatusBanner
          tone="warning"
          icon="Wind"
          title="Saved item"
          message={`As of ${cachedAt}. Stock and prices may have changed.`}
        />
      ) : null}
      {editingImages ? (
        <CatalogSavedPhotos
          item={item}
          editing
          onEditingChange={setEditingImages}
        />
      ) : null}
      <QuickActionRow
        actions={
          returnable
            ? [
                {
                  gold: true,
                  icon: "Package",
                  label: "Returnables",
                  onPress: () => router.push("/returnables-modal"),
                },
                {
                  disabled: !canEditImages,
                  icon: "Image",
                  label: "Images",
                  onPress: () => setEditingImages(true),
                },
              ]
            : [
                // An Internal use Product can never be ordered, so Record use leads.
                ...(internalUse
                  ? []
                  : [
                      {
                        disabled: !sellableOfferings.length,
                        gold: true,
                        icon: "Plus" as const,
                        label: "New order",
                        onPress: newOrder,
                      },
                    ]),
                product
                  ? {
                      disabled: !onStockIn || Boolean(cachedAt),
                      icon: "Download",
                      label: "Stock in",
                      onPress: () =>
                        onStockIn?.(
                          activeFilter ? { variantId: activeFilter } : {},
                        ),
                    }
                  : {
                      disabled: !onOpenServiceJobs,
                      icon: "Wrench",
                      label: "Jobs",
                      onPress: () => onOpenServiceJobs?.(),
                    },
                ...(product && usable
                  ? [
                      {
                        disabled: !onRecordUse || Boolean(cachedAt),
                        gold: internalUse,
                        icon: "Upload" as const,
                        label: "Record use",
                        onPress: () =>
                          onRecordUse?.(
                            activeFilter ? { variantId: activeFilter } : {},
                          ),
                      },
                    ]
                  : []),
                {
                  disabled: !canEditImages,
                  icon: "Image",
                  label: "Images",
                  onPress: () => setEditingImages(true),
                },
                {
                  disabled: sharing,
                  icon: "Share",
                  label: "Share",
                  onPress: () => void share(),
                },
              ]
        }
      />
      {returnable ? (
        <StatusBanner
          tone="primary"
          icon="Package"
          title="Returnable"
          message="Goes out with orders and comes back. Add it at checkout; track who holds it in Returnables."
        />
      ) : !sellableOfferings.length ? (
        <StatusBanner
          tone="warning"
          icon="Tag"
          title={internalUse ? "For business use only" : "No sellable options"}
          message={reason}
        />
      ) : null}
      {offerings.length && !returnable ? (
        <View className="gap-2.5">
          {variants.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-2 py-1"
            >
              <FilterChip
                count={offerings.length}
                label="All"
                selected={!activeFilter}
                onPress={() => setVariantFilter(undefined)}
              />
              {variants.map((variant) => (
                <FilterChip
                  key={variant.id}
                  count={
                    offerings.filter((entry) => entry.variant.id === variant.id)
                      .length
                  }
                  label={variant.name}
                  selected={activeFilter === variant.id}
                  onPress={() => setVariantFilter(variant.id)}
                />
              ))}
            </ScrollView>
          ) : null}
          <View className={priceCard}>
            <View className="overflow-hidden rounded-[20px]">
              {largeText ? null : (
                <View className={priceHeader}>
                  <TableHead className="flex-1">Option</TableHead>
                  <TableHead className={cn(stockColumn, "text-right")}>
                    {product ? "Stock" : "Work"}
                  </TableHead>
                  <TableHead className={cn(priceColumn, "text-right")}>
                    Price
                  </TableHead>
                </View>
              )}
              {rows.map((entry, index) => (
                <PriceRow
                  key={entry.offering.id}
                  entry={entry}
                  first={index === 0}
                  largeText={largeText}
                  product={product}
                  stock={product ? stockFor(entry) : undefined}
                  onPress={
                    isSellable(entry) && onCreateSelectedOrder
                      ? () => onCreateSelectedOrder(entry.offering.id)
                      : undefined
                  }
                />
              ))}
            </View>
          </View>
        </View>
      ) : null}
      {storeId && canEditImages && !returnable && !internalUse ? (
        <CatalogItemStorefrontCard item={item} storeId={storeId} />
      ) : null}
      {product && !offline && !cachedAt ? (
        <ItemReviewsSection catalogItemId={item.id} />
      ) : null}
      <View>
        <SectionHeader title="About" />
        <View className={aboutCard}>
          {item.description ? (
            <Text className="py-3 text-xs [-rn-line-height:22] text-muted-foreground">
              {item.description}
            </Text>
          ) : null}
          {item.category ? (
            <AboutRow
              border={Boolean(item.description)}
              icon="LayoutGrid"
              tint="mint"
              title={item.category}
              sub="Category"
            />
          ) : null}
          <AboutRow
            border={Boolean(item.description || item.category)}
            icon={product ? "Package" : "Wrench"}
            tint={product ? "sky" : "lilac"}
            title={
              returnable
                ? "Returnable item"
                : product
                  ? "Stock-tracked item"
                  : "Service"
            }
            sub={
              returnable
                ? "Counted per customer until it comes back"
                : product
                  ? "Stock moves when orders are fulfilled"
                  : "Work is tracked in Service jobs"
            }
          />
          {item.product && !canManageUsage ? (
            <AboutRow
              border
              icon="Tag"
              tint="amber"
              title={productUsageLabels[item.product.usage]}
              sub={productUsageDescriptions[item.product.usage]}
            />
          ) : null}
        </View>
      </View>
      {item.product && canManageUsage ? (
        <ProductUsageEditor
          key={`${item.id}:${String(item.product.updatedAt)}`}
          itemId={item.id}
          updatedAt={item.product.updatedAt}
          usage={item.product.usage}
        />
      ) : null}
      {product && canEditImages ? (
        <ProductBarcodes
          catalogItemId={item.id}
          options={offerings.flatMap(({ offering, variant }) =>
            offering.productUnit
              ? [
                  {
                    offeringId: offering.id,
                    name: offering.name,
                    variantName: variant.name,
                    barcode: offering.productUnit.barcode ?? null,
                  },
                ]
              : [],
          )}
        />
      ) : null}
      {editingImages ? null : (
        <CatalogSavedPhotos
          item={item}
          editing={false}
          optionVariantId={activeFilter}
          onEditingChange={setEditingImages}
        />
      )}
    </MobileScreen>
  )
}

function TableHead({
  children,
  className,
}: { children: string; className: string }) {
  return (
    <Text
      className={cn(
        "text-xs font-extrabold uppercase tracking-[0.8px] text-muted-foreground",
        className,
      )}
    >
      {children}
    </Text>
  )
}

function PriceRow({
  entry,
  first,
  largeText,
  onPress,
  product,
  stock,
}: {
  entry: OfferingEntry
  first: boolean
  largeText: boolean
  onPress?: () => void
  product: boolean
  stock?: StockBalance
}) {
  const { offering, variant, price } = entry
  const quote = offering.pricingPolicy === "quote_required"
  const priceLabel = quote
    ? "Quote"
    : offering.fixedPriceMinor === null
      ? "Not set"
      : wholeMoney(price)
  const sub = [variant.name, offering.productUnit?.sku]
    .filter(Boolean)
    .join(" · ")
  const priceText = (
    <Text
      className={cn(
        "text-right tabular-nums",
        quote || offering.fixedPriceMinor === null
          ? "text-xs font-bold text-muted-foreground"
          : "text-sm font-extrabold text-foreground",
        !largeText && priceColumn,
      )}
    >
      {priceLabel}
    </Text>
  )
  const stockText = product ? (
    stock ? (
      <View
        className={largeText ? "flex-row items-baseline gap-1.5" : stockColumn}
      >
        <Text className="text-right text-xs font-bold tabular-nums text-foreground">
          {largeText ? `${stock.onHandQuantity} on hand` : stock.onHandQuantity}
        </Text>
        <Text className="text-right text-xs font-semibold tabular-nums text-muted-foreground">
          {`${stock.reservedQuantity} res.`}
        </Text>
      </View>
    ) : (
      <Text
        className={cn(
          "text-right text-xs font-bold text-muted-foreground",
          !largeText && stockColumn,
        )}
      >
        —
      </Text>
    )
  ) : (
    <Text
      className={cn(
        "text-right text-xs font-semibold text-muted-foreground",
        !largeText && stockColumn,
      )}
    >
      Job
    </Text>
  )
  const content = (
    <>
      {first ? null : <RowDivider position="top" />}
      <View className="min-w-0 flex-1">
        <Text className="text-xs font-bold text-foreground">
          {offering.name}
        </Text>
        {sub ? (
          <Text className="text-xs text-muted-foreground">{sub}</Text>
        ) : null}
      </View>
      {largeText ? (
        <View className="flex-row items-center justify-between gap-3">
          {stockText}
          {priceText}
        </View>
      ) : (
        <>
          {stockText}
          {priceText}
        </>
      )}
    </>
  )
  const className = priceRowClassName(largeText)
  const label = `${offering.name}, ${variant.name}, ${quote ? "quote required" : priceLabel === "Not set" ? "price not set" : priceLabel}${
    stock ? `, ${stock.onHandQuantity} on hand` : ""
  }`
  return onPress ? (
    <Pressable
      accessibilityHint="Starts an order with this option"
      accessibilityLabel={label}
      accessibilityRole="button"
      className={className}
      haptic
      onPress={onPress}
    >
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLabel={label} className={className}>
      {content}
    </View>
  )
}

function priceRowClassName(largeText: boolean) {
  return cn("min-h-14 gap-2 px-3.5 py-2", !largeText && "flex-row items-center")
}

function FilterChip({
  count,
  label,
  onPress,
  selected,
}: {
  count: number
  label: string
  onPress: () => void
  selected: boolean
}) {
  // Border width stays the same in both states (Android drops the label of a
  // chip whose border disappears on selection).
  return (
    <Pressable
      accessibilityLabel={`${label}, ${count} option${count === 1 ? "" : "s"}`}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      className={cn(
        "min-h-[34px] flex-row items-center gap-1.5 rounded-full border px-3.5",
        selected ? "border-foreground bg-foreground" : "border-border bg-card",
      )}
      haptic
      onPress={onPress}
    >
      <Text
        className={cn(
          "text-xs font-bold",
          selected ? "text-background" : "text-muted-foreground",
        )}
      >
        {label}
      </Text>
      <Text
        className={cn(
          "text-xs font-bold opacity-70 tabular-nums",
          selected ? "text-background" : "text-muted-foreground",
        )}
      >
        {count}
      </Text>
    </Pressable>
  )
}

function KindPill({ service }: { service: boolean }) {
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const fg = service ? palette.lilacForeground : palette.skyForeground
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: service ? palette.lilac : palette.sky,
        borderRadius: 999,
        flexDirection: "row",
        gap: 4,
        minHeight: 26,
        paddingVertical: 2,
        justifyContent: "center",
        marginTop: 3,
        paddingHorizontal: 8,
      }}
    >
      <Icon
        className="size-[11px]"
        color={fg}
        name={service ? "Wrench" : "Package"}
      />
      <NativeText
        maxFontSizeMultiplier={1.4}
        style={{
          color: fg,
          fontSize: 16,
          fontWeight: "700",
          includeFontPadding: false,
          lineHeight: 22,
          textAlignVertical: "center",
        }}
      >
        {service ? "Service" : "Goods"}
      </NativeText>
    </View>
  )
}

const wholeMoney = (value: string) => value.replace(/\.00(?=\D*$)/, "")

function AboutRow({
  border,
  icon,
  sub,
  tint,
  title,
}: {
  border: boolean
  icon: IconKeys
  sub: string
  tint: GreenTillTint
  title: string
}) {
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  return (
    <View className={cn(aboutRow, border && "border-t border-border")}>
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette[tint],
          borderRadius: 11,
          height: 36,
          justifyContent: "center",
          width: 36,
        }}
      >
        <Icon
          className="size-[17px]"
          color={palette[`${tint}Foreground`]}
          name={icon}
        />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold text-foreground">{title}</Text>
        <Text className="text-xs text-muted-foreground">{sub}</Text>
      </View>
    </View>
  )
}

function CatalogItemOverviewSkeleton({ onBack }: { onBack: () => void }) {
  const largeText = useLargeTextLayout()
  const priceValues = (
    <>
      <View className={cn("items-end gap-2", !largeText && stockColumn)}>
        <Skeleton height={9} width={22} />
        <Skeleton height={9} width={36} />
      </View>
      <View className={cn("items-end", !largeText && priceColumn)}>
        <Skeleton height={11} width={48} />
      </View>
    </>
  )

  return (
    <MobileScreen
      contentClassName={overviewContent}
      scroll
      keyboardAutoScrollEnabled={false}
    >
      <CatalogItemHeader onBack={onBack} />
      <SkeletonGroup accessibilityLabel="Loading item">
        <View className="gap-4">
          <View className={itemIdentityRow}>
            <Skeleton height={62} radius={18} width={62} />
            <View className={itemIdentityDetails}>
              <View className="h-[25px] justify-center">
                <Skeleton height={16} width="65%" />
              </View>
              <View className="mt-[3px] flex-row items-center gap-1.5">
                <Skeleton height={26} radius={13} width={72} />
                <Skeleton height={26} radius={13} width={52} />
              </View>
            </View>
          </View>
          <View
            className={cn(
              "mb-1 mt-[18px]",
              largeText ? "flex-row flex-wrap gap-y-3" : "flex-row gap-1.5",
            )}
          >
            {(["order", "operation", "Images", "Share"] as const).map(
              (action) => (
                <View
                  className={cn(
                    "items-center gap-[7px]",
                    largeText ? "w-1/2" : "flex-1",
                  )}
                  key={action}
                >
                  <Skeleton height={54} radius={18} width={54} />
                  {action === "Images" || action === "Share" ? (
                    <Text className="text-center text-xs font-bold [-rn-line-height:22] text-foreground">
                      {action}
                    </Text>
                  ) : (
                    <View className="h-[22px] justify-center">
                      <Skeleton height={9} width={48} />
                    </View>
                  )}
                </View>
              ),
            )}
          </View>
          <View className={priceCard}>
            <View className="overflow-hidden rounded-[20px]">
              {largeText ? null : (
                <View className={priceHeader}>
                  <TableHead className="flex-1">Option</TableHead>
                  <View className={cn("items-end", stockColumn)}>
                    <Skeleton height={9} width={42} />
                  </View>
                  <TableHead className={cn(priceColumn, "text-right")}>
                    Price
                  </TableHead>
                </View>
              )}
              <View className={priceRowClassName(largeText)}>
                <View className={cn("min-w-0 gap-2", !largeText && "flex-1")}>
                  <Skeleton height={10} width="42%" />
                  <Skeleton height={10} width="65%" />
                </View>
                {largeText ? (
                  <View className="flex-row items-center justify-between gap-3">
                    {priceValues}
                  </View>
                ) : (
                  priceValues
                )}
              </View>
            </View>
          </View>
          <View>
            <SectionHeader title="About" />
            <View className={aboutCard}>
              <View className={aboutRow}>
                <Skeleton height={36} radius={11} width={36} />
                <View className="h-[42px] min-w-0 flex-1 justify-center gap-2">
                  <Skeleton height={11} width="55%" />
                  <Skeleton height={10} width="80%" />
                </View>
              </View>
            </View>
          </View>
        </View>
      </SkeletonGroup>
    </MobileScreen>
  )
}

export function ClassicCatalogItemScreen(props: CatalogItemScreenProps) {
  const { colorScheme } = useColorScheme()
  const unavailable = catalogItemUnavailable(props)
  const [itemReadyOnOpen] = useState(() => Boolean(props.item))
  return (
    <View className="flex-1 bg-background">
      <StatusBar animated style={colorScheme === "dark" ? "light" : "dark"} />
      {props.item && props.storeId ? (
        <MotionView animate={!itemReadyOnOpen} fill>
          <ClassicCatalogItemOverview
            key={props.item.id}
            {...props}
            item={props.item}
          />
        </MotionView>
      ) : props.isPending && !props.isOffline ? (
        <CatalogItemOverviewSkeleton onBack={props.onBack} />
      ) : (
        <MobileScreen
          contentClassName={overviewContent}
          scroll
          keyboardAutoScrollEnabled={false}
        >
          <ActionButton variant="ghost" icon="ArrowLeft" onPress={props.onBack}>
            Back to catalog
          </ActionButton>
          <EmptyState
            icon="Package"
            title={unavailable.title}
            message={unavailable.message}
          />
          {!props.isPending && !props.isOffline && props.onRetry ? (
            <ActionButton variant="outline" onPress={props.onRetry}>
              Try again
            </ActionButton>
          ) : null}
        </MobileScreen>
      )}
    </View>
  )
}
