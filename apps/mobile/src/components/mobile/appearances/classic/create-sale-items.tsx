import { ActionButton } from "@/components/mobile/action-button"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { catalogAvatarTint } from "@/components/mobile/catalog/catalog-shelf-model"
import { CatalogFreeSaleLines } from "@/components/mobile/create-sale/catalog-free-sale-lines"
import type { OfferingRow } from "@/components/mobile/create-sale/create-sale-model"
import type { SaleStepViewProps } from "@/components/mobile/create-sale/create-sale-presentation"
import { LinkBarcodeScreen } from "@/components/mobile/create-sale/link-barcode-screen"
import {
  SaleScanLayers,
  SaleScanNoticeCard,
} from "@/components/mobile/create-sale/sale-scan"
import {
  SaleScanAddedBar,
  SaleScanLinkedToast,
  SaleScanUnknownSheet,
} from "@/components/mobile/create-sale/sale-scan-overlays"
import {
  saleItemsLabel,
  saleUnitCount,
} from "@/components/mobile/create-sale/sale-unit-count"
import { useSaleScan } from "@/components/mobile/create-sale/use-sale-scan"
import { useSaleScanLink } from "@/components/mobile/create-sale/use-sale-scan-link"
import { FloatingSearchCaption } from "@/components/mobile/floating-search-field"
import { QaQuickFillButton } from "@/components/mobile/qa-quick-fill-button"
import { saleOfferingTitle } from "@/components/mobile/sale-item-picker"
import { getSaleOfferingStockLabel } from "@/components/mobile/sale-item-picker-model"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Skeleton, SkeletonGroup } from "@/components/ui/skeleton"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useBottomSearchScroll } from "@/hooks/use-bottom-search-scroll"
import { useColorScheme } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { itemsScrollRestore } from "@/lib/sale-step-motion"
import { cn } from "@/lib/utils"
import { formatMinorMoney } from "@ewatrade/utils"
import { searchMatch } from "@ewatrade/utils/search-rank"
import { useEffect, useRef } from "react"
import type { ScrollViewProps } from "react-native"
import { FlatList } from "react-native-css/components/FlatList"
import {
  KeyboardAwareScrollView,
  useKeyboardState,
} from "react-native-keyboard-controller"
import { ClassicSelectedOrderLine } from "./create-sale"

const money = (minor: number, currency: string) =>
  formatMinorMoney(minor, currency).replace(/\.00(?=\D*$)/, "")

type Entry =
  | { type: "label"; key: string; title: string; count: number; first: boolean }
  | {
      type: "line"
      key: string
      lineId: string
      offering: OfferingRow
      quantity: string
      first: boolean
      last: boolean
    }
  | {
      type: "choice"
      key: string
      offering: OfferingRow
      last: boolean
    }

/**
 * Step 1, owner revision (9 Oct 2026): every sellable item with inline Add and
 * quantity; items in the sale move to the top. The floating search sits at the
 * bottom with Proceed beside it and the sale total floating above (hidden while
 * typing); all of it slides away on scroll down.
 */
export function ClassicSaleItems({
  model,
  actionsHeight,
  onActionsHeightChange: setActionsHeight,
  itemsScroll,
}: SaleStepViewProps) {
  // Back to the same place in the list after Customer or Checkout.
  const listRef = useRef<{
    scrollToOffset: (params: { offset: number; animated: boolean }) => void
  } | null>(null)
  const restored = useRef(false)
  const viewport = useRef(0)
  const contentHeight = useRef(0)
  // Try once both sizes are known; either measurement can arrive last.
  const tryRestore = () => {
    if (restored.current || !itemsScroll) return
    if (!(viewport.current > 0) || !(contentHeight.current > 0)) return
    const offset = itemsScrollRestore(
      itemsScroll.current,
      contentHeight.current,
      viewport.current,
    )
    if (offset === null) return
    restored.current = true
    if (offset > 0) listRef.current?.scrollToOffset({ offset, animated: false })
  }
  const largeText = useLargeTextLayout()
  const scrollHide = useBottomSearchScroll()
  const scan = useSaleScan(model)
  const link = useSaleScanLink(model, scan)
  // While scanning, each added item shows at the top of the shortened list.
  useEffect(() => {
    if (scan.added && scan.scanning)
      listRef.current?.scrollToOffset({ offset: 0, animated: true })
  }, [scan.added, scan.scanning])
  // Typing a price, description or quantity: the floating footer would cover
  // the fields below the focused one, so it steps aside until the keyboard
  // closes. Searching keeps it (the footer holds the search field).
  const keyboardVisible = useKeyboardState((state) => state.isVisible)
  const {
    itemKind,
    isOffline,
    error,
    paymentMethod,
    selectedLines,
    selectedRows,
    selectedCustomer,
    totalMinor,
    currencyCode,
    updateQuantity,
    removeOffering,
    addOffering,
    proceedToCustomer,
    canUndoQuickFill,
    fillDraft,
    undoFill,
    choicesLoading,
    choicesError,
    retryChoices,
    allRows,
    productSearch,
    setProductSearch,
    fetchNextChoices,
    catalogFreeLines,
    hasSaleLines,
    saleLineCount,
    saleUnits,
  } = model
  const search = productSearch.trim()
  const matches = (offering: OfferingRow) =>
    !search ||
    (searchMatch(search, [
      { text: offering.itemName },
      { text: offering.displayName, weight: 0.9 },
      { text: offering.offeringName, weight: 0.9 },
      { text: offering.unitName, weight: 0.8 },
    ])?.coverage ?? 0) >= 0.5
  const lines = selectedLines.filter(
    (line): line is typeof line & { offering: OfferingRow } =>
      Boolean(line.offering) && matches(line.offering as OfferingRow),
  )
  const inSale = new Set(selectedLines.map((line) => line.offering?.id))
  const choices = allRows.filter((row) => !inSale.has(row.id))
  const entries: Entry[] = []
  if (lines.length) {
    entries.push({
      type: "label",
      key: "label:sale",
      title: "In this sale",
      count: lines.length,
      first: true,
    })
    lines.forEach((line, index) =>
      entries.push({
        type: "line",
        key: line.id,
        lineId: line.id,
        offering: line.offering,
        quantity: line.quantity,
        first: index === 0,
        last: index === lines.length - 1,
      }),
    )
  }
  if (choices.length) {
    entries.push({
      type: "label",
      key: "label:more",
      title: lines.length ? "More items" : "Items",
      count: choices.length,
      first: !lines.length,
    })
    choices.forEach((offering, index) =>
      entries.push({
        type: "choice",
        key: offering.id,
        offering,
        last: index === choices.length - 1,
      }),
    )
  }
  const canContinue = hasSaleLines && !model.actionsLocked
  const unitCount = saleUnitCount(saleUnits)

  return (
    <View className="flex-1">
      <FlatList
        ref={listRef as never}
        contentContainerClassName={cn(
          "grow px-4",
          // The docked scanner replaces the floating footer while open.
          scan.scanning ? "pb-4" : "pb-[var(--sale-items-bottom)]",
        )}
        onLayout={(event) => {
          viewport.current = event.nativeEvent.layout.height
          tryRestore()
        }}
        onContentSizeChange={(_, height) => {
          contentHeight.current = height
          tryRestore()
        }}
        renderScrollComponent={(props: ScrollViewProps) => (
          <KeyboardAwareScrollView
            {...props}
            bottomOffset={actionsHeight + 12}
            extraKeyboardSpace={0}
            disableScrollOnKeyboardHide
          />
        )}
        data={entries}
        keyExtractor={(entry) => entry.key}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onEndReached={fetchNextChoices}
        onEndReachedThreshold={0.35}
        // The person scrolling takes over from any pending restore.
        onScrollBeginDrag={() => {
          restored.current = true
        }}
        onScroll={(event) => {
          if (itemsScroll && restored.current)
            itemsScroll.current = event.nativeEvent.contentOffset.y
          scrollHide.onScroll(event)
        }}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View className="gap-3 pb-1">
            <SaleScanNoticeCard scan={scan} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Customer: ${selectedCustomer?.name ?? "Walk-in customer"}`}
              accessibilityState={{ disabled: !canContinue }}
              disabled={!canContinue}
              onPress={proceedToCustomer}
              className="min-h-16 flex-row items-center gap-3 py-2"
            >
              <View className="size-11 items-center justify-center rounded-full bg-muted">
                <Icon
                  name={selectedCustomer ? "User" : "ShoppingBag"}
                  className="size-5 text-muted-foreground"
                />
              </View>
              <Text className="flex-1 text-sm font-semibold text-foreground">
                {selectedCustomer?.name ?? "Walk-in customer"}
              </Text>
              {canContinue ? (
                <Icon
                  name="ChevronRight"
                  className="size-5 text-muted-foreground"
                />
              ) : null}
            </Pressable>
            {isOffline ? (
              <StatusBanner
                icon="Wind"
                message="Pending sync. Items, prices and stock must be checked before confirmation."
                title="Offline order"
                tone="warning"
              />
            ) : null}
            {error ? (
              <StatusBanner
                icon="AlertCircle"
                message={error}
                title="Check selected items"
                tone="destructive"
              />
            ) : null}
            {choicesError ? (
              <StatusBanner
                title="Catalog could not refresh"
                message={choicesError}
                tone="warning"
                actionLabel={isOffline ? undefined : "Try again"}
                onActionPress={isOffline ? undefined : retryChoices}
              />
            ) : null}
            <QaQuickFillButton
              canUndo={canUndoQuickFill}
              formId="mobile.order.create"
              isDirty={
                selectedLines.length > 0 ||
                catalogFreeLines.length > 0 ||
                Boolean(selectedCustomer) ||
                paymentMethod !== "cash"
              }
              onFill={fillDraft}
              onUndo={undoFill}
            />
            {itemKind === "service" ? null : (
              <CatalogFreeSaleLines model={model} />
            )}
          </View>
        }
        // Items already in the sale stay visible; the rest load below them.
        ListFooterComponent={
          choicesLoading && !search && entries.length && !choices.length ? (
            <View className="pt-[18px]">
              <SaleChoicesSkeleton />
            </View>
          ) : null
        }
        ListEmptyComponent={
          choicesLoading && !search ? (
            <SaleChoicesSkeleton />
          ) : catalogFreeLines.length && !search ? null : (
            <View className="items-center gap-1.5 rounded-[20px] border border-dashed border-border px-4 py-6">
              <Icon
                className="size-[22px] text-muted-foreground"
                name={search ? "Search" : "ReceiptText"}
              />
              <Text className="text-center text-base font-semibold text-foreground">
                {choicesLoading
                  ? "Loading Catalog"
                  : search
                    ? `No items match “${productSearch.trim()}”`
                    : "Nothing to sell yet"}
              </Text>
              <Text className="text-center text-sm text-muted-foreground">
                {choicesLoading
                  ? "Loading available goods and services."
                  : search
                    ? "Check the spelling, or search by unit."
                    : itemKind === "service"
                      ? "Items need a selling price and available stock in this store. Ask an owner to check the catalog."
                      : "No catalog yet? Tap “Type a price” to record the sale anyway."}
              </Text>
            </View>
          )
        }
        renderItem={({ item: entry }) =>
          entry.type === "label" ? (
            <View
              className={cn(
                "flex-row items-baseline justify-between pb-2",
                entry.first ? "pt-1" : "pt-[18px]",
              )}
            >
              <Text className="text-xl font-bold tracking-tight text-foreground">
                {entry.title}
              </Text>
              <Text className="text-xs font-extrabold tabular-nums text-muted-foreground">
                {entry.count}
              </Text>
            </View>
          ) : entry.type === "line" ? (
            <ClassicSelectedOrderLine
              disabled={model.actionsLocked}
              offering={entry.offering}
              onQuantityChange={(value) => updateQuantity(entry.lineId, value)}
              onRemove={() => removeOffering(entry.lineId)}
              position={{ first: entry.first, last: entry.last }}
              quantity={entry.quantity}
            />
          ) : (
            <SaleChoiceRow
              disabled={model.actionsLocked}
              last={entry.last}
              offering={entry.offering}
              onAdd={() => addOffering(entry.offering)}
            />
          )
        }
      />
      {scan.scanning ? null : (
        <BottomSearchFooter
          accessibilityLabel={
            itemKind === "service" ? "Search services" : "Search items"
          }
          alwaysShowSearch
          caption={
            <FloatingSearchCaption
              label={
                saleLineCount
                  ? saleItemsLabel(saleLineCount, unitCount)
                  : "Add the first item"
              }
              value={
                saleLineCount ? money(totalMinor, currencyCode) : undefined
              }
            />
          }
          hidden={scrollHide.hidden || keyboardVisible}
          layout={largeText ? "stacked" : "inline"}
          localSearch
          maxLength={160}
          onChangeText={setProductSearch}
          onHeightChange={setActionsHeight}
          placeholder={
            itemKind === "service" ? "Search services" : "Search items"
          }
          searchFocusRequest={scan.focusRequest}
          searchTrailingAction={
            scan.available && itemKind !== "service"
              ? {
                  accessibilityLabel: "Scan a barcode or QR code",
                  icon: "BarcodeScan",
                  onPress: scan.open,
                  testID: "sale-scan",
                }
              : undefined
          }
          totalCount={0}
          value={productSearch}
        >
          <ActionButton
            accessibilityLabel="Next: customer"
            className={largeText ? "w-full" : "min-h-[52px] w-[132px]"}
            disabled={!canContinue}
            onPress={proceedToCustomer}
            testID="sale-next-step"
            trailingIcon="ArrowRight"
          >
            Proceed
          </ActionButton>
        </BottomSearchFooter>
      )}
      <SaleScanAddedBar
        bottom={scan.scanning ? undefined : actionsHeight + 8}
        scan={scan}
      />
      <SaleScanLayers scan={scan} />
      <SaleScanLinkedToast
        bottom={scan.scanning ? 22 : actionsHeight + 8}
        name={link.linked}
      />
      <SaleScanUnknownSheet link={link} scan={scan} />
      {link.code ? (
        <LinkBarcodeScreen
          code={link.code}
          onClose={link.cancel}
          onLinked={link.done}
        />
      ) : null}
    </View>
  )
}

/** Placeholder rows shaped like SaleChoiceRow while the catalog loads. */
function SaleChoicesSkeleton() {
  return (
    <SkeletonGroup accessibilityLabel="Loading items">
      <View className="gap-2 pb-2">
        <Skeleton height={14} radius={4} width={96} />
      </View>
      <View className="border-b border-border">
        {[0.62, 0.48, 0.7, 0.55, 0.4].map((width, index, rows) => (
          <View
            key={width}
            className={cn(
              "min-h-[62px] flex-row items-center gap-2.5 py-3",
              index < rows.length - 1 && "border-b border-border",
            )}
          >
            <Skeleton height={42} radius={13} width={42} />
            <View className="min-w-0 flex-1 gap-1.5">
              <Skeleton height={14} radius={4} width={`${width * 100}%`} />
              <Skeleton height={12} radius={4} width="38%" />
            </View>
            <Skeleton height={36} radius={18} width={64} />
          </View>
        ))}
      </View>
    </SkeletonGroup>
  )
}

function SaleChoiceRow({
  disabled,
  last,
  offering,
  onAdd,
}: {
  disabled: boolean
  last: boolean
  offering: OfferingRow
  onAdd: () => void
}) {
  const largeText = useLargeTextLayout()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const tint = catalogAvatarTint(
    offering.itemName,
    offering.kind === "service" ? "service" : "product",
  )
  const blocked = Boolean(offering.disabledReason)
  const stock = getSaleOfferingStockLabel({
    availableQuantity: offering.availableQuantity,
    kind: offering.kind,
    unitName: offering.unitName ?? offering.offeringName,
  })
  return (
    <View>
      <View
        className={cn(
          "min-h-[62px] gap-2.5 py-3",
          !largeText && "flex-row items-center",
          !last && "border-b border-border",
          blocked && "opacity-60",
        )}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette[tint],
            borderRadius: 13,
            height: 56,
            justifyContent: "center",
            width: 56,
          }}
        >
          <Text
            maxFontSizeMultiplier={1.3}
            style={{
              color: palette[`${tint}Foreground`],
              fontSize: 16,
              fontWeight: "800",
            }}
          >
            {Array.from(offering.itemName.trim())[0]?.toUpperCase() ?? "?"}
          </Text>
        </View>
        <View className="min-w-0 flex-1">
          <Text
            numberOfLines={largeText ? undefined : 1}
            className="text-base font-semibold text-foreground"
          >
            {saleOfferingTitle(offering)}
          </Text>
          <Text className="text-sm text-muted-foreground">
            {[
              offering.fixedPriceMinor === null
                ? "No price"
                : money(offering.fixedPriceMinor, offering.currencyCode),
              blocked ? null : stock,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
        {blocked ? (
          <View
            style={{
              backgroundColor: palette.rose,
              borderRadius: 999,
              justifyContent: "center",
              minHeight: 20,
              paddingHorizontal: 8,
            }}
          >
            <Text
              style={{
                color: palette.roseForeground,
                fontSize: 16,
                fontWeight: "700",
                includeFontPadding: false,
              }}
            >
              {offering.disabledReason}
            </Text>
          </View>
        ) : (
          <Pressable
            accessibilityLabel={`Add ${offering.displayName}`}
            accessibilityRole="button"
            disabled={disabled}
            haptic
            onPress={onAdd}
            className="size-12 items-center justify-center rounded-full bg-primary/10 active:bg-primary/20"
          >
            <Icon className="size-5 text-primary" name="Plus" />
          </Pressable>
        )}
      </View>
    </View>
  )
}
