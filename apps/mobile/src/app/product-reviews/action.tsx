import {
  ProductReviewActionScreen,
  reviewActionTitle,
} from "@/components/mobile/product-reviews/product-review-action-screen"
import { useReview } from "@/components/mobile/product-reviews/use-product-reviews"
import { WorkflowModalScreen } from "@/components/mobile/workflow-modal-screen"
import { useLocalSearchParams } from "expo-router"

/** Full-screen Reply / Edit reply / Hide review for one review. */
export default function ProductReviewActionRoute() {
  const { id, action } = useLocalSearchParams<{ id: string; action?: string }>()
  const step = action === "hide" ? "hide" : "reply"
  const review = useReview(id ?? "")
  return (
    <WorkflowModalScreen
      back
      closeLabel="Close"
      title={reviewActionTitle(step, Boolean(review.data?.review.reply))}
    >
      <ProductReviewActionScreen action={step} reviewId={id ?? ""} />
    </WorkflowModalScreen>
  )
}
