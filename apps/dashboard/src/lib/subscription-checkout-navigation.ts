type CheckoutIntent = {
  checkoutUrl: string | null
  intent: { status: string }
  message: string
}

/** A redirect opens checkout; only verified provider facts can grant a plan. */
export function openSubscriptionCheckout(
  result: CheckoutIntent,
  actions: {
    navigate: (url: string) => void
    notify: (message: string) => void
    error: (message: string) => void
  },
) {
  if (result.checkoutUrl) {
    let url: URL
    try {
      url = new URL(result.checkoutUrl)
      if (url.protocol !== "https:" || url.username || url.password)
        throw new Error("Invalid checkout URL")
    } catch {
      actions.error("Checkout could not be opened. Please try again.")
      return
    }
    actions.navigate(url.toString())
    return
  }
  if (result.intent.status === "active_plan") actions.notify(result.message)
  else actions.error(result.message)
}

/** Paystack returns to Plan and billing with ?trxref=…&reference=ewasub-<id>. */
export function isPaystackSubscriptionReturn(search: string) {
  const reference = new URLSearchParams(search).get("reference")
  return Boolean(reference && /^ewasub-[0-9a-f-]{36}$/.test(reference))
}

export type PaystackReturnStep = "unknown" | "check" | "apply" | "done"

/**
 * Back from Paystack, Plan and billing verifies the payment and then applies
 * the plan to this business by itself. Each call moves one step; `action` is
 * what the page must do on the way.
 */
export function nextPaystackReturnStep(
  step: PaystackReturnStep,
  billing: { pending: boolean; hasSubscription: boolean; covered: boolean },
  search: string,
): {
  next: PaystackReturnStep
  action: "none" | "clear_url" | "check_payment" | "apply_plan"
} {
  if (step === "unknown")
    return isPaystackSubscriptionReturn(search)
      ? { next: "check", action: "clear_url" }
      : { next: "done", action: "none" }
  if (step === "check")
    return billing.pending
      ? { next: "done", action: "check_payment" }
      : { next: "apply", action: "none" }
  if (step === "apply")
    return {
      next: "done",
      action:
        billing.hasSubscription && !billing.covered ? "apply_plan" : "none",
    }
  return { next: "done", action: "none" }
}
