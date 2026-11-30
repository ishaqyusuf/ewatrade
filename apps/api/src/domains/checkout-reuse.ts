/**
 * A checkout retried with the same idempotency key returns the order it
 * already started. Paystack refuses a second initialize with the same
 * reference, and a paid order must never be sent back to payment.
 */
export function isDomainCheckoutStarted(order: {
  checkoutUrl: string | null
  paymentStatus: string
}) {
  return Boolean(order.checkoutUrl) || order.paymentStatus !== "CREATED"
}
