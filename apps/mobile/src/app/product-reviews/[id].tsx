import { ProductReviewScreen } from "@/components/mobile/product-reviews/product-review-screen"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useAuthContext } from "@/hooks/use-auth"
import { useLocalSearchParams } from "expo-router"

/** One review: /product-reviews/<id> (also the new-review alert target). */
export default function ProductReviewRoute() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { profile } = useAuthContext()
  return (
    <WorkflowModalScreen back closeLabel="Close review" title="Review">
      <ProductReviewScreen
        key={`${profile?.id}:${profile?.businessId}:${id}`}
        reviewId={id ?? ""}
      />
    </WorkflowModalScreen>
  )
}
