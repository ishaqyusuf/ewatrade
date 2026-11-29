import type {
  StorefrontCustomerEmailInput,
  StorefrontCustomerEmailKind,
} from "../templates/storefront-customer"

const business = {
  name: "Amina Home & Trade",
  logoUrl: null,
  contactEmail: "hello@aminahome.example",
  contactPhone: "+234 803 555 0198",
}

const order = {
  id: "sfr_preview_1048",
  reference: "AH-1048",
  requestType: "order" as const,
  customerName: "Feyi Adeyemi",
  currencyCode: "NGN",
  fulfilment: "delivery" as const,
  lines: [
    {
      name: "Ankara throw pillow",
      detail: "Large",
      quantity: "2.000000",
      unitPriceMinor: 850_000,
    },
    { name: "Woven storage basket", quantity: 1, unitPriceMinor: 1_200_000 },
    {
      name: "Scented candle",
      detail: "Vanilla",
      quantity: 3,
      totalMinor: 1_350_000,
    },
  ],
  totalMinor: 4_250_000,
}

const serviceOrder = {
  id: "ssr_preview_2210",
  reference: "AH-S-2210",
  requestType: "service" as const,
  customerName: "Tunde Okafor",
  currencyCode: "NGN",
  lines: [
    {
      name: "Sofa deep clean",
      detail: "3-seater",
      quantity: 1,
      unitPriceMinor: 2_500_000,
    },
    { name: "Rug wash", quantity: 2, unitPriceMinor: 750_000 },
  ],
  totalMinor: 4_000_000,
}

const payment = {
  amountMinor: 4_250_000,
  bankName: "GTBank",
  accountName: "Amina Home & Trade Ltd",
  accountNumber: "0123456789",
  instructions:
    "Use AH-1048 as the transfer narration, then tap “I've paid” on your receipt.",
  dueLabel: "Pay by 2 Dec, 6:00 PM",
  paymentUrl: "https://pay.example.com/checkout/preview-1048",
}

const receiptUrl = "https://aminahome.ewatrade.site/receipt/preview-token"

export const storefrontCustomerEmailFixtures: Record<
  StorefrontCustomerEmailKind,
  StorefrontCustomerEmailInput
> = {
  request_received: {
    kind: "request_received",
    business,
    order: { ...order, totalMinor: null },
    receiptUrl,
  },
  approved: { kind: "approved", business, order, receiptUrl, payment },
  payment_claim_received: {
    kind: "payment_claim_received",
    business,
    order,
    receiptUrl,
    payment,
  },
  payment_confirmed: {
    kind: "payment_confirmed",
    business,
    order,
    receiptUrl,
    payment,
  },
  payment_claim_rejected: {
    kind: "payment_claim_rejected",
    business,
    order,
    receiptUrl,
    payment: { ...payment, paymentUrl: null },
    reason: "We can't see a transfer of ₦42,500 from Feyi Adeyemi yet.",
  },
  ready_for_pickup: {
    kind: "ready_for_pickup",
    business,
    order: { ...order, fulfilment: "pickup" },
    receiptUrl,
  },
  out_for_delivery: { kind: "out_for_delivery", business, order, receiptUrl },
  completed: { kind: "completed", business, order, receiptUrl },
  declined: {
    kind: "declined",
    business,
    order,
    receiptUrl,
    reason: "The woven baskets are sold out until January.",
  },
  cancelled: {
    kind: "cancelled",
    business,
    order,
    receiptUrl,
    reason: "Payment wasn't received by the due time.",
  },
  quote_sent: { kind: "quote_sent", business, order: serviceOrder, receiptUrl },
}
