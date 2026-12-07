"use client"
import { ItemReviewsTab } from "@/components/product-reviews/item-reviews-tab"
import { useCatalogDetailParams } from "@/hooks/use-catalog-detail-params"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@ewatrade/ui"
import { useEffect, useState } from "react"
import { CatalogDetailActivity } from "./activity"
import type { CatalogDetail } from "./display"
import { CatalogDetailOrders } from "./orders"
import { CatalogDetailOverview } from "./overview"
import type { CatalogDetailReadScope } from "./read-access"
import { DetailError } from "./states"
export function CatalogDetailContent({
  detail,
  storeId,
  readOnly,
  readScope,
  canCreateServiceJob,
  error,
}: {
  detail: CatalogDetail
  storeId: string
  readOnly: boolean
  readScope: CatalogDetailReadScope
  canCreateServiceJob: boolean
  error?: { message: string; retry: () => void }
}) {
  const { catalogDetailTab: requestedTab, setParams } = useCatalogDetailParams()
  // Buyers review products they received; services have no Reviews tab.
  const reviewable = Boolean(detail.item.product)
  const catalogDetailTab =
    requestedTab === "reviews" && !reviewable ? "overview" : requestedTab
  const [visitedTabs, setVisitedTabs] = useState([catalogDetailTab])
  useEffect(() => {
    setVisitedTabs((visited) =>
      visited.includes(catalogDetailTab)
        ? visited
        : [...visited, catalogDetailTab],
    )
  }, [catalogDetailTab])
  return (
    <Tabs
      value={catalogDetailTab}
      onValueChange={(value) => {
        if (
          value === "overview" ||
          value === "orders" ||
          value === "activity" ||
          (value === "reviews" && reviewable)
        )
          void setParams({ catalogDetailTab: value })
      }}
      className="min-h-0 flex-1 gap-0 overflow-hidden"
    >
      <TabsList
        variant="line"
        className="mx-6 mb-5 shrink-0"
        aria-label="Item details"
      >
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="orders">Orders</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
        {reviewable ? <TabsTrigger value="reviews">Reviews</TabsTrigger> : null}
      </TabsList>
      <section
        aria-label="Catalog item content"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-6"
      >
        {error ? (
          <div className="mb-4">
            <DetailError message={error.message} retry={error.retry} />
          </div>
        ) : null}
        <TabsContent
          value="overview"
          keepMounted={visitedTabs.includes("overview")}
        >
          <CatalogDetailOverview
            detail={detail}
            storeId={storeId}
            readOnly={readOnly}
            canCreateServiceJob={canCreateServiceJob}
          />
        </TabsContent>
        <TabsContent
          value="orders"
          keepMounted={visitedTabs.includes("orders")}
        >
          <CatalogDetailOrders
            itemId={detail.item.id}
            storeId={storeId}
            readScope={readScope}
          />
        </TabsContent>
        <TabsContent
          value="activity"
          keepMounted={visitedTabs.includes("activity")}
        >
          <CatalogDetailActivity
            itemId={detail.item.id}
            storeId={storeId}
            readScope={readScope}
            inventoryAllowed={
              detail.inventoryAllowed && Boolean(detail.item.product)
            }
          />
        </TabsContent>
        {reviewable ? (
          <TabsContent
            value="reviews"
            keepMounted={visitedTabs.includes("reviews")}
          >
            <ItemReviewsTab
              itemId={detail.item.id}
              itemName={detail.item.name}
              onOpenReview={(reviewId) =>
                void setParams({ catalogReview: reviewId })
              }
            />
          </TabsContent>
        ) : null}
      </section>
    </Tabs>
  )
}
