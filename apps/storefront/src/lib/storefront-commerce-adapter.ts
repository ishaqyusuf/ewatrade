import {
  checkStorefrontBag,
  declineStorefrontQuote,
  findStorefrontRequest,
  linkStorefrontReceipt,
  linkVerifiedStorefrontHistory,
  logoutStorefrontCustomer,
  replyToStorefrontRequest,
  requestStorefrontLoginCode,
  submitStorefrontOrder,
  submitStorefrontService,
  verifyStorefrontLoginCode,
  withdrawStorefrontRequest,
} from "@/app/storefront-commerce-actions"
import { claimStorefrontPayment } from "@/app/storefront-payment-claim-action"
import {
  bookStorefrontPreorder,
  readStorefrontPreorder,
} from "@/app/storefront-preorder-actions"
import {
  loadStorefrontReviewAccountAction,
  loadStorefrontReviews,
  removeStorefrontReview,
  saveStorefrontReview,
} from "@/app/storefront-review-actions"
import type { StorefrontCommerceAdapter } from "@ewatrade/storefront-contracts/commerce"
import type { StorefrontPreorderActions } from "@ewatrade/storefront-runtime/features/preorder"

/** Server actions only; each re-derives Host scope and session before any effect. */
export const commerceAdapter = {
  mode: "live",
  checkBag: checkStorefrontBag,
  submitOrder: submitStorefrontOrder,
  submitService: submitStorefrontService,
  reply: replyToStorefrontRequest,
  withdraw: withdrawStorefrontRequest,
  declineQuote: declineStorefrontQuote,
  requestCode: requestStorefrontLoginCode,
  verifyCode: verifyStorefrontLoginCode,
  logout: logoutStorefrontCustomer,
  linkVerified: linkVerifiedStorefrontHistory,
  linkReceipt: linkStorefrontReceipt,
  findRequest: findStorefrontRequest,
  claimPayment: claimStorefrontPayment,
  reviews: {
    load: loadStorefrontReviews,
    save: saveStorefrontReview,
    remove: removeStorefrontReview,
    account: loadStorefrontReviewAccountAction,
  },
  preorders: {
    read: readStorefrontPreorder,
    book: bookStorefrontPreorder,
  } satisfies StorefrontPreorderActions,
} satisfies StorefrontCommerceAdapter
