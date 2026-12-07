import {
  REVIEW_FILTERS,
  type ReviewFilter,
} from "@/components/mobile/product-reviews/product-reviews-model"
import { ProductReviewsScreen } from "@/components/mobile/product-reviews/product-reviews-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { useLocalSearchParams } from "expo-router"

/** Reviews list: /product-reviews?filter=to_answer&item=<catalogItemId>. */
export default function ProductReviewsRoute() {
  const { filter, item } = useLocalSearchParams<{
    filter?: string
    item?: string
  }>()
  const { profile } = useAuthContext()
  const initial = REVIEW_FILTERS.includes(filter as ReviewFilter)
    ? (filter as ReviewFilter)
    : undefined
  return (
    <WorkflowModalScreen back closeLabel="Close reviews" title="Reviews">
      <ProductReviewsScreen
        initialFilter={initial}
        initialItemId={item || undefined}
        key={`${profile?.id}:${profile?.businessId}:${item ?? ""}`}
      />
    </WorkflowModalScreen>
  )
}
