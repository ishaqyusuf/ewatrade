import { describe, expect, it } from "bun:test"
import {
  type PreorderBooking,
  bookingBucket,
  bookingChip,
  primaryAction,
  reminderText,
  suggestedTransferMinor,
  whatsappNumber,
} from "./preorder-format"

const NOW = new Date("2026-12-11T10:00:00+01:00")

function booking(over: Partial<PreorderBooking> = {}): PreorderBooking {
  const base = {
    id: "b1",
    itemId: "i1",
    reference: "P-ABC123",
    status: "ACTIVE",
    revision: 1,
    customerName: "Amaka Obi",
    customerPhone: "0803 412 7781",
    customerEmail: null,
    customerId: null,
    quantity: 2,
    currencyCode: "NGN",
    unitPriceMinor: "8500000",
    unitShippingMinor: "650000",
    shippingDueDate: null,
    planId: "p1",
    planVersion: 1,
    termsAcceptedAt: NOW,
    holdExpiresAt: null,
    approvedAt: null,
    activatedAt: NOW,
    cancelledAt: null,
    cancelReason: null,
    refundedAt: null,
    orderId: null,
    createdAt: NOW,
    money: {
      totalMinor: "18300000",
      paidMinor: "8100000",
      balanceMinor: "10200000",
      atBookingMinor: "8100000",
      overdue: true,
      shippingPending: false,
      nextDue: {
        key: "i1",
        amountMinor: "5100000",
        dueAt: new Date("2026-12-01T00:00:00+01:00"),
        status: "OVERDUE",
      },
      lines: [
        {
          key: "i1",
          kind: "INSTALMENT",
          atBooking: false,
          dueDate: "2026-12-01",
          amountMinor: "5100000",
          dueAt: new Date("2026-12-01T00:00:00+01:00"),
          paidMinor: "0",
          status: "OVERDUE",
        },
      ],
    },
    payments: [],
  }
  return { ...base, ...over } as unknown as PreorderBooking
}

describe("preorder bookings format", () => {
  it("flags an overdue active booking as needing action with Remind", () => {
    const b = booking()
    expect(bookingChip(b, NOW)).toEqual(["Overdue 10d", "bad"])
    expect(bookingBucket(b)).toBe("action")
    expect(primaryAction(b)?.[0]).toBe("remind")
  })

  it("asks to verify a held booking for its at-booking money", () => {
    const b = booking({
      status: "HELD",
      holdExpiresAt: new Date("2026-12-11T15:00:00+01:00"),
      money: { ...booking().money, paidMinor: "0", overdue: false },
    })
    expect(bookingChip(b, NOW)).toEqual(["Held · 5h left", "warn"])
    expect(primaryAction(b)?.[1]).toBe("Verify transfer")
    expect(suggestedTransferMinor(b)).toBe(8_100_000n)
  })

  it("treats a cleared balance as paid up", () => {
    const b = booking({
      money: {
        ...booking().money,
        overdue: false,
        balanceMinor: "0",
        nextDue: null,
      },
    })
    expect(bookingChip(b, NOW)).toEqual(["Paid up", "ok"])
    expect(bookingBucket(b)).toBe("paid")
    expect(primaryAction(b)).toBeNull()
  })

  it("drafts a reminder with the open amount and Nigerian WhatsApp number", () => {
    const text = reminderText({
      booking: booking(),
      itemName: "Ninja Air Fryer",
      businessName: "Kitchen Plus",
    })
    expect(text).toContain("Hello Amaka, this is Kitchen Plus.")
    expect(text).toContain("P-ABC123 (2 × Ninja Air Fryer)")
    expect(text).toContain("overdue since 1 Dec 2026")
    expect(whatsappNumber("0803 412 7781")).toBe("2348034127781")
  })
})
