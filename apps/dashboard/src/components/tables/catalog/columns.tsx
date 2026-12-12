"use client"

import { CatalogIllustrationPreview } from "@/components/catalog-item/catalog-illustration-preview"
import { CatalogPhotoPreview } from "@/components/catalog-item/catalog-photo-preview"
import { selectColumn } from "@/components/tables/core"
import { cn } from "@/utils"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Badge, Button } from "@ewatrade/ui"
import { productUsageLabels } from "@ewatrade/utils/product-usage"
import { Package01Icon, ToolsIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ColumnDef } from "@tanstack/react-table"

import { catalogItemDetail } from "./catalog-display"
import { CatalogItemActions } from "./item-actions"

export type CatalogRow =
  RouterOutputs["catalog"]["listDirectoryPage"]["items"][number]

export function getCatalogPrice(item: CatalogRow) {
  const offering = primaryOffering(item)
  return offering
    ? formatPrice(
        offering.fixedPriceMinor,
        offering.currencyCode,
        offering.pricingPolicy,
      )
    : "—"
}

export function getCatalogStock(item: CatalogRow) {
  const balance = item.product?.stockBalances[0]
  return balance?.availableQuantity != null
    ? `${balance.availableQuantity} ${balance.inventoryUnitName}`
    : "—"
}

export function primaryOffering(item: CatalogRow) {
  return item.primaryOffering
}

export function itemDetail(item: CatalogRow) {
  if (item.variantCount !== 1) return `${item.variantCount} variants`
  return catalogItemDetail({
    itemName: item.name,
    offeringCount: item.offeringCount,
    offeringName: item.primaryOffering?.name,
    variantName: item.primaryVariantName,
  })
}

export function formatPrice(
  value: number | null,
  currencyCode: string,
  pricingPolicy: string,
) {
  if (pricingPolicy === "order_total") return "Enter price during order"
  if (value === null)
    return pricingPolicy === "quote_required" ? "Quote" : "Price not set"
  return new Intl.NumberFormat("en-NG", {
    currency: currencyCode,
    style: "currency",
  }).format(value / 100)
}

export function CatalogItemThumbnail({
  item,
  storeId,
  className,
}: {
  item: CatalogRow
  storeId: string
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted",
        className,
      )}
    >
      {item.photos.find((photo) => photo.storeId === storeId) ? (
        <CatalogPhotoPreview
          size="thumbnail"
          assetId={
            item.photos.find((photo) => photo.storeId === storeId)?.assetId ??
            ""
          }
          storeId={storeId}
          label={item.name}
        />
      ) : item.illustrations.find((entry) => entry.storeId === storeId) ? (
        <CatalogIllustrationPreview
          compact
          illustrationId={
            item.illustrations.find((entry) => entry.storeId === storeId)
              ?.illustrationId ?? ""
          }
        />
      ) : (
        <HugeiconsIcon
          icon={item.kind === "service" ? ToolsIcon : Package01Icon}
          className="size-4 text-muted-foreground"
        />
      )}
    </div>
  )
}

export function CatalogKindBadge({
  item,
  className,
}: { item: CatalogRow; className?: string }) {
  return (
    <Badge
      className={cn(
        "rounded-full",
        item.kind === "service"
          ? "bg-accent text-accent-foreground"
          : "bg-secondary text-secondary-foreground",
        className,
      )}
    >
      {item.kind === "service" ? "Service" : "Goods"}
    </Badge>
  )
}

export function createCatalogColumns(
  storeId = "",
  openDetail: (itemId: string) => void = () => {},
): ColumnDef<CatalogRow>[] {
  return [
    selectColumn((item) => item.name),
    {
      id: "item",
      accessorKey: "name",
      header: "Item",
      size: 320,
      minSize: 240,
      maxSize: 500,
      enableHiding: false,
      meta: {
        headerLabel: "Item",
        sticky: true,
        reorderable: false,
        sortField: "name",
        className:
          "z-20 bg-background group-hover:bg-muted/40 group-aria-selected:bg-muted/60 md:sticky",
        skeleton: { type: "avatar-text", width: "w-32" },
      },
      cell: ({ row }) => (
        <div className="flex min-w-0 items-center gap-3">
          <CatalogItemThumbnail item={row.original} storeId={storeId} />
          <div className="min-w-0">
            <Button
              type="button"
              variant="link"
              size="sm"
              data-catalog-open={row.original.id}
              className="block h-auto max-w-full truncate p-0 text-left text-[15px] font-bold text-foreground"
              onClick={() => openDetail(row.original.id)}
            >
              {row.original.name}
            </Button>
            <p className="truncate text-sm text-muted-foreground">
              {itemDetail(row.original)}
              {row.original.product
                ? ` · ${productUsageLabels[row.original.product.usage ?? "FOR_SALE"]}`
                : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "kind",
      accessorKey: "kind",
      header: "Type",
      size: 130,
      minSize: 110,
      maxSize: 180,
      meta: {
        headerLabel: "Type",
        sortField: "kind",
        skeleton: { type: "badge", width: "w-20" },
      },
      cell: ({ row }) => <CatalogKindBadge item={row.original} />,
    },
    {
      id: "price",
      header: "Price",
      size: 180,
      minSize: 140,
      maxSize: 240,
      meta: {
        headerLabel: "Price",
        skeleton: { type: "text", width: "w-24" },
      },
      cell: ({ row }) => (
        <span className="text-[15px] font-bold tabular-nums">
          {getCatalogPrice(row.original)}
        </span>
      ),
    },
    {
      id: "stock",
      header: "In stock",
      size: 180,
      minSize: 140,
      maxSize: 240,
      meta: {
        headerLabel: "In stock",
        skeleton: { type: "text", width: "w-20" },
      },
      cell: ({ row }) => (
        <span className="text-muted-foreground tabular-nums">
          {getCatalogStock(row.original)}
        </span>
      ),
    },
    {
      id: "status",
      accessorKey: "status",
      header: "Status",
      size: 140,
      minSize: 120,
      maxSize: 180,
      meta: {
        headerLabel: "Status",
        sortField: "status",
        skeleton: { type: "badge", width: "w-20" },
      },
      cell: ({ row }) => (
        <span className="capitalize text-muted-foreground">
          {row.original.status}
        </span>
      ),
    },
    {
      id: "actions",
      size: 80,
      minSize: 80,
      maxSize: 80,
      enableHiding: false,
      enableResizing: false,
      meta: {
        headerLabel: "Actions",
        sticky: true,
        reorderable: false,
        className: "z-20 border-l bg-background md:sticky",
        skeleton: { type: "icon" },
      },
      cell: ({ row }) => (
        <CatalogItemActions item={row.original} storeId={storeId} />
      ),
    },
  ]
}
