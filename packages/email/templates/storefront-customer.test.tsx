// @ts-expect-error Bun test runtime types are outside the email package tsconfig.
import { describe, expect, test } from "bun:test"

import { storefrontCustomerEmailFixtures as fixtures } from "../src/storefront-customer-fixtures"
import {
  STOREFRONT_CUSTOMER_EMAIL_KINDS,
  type StorefrontCustomerEmailInput,
  renderStorefrontCustomerEmail,
} from "./storefront-customer"

const expectedTitle: Record<string, string> = {
  request_received: "We got your order.",
  approved: "Your order is confirmed.",
  payment_claim_received: "We're checking your payment.",
  payment_confirmed: "Payment received.",
  payment_claim_rejected: "We couldn't confirm your payment.",
  ready_for_pickup: "Your order is ready for pickup.",
  out_for_delivery: "Your order is on its way.",
  completed: "Your order is complete.",
  declined: "Amina Home &amp; Trade couldn't take your order.",
  cancelled: "Your order was cancelled.",
  quote_sent: "Your quote is ready.",
}

function decode(html: string) {
  return html.replace(/&#x27;|&#39;/g, "'")
}

describe("storefront customer emails", () => {
  for (const kind of STOREFRONT_CUSTOMER_EMAIL_KINDS) {
    test(`${kind} renders business, reference, lines, total, status and receipt`, () => {
      const input = fixtures[kind]
      const { html, subject, text } = renderStorefrontCustomerEmail(input)
      const page = decode(html)

      expect(page).toContain(expectedTitle[kind])
      expect(page).toContain("Amina Home &amp; Trade")
      expect(page).toContain(input.order.reference)
      expect(page).toContain(input.receiptUrl)
      expect(page).toContain(input.order.lines[0]?.name ?? "")
      expect(subject).toContain(input.order.reference)
      expect(subject).not.toMatch(/[\r\n]/)

      expect(text).toContain("Amina Home & Trade")
      expect(text).toContain(input.order.reference)
      expect(text).toContain(input.receiptUrl)
      expect(text).toContain(expectedTitle[kind].replace("&amp;", "&"))
      expect(text).not.toContain("<")

      if (input.order.totalMinor) {
        const total = kind === "quote_sent" ? "₦40,000" : "₦42,500"
        expect(page).toContain(total)
        expect(text).toContain(`Total: ${total}`)
      } else {
        expect(text).toContain("Total: To be confirmed")
      }
      if (input.reason) {
        expect(text).toContain(input.reason)
      }
    })
  }

  test("approved shows payment details and a pay button, keeps the receipt link", () => {
    const { html, text } = renderStorefrontCustomerEmail(fixtures.approved)
    expect(html).toContain("GTBank")
    expect(html).toContain("0123456789")
    expect(html).toContain("Pay ₦42,500")
    expect(html).toContain("https://pay.example.com/checkout/preview-1048")
    expect(text).toContain(
      "View receipt: https://aminahome.ewatrade.site/receipt/preview-token",
    )
    expect(text).toContain("Pay by 2 Dec, 6:00 PM")
  })

  test("a delivery fee shows on its own line above the total", () => {
    const { html, text } = renderStorefrontCustomerEmail({
      ...fixtures.approved,
      order: {
        ...fixtures.approved.order,
        deliveryFeeMinor: 150_000,
        totalMinor: 4_400_000,
      },
    })
    expect(text).toContain("Delivery: ₦1,500\nTotal: ₦44,000")
    expect(html).toContain("₦1,500")
    const plain = renderStorefrontCustomerEmail(fixtures.approved).text
    expect(plain).not.toContain("Delivery:")
  })

  test("service requests say request and line quantities drop trailing zeros", () => {
    const { text } = renderStorefrontCustomerEmail({
      ...fixtures.declined,
      order: fixtures.quote_sent.order,
    })
    expect(text).toContain("couldn't take your request")
    const order = renderStorefrontCustomerEmail(fixtures.completed).text
    expect(order).toContain("- 2 × Ankara throw pillow (Large): ₦17,000")
    expect(order).toContain("- 3 × Scented candle (Vanilla): ₦13,500")
  })

  test("only the first five lines show, with a count of the rest", () => {
    const lines = Array.from({ length: 8 }, (_, i) => ({
      name: `Item ${i + 1}`,
      quantity: 1,
      unitPriceMinor: 100,
    }))
    const { text } = renderStorefrontCustomerEmail({
      ...fixtures.completed,
      order: { ...fixtures.completed.order, lines },
    })
    expect(text).toContain("Item 5")
    expect(text).not.toContain("Item 6")
    expect(text).toContain("+ 3 more items")
  })

  test("escapes merchant and customer text and drops unsafe links", () => {
    const hostile: StorefrontCustomerEmailInput = {
      ...fixtures.payment_claim_rejected,
      business: {
        name: `<script>alert("x")</script> Shop`,
        logoUrl: "javascript:alert(1)",
        contactEmail: "bad\r\nBcc: x@evil.test",
      },
      order: {
        ...fixtures.payment_claim_rejected.order,
        reference: "R-1<img src=x onerror=alert(1)>",
        customerName: "<b>Feyi</b>",
        lines: [
          {
            name: `<a href="https://evil.test">Win</a>`,
            detail: `"quoted" & <i>`,
            quantity: 1,
            unitPriceMinor: 100,
          },
        ],
      },
      payment: {
        amountMinor: 100,
        instructions: `<iframe src="https://evil.test"></iframe>`,
        paymentUrl: "javascript:alert(2)",
      },
      reason: "</td><script>steal()</script>",
      receiptUrl: "javascript:alert(3)",
    }
    const { html, subject, text } = renderStorefrontCustomerEmail(hostile)

    expect(html).not.toContain("<script")
    expect(html).not.toContain("<img src=x")
    expect(html).not.toContain("<iframe")
    expect(html).not.toContain('<a href="https://evil.test"')
    expect(html).not.toContain("<b>Feyi")
    expect(html).not.toContain("javascript:")
    expect(html).toContain("&lt;script&gt;")
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;")
    expect(html).toContain("&quot;quoted&quot; &amp; &lt;i&gt;")
    expect(text).not.toContain("javascript:")
    expect(subject).not.toMatch(/[\r\n]/)
  })
})
